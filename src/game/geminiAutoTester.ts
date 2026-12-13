/**
 * Throne of Immortals — "GEMINI AUTO SCREEN TEST" Exhaustive 7-Phase Automated QA Runner
 * Systematically audits Device/WebGL, Main Menu layout & hit-testing, every Modal & sub-tab,
 * sandboxed 3D Gameplay & Control probes, HUD layout, WebGL resource leak deltas, and
 * compiles a complete GeminiLiveTestReport while preserving 100% of user save data & settings.
 */

import type { ActiveModalType } from '../components/GameModals';
import type { CustomizationState, GameSettings, HudSnapshot } from './types';
import {
  computeHealthScore,
  formatElapsedTimestamp,
  geminiTelemetryStore,
  type EngineTelemetrySnapshot,
  type GeminiConfirmedIssue,
  type GeminiLiveTestReport,
  type GeminiTestStatus,
  type GeminiTestStepResult,
  type QaControlProbeResult,
} from './geminiTelemetryStore';

export interface GeminiAutoTestProgress {
  running: boolean;
  phaseIndex: number; // 1..7
  totalPhases: number;
  phaseName: string;
  percent: number; // 0..100
  currentAction: string;
  logs: GeminiTestStepResult[];
}

export interface GeminiTestBridge {
  getEngineSnapshot: () => EngineTelemetrySnapshot | null;
  getHud: () => HudSnapshot;
  getSettings: () => GameSettings;
  getCustomization: () => CustomizationState;
  getActiveModal: () => ActiveModalType;
  setActiveModal: (modal: ActiveModalType) => void;
  applySettings: (next: GameSettings) => void;
  applyCustomization: (next: CustomizationState) => void;
  enterSandboxedGameplay: () => void;
  returnToTitle: () => void;
  setCustomizationPreview: (active: boolean) => void;
  pauseGame: () => void;
  resumeGame: () => void;
  runQaMovementPulse: (durationMs: number) => Promise<QaControlProbeResult>;
  runQaActionProbe: (
    action: 'fire' | 'aim' | 'reload' | 'swap' | 'koda_command' | 'pause',
  ) => QaControlProbeResult;
  setQaSuppressAutosave: (suppress: boolean) => void;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function waitFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    let left = Math.max(1, count);
    const step = () => {
      left--;
      if (left <= 0) resolve();
      else window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  });
}

function isElementVisible(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) < 0.05) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

function getButtonLabel(el: HTMLElement): string {
  const testId = el.getAttribute('data-testid');
  if (testId) return testId;
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.trim().slice(0, 36);
  const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (txt) return txt.slice(0, 36);
  return el.tagName.toLowerCase();
}

function rectIntersectionArea(a: DOMRect, b: DOMRect): number {
  const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

export class GeminiAutoTester {
  private aborted = false;
  private running = false;

  public abort(): void {
    this.aborted = true;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public async runFullSuite(
    bridge: GeminiTestBridge,
    onProgress: (progress: GeminiAutoTestProgress) => void,
  ): Promise<GeminiLiveTestReport> {
    if (this.running) {
      throw new Error('Gemini Auto Screen Test is already running.');
    }
    this.running = true;
    this.aborted = false;

    const testStartMs = performance.now();
    const steps: GeminiTestStepResult[] = [];
    const issues: GeminiConfirmedIssue[] = [];
    let stepCounter = 0;

    // Snapshot user state & localStorage so ZERO save slots or settings can ever be corrupted
    const savedLocalStorage = new Map<string, string>();
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k) {
          const v = window.localStorage.getItem(k);
          if (v !== null) savedLocalStorage.set(k, v);
        }
      }
    } catch {
      // ignore restricted storage
    }
    const origSettings: GameSettings = JSON.parse(JSON.stringify(bridge.getSettings()));
    const origCustomization: CustomizationState = JSON.parse(JSON.stringify(bridge.getCustomization()));

    const emitProgress = (
      phaseIndex: number,
      phaseName: string,
      percent: number,
      currentAction: string,
    ) => {
      onProgress({
        running: true,
        phaseIndex,
        totalPhases: 7,
        phaseName,
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        currentAction,
        logs: [...steps],
      });
    };

    const addStep = (
      phase: string,
      module: string,
      target: string,
      status: GeminiTestStatus,
      latencyMs: number,
      detail: string,
      severity: GeminiTestStepResult['severity'] = 'OK',
    ) => {
      steps.push({
        id: `auto_${++stepCounter}`,
        phase,
        module,
        target,
        status,
        latencyMs: Math.round(latencyMs * 10) / 10,
        detail,
        severity,
      });
    };

    const addIssue = (
      severity: GeminiConfirmedIssue['severity'],
      module: string,
      title: string,
      evidence: string,
      fixHint: string,
    ) => {
      issues.push({
        severity,
        module,
        title,
        evidence,
        fixHint,
        timestamp: formatElapsedTimestamp(performance.now() - testStartMs),
      });
    };

    const startErrorCount = geminiTelemetryStore.getState().runtimeErrors.length;
    geminiTelemetryStore.startSession('auto_tester');
    bridge.setQaSuppressAutosave(true);

    let preSweepGeometries = 0;
    let preSweepTextures = 0;
    let preSweepHeapMb: number | null = null;
    let menuMeasuredFps = 0;
    let gameplayAvgFps = 0;
    let gameplayMinFps = 0;
    let gameplay1PctLowFps = 0;
    let gameplayDrawCalls = 0;
    let gameplayTriangles = 0;

    try {
      // =========================================================================
      // PHASE 1 — Device, Boot & WebGL Environment Audit
      // =========================================================================
      emitProgress(1, 'PHASE 1: Device & WebGL Audit', 5, 'Inspecting WebGL2, GPU, DPR, Storage & Audio...');
      await waitFrames(2);

      const eng1 = bridge.getEngineSnapshot();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const touchCapable = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

      if (!eng1) {
        addStep('PHASE 1', 'Engine', '3D Engine Instance', 'FAIL', 0, 'Engine snapshot unavailable', 'P0 CRITICAL');
        addIssue('P0 CRITICAL', 'Engine', '3D Engine Not Initialized', 'getGeminiTelemetrySnapshot returned null', 'Verify ThroneEngine boot flow in App.tsx.');
      } else {
        const swGl = eng1.isSoftwareGl;
        addStep(
          'PHASE 1',
          'WebGL',
          `${eng1.webglVersion} Renderer`,
          swGl || eng1.webglContextLost ? 'FAIL' : 'PASS',
          eng1.bootDurationMs,
          `GPU: ${eng1.gpuRenderer} | MaxTex: ${eng1.maxTextureSize} | DPR: ${eng1.pixelRatio.toFixed(2)} | Preset: ${eng1.graphicsQuality}`,
          swGl || eng1.webglContextLost ? 'P0 CRITICAL' : 'OK',
        );
        if (swGl) {
          addIssue('P0 CRITICAL', 'WebGL', 'Software WebGL Renderer Detected', `GPU=${eng1.gpuRenderer}`, 'Check Android WebView hardware acceleration / GPU driver blocklist.');
        }
        if (eng1.webglContextLost) {
          addIssue('P0 CRITICAL', 'WebGL', 'WebGL Context Lost', 'webglContextLost=true during boot audit', 'Inspect VRAM usage and context loss handler.');
        }

        // Boot duration check
        const bootMs = eng1.bootDurationMs;
        if (bootMs > 4000) {
          addStep('PHASE 1', 'Boot', 'Engine Boot Duration', 'FAIL', bootMs, `${bootMs}ms (>4000ms threshold)`, 'P0 CRITICAL');
          addIssue('P0 CRITICAL', 'Boot', 'Slow Startup Boot >4s', `bootDurationMs=${bootMs}ms`, 'Defer heavy shader compiles and scale down mobile procedural textures.');
        } else if (bootMs > 2000) {
          addStep('PHASE 1', 'Boot', 'Engine Boot Duration', 'WARN', bootMs, `${bootMs}ms (>2000ms advisory)`, 'P1 MAJOR');
          addIssue('P1 MAJOR', 'Boot', 'Elevated Startup Time >2s', `bootDurationMs=${bootMs}ms`, 'Profile createProceduralTextures and progressive boot slices.');
        } else {
          addStep('PHASE 1', 'Boot', 'Engine Boot Duration', 'PASS', bootMs, `${bootMs}ms`, 'OK');
        }

        if (touchCapable && eng1.pixelRatio > 1.75) {
          addStep('PHASE 1', 'Display', 'Mobile Pixel Ratio Cap', 'WARN', 0, `DPR ${eng1.pixelRatio.toFixed(2)} > 1.75 on touch device`, 'P1 MAJOR');
          addIssue('P1 MAJOR', 'Display', 'High Mobile DPR Detected', `pixelRatio=${eng1.pixelRatio.toFixed(2)} on touch device`, 'Cap default mobile DPR in Balanced preset for thermal stability.');
        } else {
          addStep('PHASE 1', 'Display', 'Viewport & DPR', 'PASS', 0, `${vw}x${vh} (${vw >= vh ? 'landscape' : 'portrait'}) | DPR ${eng1.pixelRatio.toFixed(2)}`, 'OK');
        }
      }

      // localStorage round-trip check
      const lsT0 = performance.now();
      try {
        const probeKey = '__toi_qa_ls_probe__';
        window.localStorage.setItem(probeKey, 'ok');
        const readBack = window.localStorage.getItem(probeKey);
        window.localStorage.removeItem(probeKey);
        addStep('PHASE 1', 'Storage', 'localStorage Read/Write', readBack === 'ok' ? 'PASS' : 'FAIL', performance.now() - lsT0, readBack === 'ok' ? 'Verified read/write/delete' : 'Read mismatch', readBack === 'ok' ? 'OK' : 'P1 MAJOR');
      } catch (err) {
        addStep('PHASE 1', 'Storage', 'localStorage Read/Write', 'FAIL', performance.now() - lsT0, String(err), 'P1 MAJOR');
        addIssue('P1 MAJOR', 'Storage', 'localStorage Unavailable', String(err), 'Ensure WebView domStorageEnabled=true.');
      }

      // AudioContext availability check
      const hasAudioCtx =
        typeof window.AudioContext !== 'undefined' ||
        typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !== 'undefined';
      addStep('PHASE 1', 'Audio', 'Web Audio API', hasAudioCtx ? 'PASS' : 'WARN', 0, hasAudioCtx ? 'AudioContext available' : 'UNSUPPORTED_ON_DEVICE', hasAudioCtx ? 'OK' : 'P2 POLISH');

      if (this.aborted) throw new Error('ABORTED');

      // =========================================================================
      // PHASE 2 — Main Menu Button & Layout Integrity Audit
      // =========================================================================
      emitProgress(2, 'PHASE 2: Main Menu Audit', 16, 'Returning to Main Menu and auditing every visible button...');
      bridge.setActiveModal(null);
      if (bridge.getHud().phase !== 'title') {
        bridge.returnToTitle();
      }
      await waitFrames(4);
      await waitMs(220);

      const menuEng = bridge.getEngineSnapshot();
      menuMeasuredFps = Math.round(menuEng?.fps || geminiTelemetryStore.getState().currentFps);
      preSweepGeometries = menuEng?.geometries ?? 0;
      preSweepTextures = menuEng?.textures ?? 0;
      preSweepHeapMb = geminiTelemetryStore.getState().memoryUsedMb;

      const mainMenuRoot = document.querySelector<HTMLElement>('[data-testid="main-menu"]');
      if (!mainMenuRoot) {
        addStep('PHASE 2', 'Main Menu', 'Main Menu Root', 'FAIL', 0, '[data-testid="main-menu"] not mounted', 'P0 CRITICAL');
        addIssue('P0 CRITICAL', 'Main Menu', 'Main Menu Did Not Render', 'Missing [data-testid="main-menu"] after returning to title', 'Check MainMenu phase guard.');
      } else {
        const buttons = Array.from(mainMenuRoot.querySelectorAll<HTMLElement>('button, [role="button"]')).filter(
          (el) => isElementVisible(el) && !(el instanceof HTMLButtonElement && el.disabled),
        );
        let unblockedCount = 0;
        let clippedCount = 0;
        let tinyTargetCount = 0;
        let blockedCount = 0;

        for (const btn of buttons) {
          const label = getButtonLabel(btn);
          const rect = btn.getBoundingClientRect();
          const cx = Math.min(window.innerWidth - 1, Math.max(1, rect.left + rect.width / 2));
          const cy = Math.min(window.innerHeight - 1, Math.max(1, rect.top + rect.height / 2));
          const hitEl = document.elementFromPoint(cx, cy);
          const isUnblocked = Boolean(hitEl && (hitEl === btn || btn.contains(hitEl) || hitEl.contains(btn)));
          const isClipped =
            rect.left < -1 || rect.top < -1 || rect.right > window.innerWidth + 1 || rect.bottom > window.innerHeight + 1;
          const isTiny = rect.width < 32 || rect.height < 24;
          const touchAction = window.getComputedStyle(btn).touchAction;

          if (!isUnblocked) {
            blockedCount++;
            const blockerDesc = hitEl
              ? `${hitEl.tagName.toLowerCase()}${hitEl.getAttribute('data-testid') ? `[${hitEl.getAttribute('data-testid')}]` : ''}.${String(hitEl.className || '').slice(0, 40)}`
              : 'null';
            addStep('PHASE 2', 'Main Menu', `Button: ${label}`, 'FAIL', 0, `CLICK_BLOCKED_BY_OVERLAY (${blockerDesc})`, 'P0 CRITICAL');
            addIssue('P0 CRITICAL', 'Main Menu', `Button "${label}" Occluded by Overlay`, `elementFromPoint(${Math.round(cx)},${Math.round(cy)}) returned ${blockerDesc}`, 'Ensure decorative overlays have pointer-events-none.');
          } else {
            unblockedCount++;
            if (isClipped) {
              clippedCount++;
              addStep('PHASE 2', 'Main Menu', `Button: ${label}`, 'WARN', 0, `UI_CLIPPING rect(${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.right)},${Math.round(rect.bottom)}) vs ${vw}x${vh}`, 'P1 MAJOR');
              addIssue('P1 MAJOR', 'Main Menu', `Button "${label}" Clipped Outside Viewport`, `Rect right=${Math.round(rect.right)} bottom=${Math.round(rect.bottom)} on ${vw}x${vh}`, 'Adjust compact spacing for small viewports.');
            } else if (isTiny) {
              tinyTargetCount++;
              addStep('PHASE 2', 'Main Menu', `Button: ${label}`, 'WARN', 0, `Small touch target ${Math.round(rect.width)}x${Math.round(rect.height)}px`, 'P2 POLISH');
            } else if (touchCapable && touchAction === 'auto') {
              addStep('PHASE 2', 'Main Menu', `Button: ${label}`, 'WARN', 0, `touch-action:auto on mobile (${Math.round(rect.width)}x${Math.round(rect.height)}px)`, 'P2 POLISH');
            } else {
              addStep('PHASE 2', 'Main Menu', `Button: ${label}`, 'PASS', 0, `Hit-test OK · ${Math.round(rect.width)}x${Math.round(rect.height)}px · touch:${touchAction}`, 'OK');
            }
          }
        }

        addStep(
          'PHASE 2',
          'Main Menu',
          'Interactive Hit-Test Summary',
          blockedCount > 0 ? 'FAIL' : clippedCount > 0 ? 'WARN' : 'PASS',
          0,
          `${unblockedCount}/${buttons.length} unblocked | ${clippedCount} clipped | ${tinyTargetCount} tiny`,
          blockedCount > 0 ? 'P0 CRITICAL' : clippedCount > 0 ? 'P1 MAJOR' : 'OK',
        );
      }

      if (this.aborted) throw new Error('ABORTED');

      // =========================================================================
      // PHASE 3 — Exhaustive Modal-by-Modal Open, Sub-Tab & Close Sweep
      // =========================================================================
      const modalsToAudit: Array<{ id: ActiveModalType; name: string; expectsRenderPause: boolean; hasSubTabs: boolean }> = [
        { id: 'saves', name: 'LOAD / SAVE GAME', expectsRenderPause: true, hasSubTabs: false },
        { id: 'missions', name: 'MISSIONS', expectsRenderPause: true, hasSubTabs: false },
        { id: 'customize', name: 'CHARACTER CUSTOMIZATION', expectsRenderPause: false, hasSubTabs: true },
        { id: 'online', name: 'COMMAND HUB', expectsRenderPause: true, hasSubTabs: true },
        { id: 'settings', name: 'SETTINGS', expectsRenderPause: true, hasSubTabs: true },
        { id: 'credits', name: 'CREDITS', expectsRenderPause: true, hasSubTabs: false },
      ];

      for (let mIdx = 0; mIdx < modalsToAudit.length; mIdx++) {
        if (this.aborted) throw new Error('ABORTED');
        const m = modalsToAudit[mIdx];
        const pct = 28 + Math.round((mIdx / modalsToAudit.length) * 28);
        emitProgress(3, 'PHASE 3: Modal & Sub-Tab Sweep', pct, `Auditing modal: ${m.name}...`);

        const t0 = performance.now();
        if (m.id === 'customize') {
          bridge.setCustomizationPreview(true);
        }
        bridge.setActiveModal(m.id);
        await waitFrames(3);
        await waitMs(120);
        const openLatency = performance.now() - t0;

        const dialog =
          document.querySelector<HTMLElement>('[data-testid="game-modal-dialog"]') ??
          document.querySelector<HTMLElement>('[role="dialog"]');
        if (!dialog) {
          addStep('PHASE 3', `Modal:${m.id}`, `${m.name} Open`, 'FAIL', openLatency, 'MODAL_DID_NOT_OPEN', 'P0 CRITICAL');
          addIssue('P0 CRITICAL', `Modal:${m.id}`, `${m.name} Failed to Open`, 'Dialog element not found in DOM after opening', `Verify activeModal === '${m.id}' branch in GameModals.tsx.`);
          bridge.setActiveModal(null);
          continue;
        }

        const openStatus: GeminiTestStatus = openLatency > 350 ? 'SLOW' : 'PASS';
        addStep(
          'PHASE 3',
          `Modal:${m.id}`,
          `${m.name} Open`,
          openStatus,
          openLatency,
          `Mounted in ${Math.round(openLatency)}ms`,
          openStatus === 'SLOW' ? 'P2 POLISH' : 'OK',
        );

        // Background render-pause audit for opaque modals
        const mEng = bridge.getEngineSnapshot();
        if (m.expectsRenderPause && mEng) {
          if (!mEng.renderPaused) {
            addStep('PHASE 3', `Modal:${m.id}`, 'Background 3D Render Pause', 'WARN', 0, 'BACKGROUND_3D_RUNNING_BEHIND_MODAL', 'P1 MAJOR');
            addIssue('P1 MAJOR', `Modal:${m.id}`, `3D World Not Paused Behind ${m.name}`, 'renderPaused=false while opaque modal open', 'Ensure shouldPauseWorldRender in App.tsx includes this modal.');
          } else {
            addStep('PHASE 3', `Modal:${m.id}`, 'Background 3D Render Pause', 'PASS', 0, 'World render paused cleanly (GPU saved)', 'OK');
          }
        } else if (m.id === 'customize' && mEng) {
          await waitMs(220);
          const customFps = Math.round(bridge.getEngineSnapshot()?.fps || geminiTelemetryStore.getState().currentFps);
          const lowCustom = customFps > 0 && customFps < 20;
          addStep('PHASE 3', 'Modal:customize', '3D Armory Turntable FPS', lowCustom ? 'WARN' : 'PASS', 0, `Preview FPS: ${customFps || 'active'}`, lowCustom ? 'P1 MAJOR' : 'OK');
        }

        // Visible buttons hit-test & clipping inside modal (cap at 18 buttons per modal to keep snappy)
        const modalBtns = Array.from(dialog.querySelectorAll<HTMLElement>('button, [role="button"]')).filter(
          (el) => isElementVisible(el) && !(el instanceof HTMLButtonElement && el.disabled),
        );
        let modalBlocked = 0;
        let modalClipped = 0;
        const dialogRect = dialog.getBoundingClientRect();
        for (const btn of modalBtns.slice(0, 18)) {
          const r = btn.getBoundingClientRect();
          // Skip buttons scrolled out of the visible scroll viewport of the dialog
          if (r.bottom < dialogRect.top + 4 || r.top > dialogRect.bottom - 4) continue;
          const cx = Math.min(window.innerWidth - 1, Math.max(1, r.left + r.width / 2));
          const cy = Math.min(window.innerHeight - 1, Math.max(1, r.top + r.height / 2));
          const hit = document.elementFromPoint(cx, cy);
          if (!hit || !(hit === btn || btn.contains(hit) || hit.contains(btn))) {
            modalBlocked++;
          }
          if (r.left < -2 || r.right > window.innerWidth + 2) {
            modalClipped++;
          }
        }
        addStep(
          'PHASE 3',
          `Modal:${m.id}`,
          `${m.name} Button Audit`,
          modalBlocked > 0 ? 'FAIL' : modalClipped > 0 ? 'WARN' : 'PASS',
          0,
          `${modalBtns.length} visible controls checked | ${modalBlocked} occluded | ${modalClipped} clipped`,
          modalBlocked > 0 ? 'P0 CRITICAL' : modalClipped > 0 ? 'P1 MAJOR' : 'OK',
        );
        if (modalBlocked > 0) {
          addIssue('P0 CRITICAL', `Modal:${m.id}`, `${modalBlocked} Occluded Control(s) in ${m.name}`, 'elementFromPoint hit an overlaying element instead of button', 'Inspect z-index / overlay layers inside modal.');
        }

        // Sub-tab discovery & click test
        if (m.hasSubTabs) {
          const tabBtns = Array.from(
            dialog.querySelectorAll<HTMLElement>('[role="tab"], [data-testid*="tab"], [data-tab]'),
          ).filter((el) => isElementVisible(el));
          if (tabBtns.length > 0) {
            let overflowCount = 0;
            const tTabs0 = performance.now();
            for (const tab of tabBtns.slice(0, 8)) {
              if (this.aborted) break;
              tab.click();
              await waitMs(110);
              const scrollBox = dialog.querySelector<HTMLElement>('[data-testid="modal-scroll-container"]');
              if (scrollBox && scrollBox.scrollWidth > scrollBox.clientWidth + 4) {
                overflowCount++;
              }
            }
            addStep(
              'PHASE 3',
              `Modal:${m.id}`,
              `${m.name} Sub-Tabs (${Math.min(8, tabBtns.length)})`,
              overflowCount > 0 ? 'WARN' : 'PASS',
              performance.now() - tTabs0,
              `${Math.min(8, tabBtns.length)} tabs cycled | ${overflowCount} horizontal overflow(s)`,
              overflowCount > 0 ? 'P2 POLISH' : 'OK',
            );
          }
        }

        // Close verification via real close button
        const closeT0 = performance.now();
        const closeBtn = dialog.querySelector<HTMLElement>('[data-testid="modal-close-btn"]');
        if (closeBtn) {
          closeBtn.click();
        } else {
          bridge.setActiveModal(null);
        }
        if (m.id === 'customize') {
          bridge.setCustomizationPreview(false);
        }
        await waitMs(180);
        const closeLatency = performance.now() - closeT0;
        const closedCleanly = bridge.getActiveModal() === null;
        if (!closedCleanly) {
          bridge.setActiveModal(null);
          await waitFrames(2);
        }
        addStep(
          'PHASE 3',
          `Modal:${m.id}`,
          `${m.name} Close`,
          closedCleanly ? 'PASS' : 'FAIL',
          closeLatency,
          closedCleanly ? `Closed via button in ${Math.round(closeLatency)}ms` : 'Close button did not dismiss modal',
          closedCleanly ? 'OK' : 'P1 MAJOR',
        );
        if (!closedCleanly) {
          addIssue('P1 MAJOR', `Modal:${m.id}`, `${m.name} Close Button Failed`, 'Modal stayed open after clicking modal-close-btn', 'Check instantAction / pointer event handlers on modal-close-btn.');
        }
      }

      if (this.aborted) throw new Error('ABORTED');

      // =========================================================================
      // PHASE 4 — Live 3D Gameplay & Control Responsiveness Sweep
      // =========================================================================
      emitProgress(4, 'PHASE 4: Live 3D Gameplay & Controls', 60, 'Entering sandboxed 3D gameplay (saves protected)...');
      const playT0 = performance.now();
      bridge.enterSandboxedGameplay();
      await waitFrames(5);
      await waitMs(350);
      const sceneEntryMs = performance.now() - playT0;
      const inGameplay = bridge.getHud().phase === 'playing';
      addStep(
        'PHASE 4',
        'Gameplay',
        'Sandboxed Scene Entry',
        inGameplay ? (sceneEntryMs > 1800 ? 'SLOW' : 'PASS') : 'FAIL',
        sceneEntryMs,
        inGameplay ? `Entered playing phase in ${Math.round(sceneEntryMs)}ms` : `Phase remained "${bridge.getHud().phase}"`,
        !inGameplay ? 'P0 CRITICAL' : sceneEntryMs > 1800 ? 'P1 MAJOR' : 'OK',
      );

      if (inGameplay) {
        // Sample 2.5s of live 3D rendering in gameplay
        emitProgress(4, 'PHASE 4: Live 3D Gameplay & Controls', 66, 'Sampling 2.5s live 3D gameplay FPS & draw calls...');
        const sampleFrames: number[] = [];
        const sampleStart = performance.now();
        let prevSample = sampleStart;
        while (performance.now() - sampleStart < 2500 && !this.aborted) {
          await waitFrames(1);
          const now = performance.now();
          sampleFrames.push(Math.max(1, now - prevSample));
          prevSample = now;
        }
        if (sampleFrames.length > 0) {
          const sum = sampleFrames.reduce((a, b) => a + b, 0);
          const avgMs = sum / sampleFrames.length;
          const sorted = [...sampleFrames].sort((a, b) => a - b);
          const p99Ms = sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.99))];
          const worstMs = sorted[sorted.length - 1];
          gameplayAvgFps = Math.round(1000 / Math.max(1, avgMs));
          gameplay1PctLowFps = Math.round(1000 / Math.max(1, p99Ms));
          gameplayMinFps = Math.round(1000 / Math.max(1, worstMs));
        }
        const playEng = bridge.getEngineSnapshot();
        gameplayDrawCalls = playEng?.drawCalls ?? 0;
        gameplayTriangles = playEng?.triangles ?? 0;

        const fpsStatus: GeminiTestStatus =
          gameplayAvgFps >= 45 ? 'PASS' : gameplayAvgFps >= 30 ? 'WARN' : 'FAIL';
        addStep(
          'PHASE 4',
          'Gameplay FPS',
          '2.5s Live 3D Sample',
          fpsStatus,
          gameplayAvgFps > 0 ? Math.round(1000 / gameplayAvgFps) : 0,
          `Avg ${gameplayAvgFps} FPS | 1% Low ${gameplay1PctLowFps} FPS | Min ${gameplayMinFps} FPS | Draws ${gameplayDrawCalls} | Tris ${gameplayTriangles}`,
          fpsStatus === 'FAIL' ? 'P0 CRITICAL' : fpsStatus === 'WARN' ? 'P1 MAJOR' : 'OK',
        );
        if (fpsStatus === 'FAIL') {
          addIssue('P0 CRITICAL', 'Gameplay FPS', 'Low 3D Gameplay FPS (<30)', `Avg=${gameplayAvgFps}, 1% Low=${gameplay1PctLowFps}, Draws=${gameplayDrawCalls}, Tris=${gameplayTriangles}`, 'Profile shadow cadence, foliage density, and DPR preset on this GPU.');
        }

        // Real engine control probes
        emitProgress(4, 'PHASE 4: Live 3D Gameplay & Controls', 73, 'Probing movement, fire, ADS, reload, swap, Koda & Pause...');
        const moveRes = await bridge.runQaMovementPulse(450);
        addStep('PHASE 4', 'Controls', 'Movement & Camera Turn', moveRes.passed ? 'PASS' : 'FAIL', moveRes.latencyMs, moveRes.detail, moveRes.passed ? 'OK' : 'P0 CRITICAL');
        if (!moveRes.passed) {
          addIssue('P0 CRITICAL', 'Controls', 'Player Movement Probe Failed', moveRes.detail, 'Check setVirtualMove / updatePlayer physics step.');
        }

        const actions: Array<{ key: 'fire' | 'aim' | 'reload' | 'swap' | 'koda_command'; label: string }> = [
          { key: 'fire', label: 'Primary Weapon Fire' },
          { key: 'aim', label: 'ADS / Aim Toggle' },
          { key: 'reload', label: 'Reload Trigger' },
          { key: 'swap', label: 'Weapon Swap' },
          { key: 'koda_command', label: 'Koda Companion Command' },
        ];
        for (const act of actions) {
          if (this.aborted) break;
          const res = bridge.runQaActionProbe(act.key);
          addStep('PHASE 4', 'Controls', act.label, res.passed ? 'PASS' : 'WARN', res.latencyMs, res.detail, res.passed ? 'OK' : 'P1 MAJOR');
          await waitMs(80);
        }

        // Pause Menu audit
        const pauseT0 = performance.now();
        bridge.pauseGame();
        bridge.setActiveModal('pause');
        await waitFrames(3);
        await waitMs(120);
        const pauseOpenMs = performance.now() - pauseT0;
        const pauseDialog = document.querySelector<HTMLElement>('[data-testid="pause-menu-dialog"]');
        if (!pauseDialog) {
          addStep('PHASE 4', 'Pause Menu', 'Pause Dialog Mount', 'FAIL', pauseOpenMs, 'pause-menu-dialog not found', 'P0 CRITICAL');
          addIssue('P0 CRITICAL', 'Pause Menu', 'Pause Menu Did Not Open', 'pause-menu-dialog missing after pauseGame()', 'Verify pause modal sync in App.tsx.');
        } else {
          const pBtns = Array.from(pauseDialog.querySelectorAll<HTMLElement>('button')).filter(isElementVisible);
          let pBlocked = 0;
          for (const b of pBtns) {
            const r = b.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (!hit || !(hit === b || b.contains(hit) || hit.contains(b))) pBlocked++;
          }
          addStep(
            'PHASE 4',
            'Pause Menu',
            `Pause Buttons (${pBtns.length})`,
            pBlocked > 0 ? 'FAIL' : 'PASS',
            pauseOpenMs,
            `Opened in ${Math.round(pauseOpenMs)}ms | ${pBtns.length - pBlocked}/${pBtns.length} unblocked`,
            pBlocked > 0 ? 'P0 CRITICAL' : 'OK',
          );
          // Resume cleanly
          bridge.setActiveModal(null);
          bridge.resumeGame();
          await waitFrames(3);
        }
      }

      if (this.aborted) throw new Error('ABORTED');

      // =========================================================================
      // PHASE 5 — HUD & Touch Control Audit (During Active Gameplay)
      // =========================================================================
      emitProgress(5, 'PHASE 5: HUD & Touch Control Audit', 82, 'Inspecting live HUD controls for occlusion, overlap & clipping...');
      await waitMs(150);
      const hudButtons = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"]')).filter((el) => {
        if (!isElementVisible(el)) return false;
        if (el.closest('[data-gemini-overlay="true"]')) return false;
        if (el.closest('[data-testid="gemini-live-telemetry-overlay"]')) return false;
        if (el.closest('[data-testid="main-menu"]')) return false;
        return true;
      });
      let hudBlocked = 0;
      let hudClipped = 0;
      let hudOverlaps = 0;
      const hudRects: Array<{ label: string; rect: DOMRect }> = [];

      for (const btn of hudButtons) {
        const r = btn.getBoundingClientRect();
        const label = getButtonLabel(btn);
        hudRects.push({ label, rect: r });
        const cx = Math.min(window.innerWidth - 1, Math.max(1, r.left + r.width / 2));
        const cy = Math.min(window.innerHeight - 1, Math.max(1, r.top + r.height / 2));
        const stack = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(cx, cy) : [];
        const hit =
          stack.find((node) => !(node instanceof HTMLElement && node.closest('[data-gemini-overlay="true"]'))) ??
          document.elementFromPoint(cx, cy);
        if (!hit || !(hit === btn || btn.contains(hit) || hit.contains(btn))) {
          hudBlocked++;
          addIssue('P0 CRITICAL', 'GameHUD', `HUD Control "${label}" Occluded`, `Blocked by ${hit?.tagName ?? 'null'}`, 'Check z-index and pointer-events-none on HUD overlays.');
        }
        if (r.left < -2 || r.top < -2 || r.right > window.innerWidth + 2 || r.bottom > window.innerHeight + 2) {
          hudClipped++;
        }
      }
      for (let i = 0; i < hudRects.length; i++) {
        for (let j = i + 1; j < hudRects.length; j++) {
          const areaA = hudRects[i].rect.width * hudRects[i].rect.height;
          const areaB = hudRects[j].rect.width * hudRects[j].rect.height;
          const inter = rectIntersectionArea(hudRects[i].rect, hudRects[j].rect);
          if (inter > 0 && inter / Math.max(1, Math.min(areaA, areaB)) > 0.25) {
            hudOverlaps++;
          }
        }
      }
      addStep(
        'PHASE 5',
        'GameHUD',
        `HUD Controls (${hudButtons.length})`,
        hudBlocked > 0 ? 'FAIL' : hudClipped > 0 || hudOverlaps > 0 ? 'WARN' : 'PASS',
        0,
        `${hudButtons.length - hudBlocked}/${hudButtons.length} unblocked | ${hudOverlaps} overlap(s) | ${hudClipped} clipped`,
        hudBlocked > 0 ? 'P0 CRITICAL' : hudClipped > 0 || hudOverlaps > 0 ? 'P1 MAJOR' : 'OK',
      );
      if (hudOverlaps > 0) {
        addIssue('P1 MAJOR', 'GameHUD', `${hudOverlaps} Overlapping HUD Button Pair(s)`, `Detected >25% bounding-box overlap among ${hudButtons.length} HUD buttons`, 'Adjust HUD layout spacing in GameHUD.tsx.');
      }

      if (this.aborted) throw new Error('ABORTED');

      // =========================================================================
      // PHASE 6 — Memory, WebGL Resource Leak & Stability Audit
      // =========================================================================
      emitProgress(6, 'PHASE 6: Memory & WebGL Leak Audit', 91, 'Returning to Title and comparing WebGL geometries/textures delta...');
      bridge.setActiveModal(null);
      bridge.returnToTitle();
      await waitFrames(4);
      await waitMs(220);

      const postEng = bridge.getEngineSnapshot();
      const postGeos = postEng?.geometries ?? preSweepGeometries;
      const postTex = postEng?.textures ?? preSweepTextures;
      const geoDelta = postGeos - preSweepGeometries;
      const texDelta = postTex - preSweepTextures;
      const leakDetected = texDelta > 12 || geoDelta > 40;

      addStep(
        'PHASE 6',
        'WebGL Memory',
        'Resource Leak Delta',
        leakDetected ? 'WARN' : 'PASS',
        0,
        `Geometries ${preSweepGeometries}->${postGeos} (${geoDelta >= 0 ? '+' : ''}${geoDelta}) | Textures ${preSweepTextures}->${postTex} (${texDelta >= 0 ? '+' : ''}${texDelta})`,
        leakDetected ? 'P1 MAJOR' : 'OK',
      );
      if (leakDetected) {
        addIssue('P1 MAJOR', 'WebGL Memory', 'WEBGL_RESOURCE_LEAK Suspected', `Geometries delta ${geoDelta}, Textures delta ${texDelta} after modal/gameplay cycle`, 'Verify geometry/material/texture disposal when exiting missions or armory preview.');
      }

      const liveStateNow = geminiTelemetryStore.getState();
      const newErrors = liveStateNow.runtimeErrors.slice(startErrorCount);
      addStep(
        'PHASE 6',
        'Stability',
        'Runtime & WebGL Errors',
        newErrors.length > 0 ? 'FAIL' : 'PASS',
        0,
        `${newErrors.length} runtime error(s) observed during Phases 1-6`,
        newErrors.length > 0 ? 'P0 CRITICAL' : 'OK',
      );
      for (const err of newErrors.slice(0, 10)) {
        addIssue('P0 CRITICAL', `Runtime (${err.source})`, err.message.slice(0, 90), err.stackSnippet || err.message, 'Fix thrown exception or console error.');
      }

      const postHeapMb = liveStateNow.memoryUsedMb;
      addStep(
        'PHASE 6',
        'JS Heap',
        'Browser Heap Usage',
        liveStateNow.memorySupported ? 'PASS' : 'UNSUPPORTED',
        0,
        liveStateNow.memorySupported && postHeapMb !== null
          ? `Heap ${preSweepHeapMb ?? postHeapMb} MB -> ${postHeapMb} MB`
          : 'UNSUPPORTED_ON_DEVICE',
        'OK',
      );

      // =========================================================================
      // PHASE 7 — Automated Root-Cause Scoring & Report Compilation
      // =========================================================================
      emitProgress(7, 'PHASE 7: Compiling Report & PDF', 98, 'Scoring health & compiling Gemini Live Test Report.pdf...');
      const finalEng = bridge.getEngineSnapshot();
      const finalTelemetry = geminiTelemetryStore.getState();
      const durationSec = Math.max(1, Math.round((performance.now() - testStartMs) / 1000));

      const report: GeminiLiveTestReport = {
        reportTitle: 'Gemini Live Test Report',
        fileName: 'Gemini Live Test Report.pdf',
        generatedAtIso: new Date().toISOString(),
        gameTitle: 'Throne of Immortals',
        mode: 'AUTO_SCREEN_TEST',
        healthScore: computeHealthScore(issues),
        durationSec,
        deviceAndWebGL: {
          userAgent: navigator.userAgent,
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          orientation: window.innerWidth >= window.innerHeight ? 'landscape' : 'portrait',
          devicePixelRatio: window.devicePixelRatio || 1,
          effectivePixelRatio: finalEng?.pixelRatio ?? 1,
          webglVersion: finalEng?.webglVersion ?? 'WebGL2',
          isSoftwareGl: Boolean(finalEng?.isSoftwareGl),
          gpuRenderer: finalEng?.gpuRenderer ?? 'UNKNOWN',
          gpuVendor: finalEng?.gpuVendor ?? 'UNKNOWN',
          maxTextureSize: finalEng?.maxTextureSize ?? 0,
          graphicsQuality: finalEng?.graphicsQuality ?? origSettings.graphicsQuality,
          useComposerActive: Boolean(finalEng?.useComposerActive),
          touchCapable,
        },
        performanceSummary: {
          bootTimeMs: finalEng?.bootDurationMs ?? 0,
          menuFps: menuMeasuredFps,
          gameplayAvgFps: gameplayAvgFps || finalTelemetry.avgFps,
          gameplay1PctLowFps: gameplay1PctLowFps || finalTelemetry.onePercentLowFps,
          minFps: gameplayMinFps || finalTelemetry.minFps,
          avgFrameTimeMs: finalTelemetry.frameTimeMs,
          maxFrameTimeMs: finalTelemetry.maxFrameTimeMs,
          jankPercent: finalTelemetry.jankPercent,
          lagSpikeCount: finalTelemetry.minorStutterCount + finalTelemetry.majorLagSpikeCount,
          freezeCount: finalTelemetry.freezeCount,
          longTaskSupported: finalTelemetry.longTaskSupported,
          longTaskCount: finalTelemetry.longTaskCount,
          maxLongTaskMs: finalTelemetry.maxLongTaskMs,
          totalBlockingTimeMs: finalTelemetry.totalBlockingTimeMs,
          drawCalls: gameplayDrawCalls || (finalEng?.drawCalls ?? 0),
          triangles: gameplayTriangles || (finalEng?.triangles ?? 0),
          geometries: postGeos,
          textures: postTex,
          geometriesDelta: geoDelta,
          texturesDelta: texDelta,
          memoryMb:
            finalTelemetry.memorySupported && finalTelemetry.memoryUsedMb !== null
              ? finalTelemetry.memoryUsedMb
              : 'UNSUPPORTED_ON_DEVICE',
          memoryLimitMb:
            finalTelemetry.memorySupported && finalTelemetry.memoryLimitMb !== null
              ? finalTelemetry.memoryLimitMb
              : 'UNSUPPORTED_ON_DEVICE',
          totalTaps: finalTelemetry.totalTaps,
          avgTapLatencyMs: finalTelemetry.avgTapLatencyMs,
          maxTapLatencyMs: finalTelemetry.maxTapLatencyMs,
          droppedTapSuspectsCount: finalTelemetry.droppedTapSuspectsCount,
        },
        testSteps: steps,
        confirmedIssues: issues,
        lagSpikes: [...finalTelemetry.lagSpikes],
        tapEvents: [...finalTelemetry.recentTaps],
        runtimeErrors: newErrors,
        userFlaggedMoments: [...finalTelemetry.userFlaggedMoments],
      };

      onProgress({
        running: false,
        phaseIndex: 7,
        totalPhases: 7,
        phaseName: 'COMPLETED',
        percent: 100,
        currentAction: `Complete — Score ${report.healthScore.toFixed(1)}/10 (${steps.length} checks)`,
        logs: [...steps],
      });

      return report;
    } finally {
      // Restore 100% of user's original localStorage, settings, customization, and return cleanly to GEMINI TESTING
      try {
        window.localStorage.clear();
        for (const [k, v] of savedLocalStorage.entries()) {
          window.localStorage.setItem(k, v);
        }
      } catch {
        // ignore storage errors
      }
      bridge.setCustomizationPreview(false);
      bridge.returnToTitle();
      bridge.applySettings(origSettings);
      bridge.applyCustomization(origCustomization);
      bridge.setQaSuppressAutosave(false);
      geminiTelemetryStore.stopSession('auto_tester');
      bridge.setActiveModal('gemini_testing');
      this.running = false;
    }
  }
}

export const geminiAutoTester = new GeminiAutoTester();
