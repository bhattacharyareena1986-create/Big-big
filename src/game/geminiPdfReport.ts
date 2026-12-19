/**
 * Throne of Immortals — Zero-Dependency Pure TypeScript PDF 1.4 Binary Writer
 * Generates spec-compliant "Gemini Live Test Report.pdf" offline on Android WebView & Desktop,
 * plus 1-Tap Clipboard Markdown export and Web Share / Blob Download helpers.
 */

import { Capacitor } from '@capacitor/core';
import type { GeminiLiveTestReport } from './geminiTelemetryStore';

export const GEMINI_PDF_FILENAME = 'Gemini Live Test Report.pdf';

/**
 * Sanitizes any string into WinAnsi/ASCII-safe text and escapes PDF literal string delimiters.
 */
export function sanitizePdfWinAnsi(input: string): string {
  const normalized = String(input ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2192/g, '->')
    .replace(/\u00B7/g, ' | ')
    .replace(/[^\x20-\x7E]/g, ' ');
  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapTextLines(text: string, maxChars: number): string[] {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!cur) {
      if (w.length <= maxChars) {
        cur = w;
      } else {
        for (let offset = 0; offset < w.length; offset += maxChars) {
          lines.push(w.slice(offset, offset + maxChars));
        }
      }
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      if (w.length <= maxChars) {
        cur = w;
      } else {
        cur = '';
        for (let offset = 0; offset < w.length; offset += maxChars) {
          const chunk = w.slice(offset, offset + maxChars);
          if (offset + maxChars < w.length) lines.push(chunk);
          else cur = chunk;
        }
      }
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

interface PdfPageDraft {
  ops: string[];
  y: number;
}

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN_X = 42;
const BOTTOM_Y = 54;

/**
 * Generates raw PDF 1.4 binary bytes for a GeminiLiveTestReport with automatic A4 pagination.
 */
export function buildGeminiLiveTestPdfBytes(report: GeminiLiveTestReport): Uint8Array {
  const pages: PdfPageDraft[] = [];

  const startNewPage = (isFirst: boolean): PdfPageDraft => {
    const page: PdfPageDraft = { ops: [], y: PAGE_H - 42 };
    if (isFirst) {
      // Dark obsidian title banner
      page.ops.push('0.05 0.08 0.11 rg');
      page.ops.push(`${MARGIN_X} ${PAGE_H - 102} ${PAGE_W - MARGIN_X * 2} 66 re f`);
      page.ops.push('0.39 0.85 1.00 RG 1.2 w');
      page.ops.push(`${MARGIN_X} ${PAGE_H - 102} ${PAGE_W - MARGIN_X * 2} 66 re S`);

      // Banner title text
      page.ops.push('0.96 0.84 0.48 rg');
      page.ops.push(`BT /F2 14 Tf ${MARGIN_X + 12} ${PAGE_H - 60} Td (${sanitizePdfWinAnsi('GEMINI LIVE TEST REPORT - THRONE OF IMMORTALS')}) Tj ET`);
      page.ops.push('0.86 0.92 0.97 rg');
      page.ops.push(
        `BT /F3 8.5 Tf ${MARGIN_X + 12} ${PAGE_H - 76} Td (${sanitizePdfWinAnsi(
          `MODE: ${report.mode}  |  GENERATED: ${report.generatedAtIso.replace('T', ' ').slice(0, 19)} UTC  |  DURATION: ${report.durationSec}s`,
        )}) Tj ET`,
      );
      page.ops.push('0.39 0.85 1.00 rg');
      page.ops.push(
        `BT /F2 10.5 Tf ${MARGIN_X + 12} ${PAGE_H - 93} Td (${sanitizePdfWinAnsi(
          `HEALTH SCORE: ${report.healthScore.toFixed(1)} / 10.0  |  ISSUES: ${report.confirmedIssues.length}  |  TESTS: ${report.testSteps.length}  |  ERRORS: ${report.runtimeErrors.length}`,
        )}) Tj ET`,
      );
      page.y = PAGE_H - 120;
    } else {
      // Compact continuation header bar
      page.ops.push('0.10 0.14 0.19 rg');
      page.ops.push(`${MARGIN_X} ${PAGE_H - 58} ${PAGE_W - MARGIN_X * 2} 22 re f`);
      page.ops.push('0.92 0.94 0.96 rg');
      page.ops.push(
        `BT /F2 9 Tf ${MARGIN_X + 10} ${PAGE_H - 50} Td (${sanitizePdfWinAnsi(
          `GEMINI LIVE TEST REPORT - THRONE OF IMMORTALS (${report.mode})`,
        )}) Tj ET`,
      );
      page.y = PAGE_H - 76;
    }
    pages.push(page);
    return page;
  };

  let curPage = startNewPage(true);

  const ensureSpace = (neededPt: number) => {
    if (curPage.y - neededPt < BOTTOM_Y) {
      curPage = startNewPage(false);
    }
  };

  const addSectionHeader = (title: string) => {
    ensureSpace(28);
    curPage.y -= 6;
    curPage.ops.push('0.11 0.16 0.22 rg');
    curPage.ops.push(`${MARGIN_X} ${curPage.y - 14} ${PAGE_W - MARGIN_X * 2} 17 re f`);
    curPage.ops.push('0.96 0.84 0.48 rg');
    curPage.ops.push(`BT /F2 9.5 Tf ${MARGIN_X + 8} ${curPage.y - 9} Td (${sanitizePdfWinAnsi(title)}) Tj ET`);
    curPage.y -= 24;
  };

  const addLine = (
    text: string,
    opts?: { font?: 'F1' | 'F2' | 'F3'; size?: number; color?: string; indent?: number; maxChars?: number },
  ) => {
    const font = opts?.font ?? 'F1';
    const size = opts?.size ?? 8.5;
    const color = opts?.color ?? '0.12 0.15 0.19';
    const indent = opts?.indent ?? 0;
    const maxChars = opts?.maxChars ?? (font === 'F3' ? 88 : 96);
    const wrapped = wrapTextLines(text, maxChars);
    const lineH = size + 3.2;
    for (let i = 0; i < wrapped.length; i++) {
      ensureSpace(lineH + 2);
      curPage.ops.push(`${color} rg`);
      curPage.ops.push(
        `BT /${font} ${size} Tf ${MARGIN_X + indent} ${curPage.y} Td (${sanitizePdfWinAnsi(wrapped[i])}) Tj ET`,
      );
      curPage.y -= lineH;
    }
  };

  // 1. EXECUTIVE PERFORMANCE & HARDWARE TABLE
  const dev = report.deviceAndWebGL;
  const perf = report.performanceSummary;
  addSectionHeader('1. EXECUTIVE HARDWARE, WEBGL & PERFORMANCE SUMMARY');
  addLine(
    `GPU Renderer: ${dev.gpuRenderer}  |  Vendor: ${dev.gpuVendor}`,
    { font: 'F3', size: 8 },
  );
  addLine(
    `WebGL: ${dev.webglVersion} (SoftwareGL: ${dev.isSoftwareGl ? 'YES' : 'NO'})  |  MaxTex: ${dev.maxTextureSize}  |  Preset: ${dev.graphicsQuality}  |  Composer: ${dev.useComposerActive ? 'ON' : 'OFF'}`,
    { font: 'F3', size: 8 },
  );
  addLine(
    `Viewport: ${dev.viewport} (${dev.orientation})  |  Device DPR: ${dev.devicePixelRatio}  |  Effective DPR: ${dev.effectivePixelRatio.toFixed(2)}  |  Touch: ${dev.touchCapable ? 'YES' : 'NO'}`,
    { font: 'F3', size: 8 },
  );
  addLine(
    `Boot Time: ${perf.bootTimeMs}ms  |  Menu FPS: ${perf.menuFps}  |  Gameplay Avg FPS: ${perf.gameplayAvgFps}  |  1% Low: ${perf.gameplay1PctLowFps}  |  Min FPS: ${perf.minFps}`,
    { font: 'F3', size: 8 },
  );
  addLine(
    `Avg Frame: ${perf.avgFrameTimeMs}ms  |  Worst Frame: ${perf.maxFrameTimeMs}ms  |  Jank (>33ms): ${perf.jankPercent}%  |  Spikes (>36ms): ${perf.lagSpikeCount}  |  Freezes (>250ms): ${perf.freezeCount}`,
    { font: 'F3', size: 8 },
  );
  addLine(
    `Long Tasks: ${perf.longTaskSupported ? `${perf.longTaskCount} (max ${perf.maxLongTaskMs}ms, TBT ${perf.totalBlockingTimeMs}ms)` : 'UNSUPPORTED_ON_DEVICE'}  |  Heap: ${perf.memoryMb === 'UNSUPPORTED_ON_DEVICE' ? 'UNSUPPORTED_ON_DEVICE' : `${perf.memoryMb} MB / ${perf.memoryLimitMb} MB`}`,
    { font: 'F3', size: 8 },
  );
  addLine(
    `WebGL Draw Calls: ${perf.drawCalls}  |  Triangles: ${perf.triangles}  |  Geometries: ${perf.geometries} (delta ${perf.geometriesDelta >= 0 ? '+' : ''}${perf.geometriesDelta})  |  Textures: ${perf.textures} (delta ${perf.texturesDelta >= 0 ? '+' : ''}${perf.texturesDelta})`,
    { font: 'F3', size: 8 },
  );
  addLine(
    `Button Input: ${perf.totalTaps} taps  |  Avg Latency: ${perf.avgTapLatencyMs}ms  |  Max: ${perf.maxTapLatencyMs}ms  |  Dropped Tap Suspects: ${perf.droppedTapSuspectsCount}`,
    { font: 'F3', size: 8 },
  );

  // 2. PRIORITIZED BUG & ISSUE LIST
  addSectionHeader(`2. PRIORITIZED CONFIRMED ISSUES (${report.confirmedIssues.length})`);
  if (report.confirmedIssues.length === 0) {
    addLine('No P0, P1, or P2 defects detected during this diagnostic run.', {
      font: 'F2',
      color: '0.10 0.50 0.24',
    });
  } else {
    for (let i = 0; i < report.confirmedIssues.length; i++) {
      const iss = report.confirmedIssues[i];
      const col =
        iss.severity === 'P0 CRITICAL'
          ? '0.78 0.12 0.12'
          : iss.severity === 'P1 MAJOR'
            ? '0.72 0.38 0.04'
            : '0.18 0.36 0.62';
      addLine(`[${iss.severity}] ${iss.timestamp} (${iss.module}) - ${iss.title}`, {
        font: 'F2',
        size: 8.5,
        color: col,
      });
      addLine(`Evidence: ${iss.evidence}`, { font: 'F3', size: 7.8, indent: 10 });
      addLine(`Fix Hint: ${iss.fixHint}`, { font: 'F1', size: 8, indent: 10, color: '0.24 0.28 0.34' });
    }
  }

  // 3. COMPLETE MODULE-BY-MODULE TEST LEDGER
  addSectionHeader(`3. COMPLETE MODULE-BY-MODULE TEST LEDGER (${report.testSteps.length} CHECKS)`);
  for (let i = 0; i < report.testSteps.length; i++) {
    const st = report.testSteps[i];
    const col =
      st.status === 'FAIL'
        ? '0.78 0.12 0.12'
        : st.status === 'WARN' || st.status === 'SLOW'
          ? '0.68 0.36 0.04'
          : st.status === 'UNSUPPORTED'
            ? '0.40 0.44 0.50'
            : '0.09 0.45 0.22';
    addLine(
      `[${st.status}] ${st.phase} | ${st.module} :: ${st.target} (${Math.round(st.latencyMs)}ms) - ${st.detail}`,
      { font: 'F3', size: 7.6, color: col, maxChars: 92 },
    );
  }

  // 4. LAG SPIKE & USER-MARKED TIMELINE
  addSectionHeader(
    `4. LAG SPIKE & USER-FLAGGED TIMELINE (${report.lagSpikes.length} SPIKES, ${report.userFlaggedMoments.length} USER FLAGS)`,
  );
  if (report.userFlaggedMoments.length > 0) {
    addLine('User-Flagged Video Moments:', { font: 'F2', size: 8.5, color: '0.52 0.18 0.68' });
    for (const u of report.userFlaggedMoments) {
      addLine(
        `${u.timestamp} [USER_FLAG] FPS:${u.fps} Phase:${u.phase} Draws:${u.drawCalls} LastBtn:${u.lastButton} - ${u.note}`,
        { font: 'F3', size: 7.8, indent: 8 },
      );
    }
  }
  if (report.lagSpikes.length === 0) {
    addLine('Zero frame lag spikes (>36ms) recorded.', { font: 'F1', size: 8.2, color: '0.10 0.48 0.24' });
  } else {
    for (const sp of report.lagSpikes.slice(0, 35)) {
      addLine(
        `${sp.timestamp} [${sp.severity}] ${sp.durationMs}ms | Phase: ${sp.phase} | Modal: ${sp.activeModal ?? 'none'}`,
        { font: 'F3', size: 7.6, indent: 8 },
      );
    }
    if (report.lagSpikes.length > 35) {
      addLine(`... plus ${report.lagSpikes.length - 35} additional spike entries recorded in session.`, {
        font: 'F1',
        size: 7.8,
        indent: 8,
      });
    }
  }

  // 5. RUNTIME ERRORS & STACK SNIPPETS
  addSectionHeader(`5. RUNTIME, CONSOLE & WEBGL ERRORS (${report.runtimeErrors.length})`);
  if (report.runtimeErrors.length === 0) {
    addLine('Zero runtime JavaScript, Promise, Console, or WebGL errors captured.', {
      font: 'F2',
      color: '0.10 0.50 0.24',
    });
  } else {
    for (const err of report.runtimeErrors.slice(0, 25)) {
      addLine(`${err.timestamp} [${err.source}] ${err.message}`, {
        font: 'F3',
        size: 7.8,
        color: '0.78 0.12 0.12',
      });
      if (err.stackSnippet) {
        addLine(`Stack: ${err.stackSnippet}`, { font: 'F3', size: 7.2, indent: 10 });
      }
    }
  }

  // 6. COMPACT GEMINI SUMMARY BLOCK
  addSectionHeader('6. READY-TO-PASTE GEMINI DIAGNOSTIC SUMMARY');
  const passCount = report.testSteps.filter((s) => s.status === 'PASS').length;
  const failCount = report.testSteps.filter((s) => s.status === 'FAIL').length;
  const warnCount = report.testSteps.filter((s) => s.status === 'WARN' || s.status === 'SLOW').length;
  addLine(
    `THRONE_OF_IMMORTALS_QA | SCORE=${report.healthScore.toFixed(1)}/10 | MODE=${report.mode} | PASS=${passCount} WARN=${warnCount} FAIL=${failCount} ERR=${report.runtimeErrors.length} | GPU=${dev.gpuRenderer} | PRESET=${dev.graphicsQuality} | DPR=${dev.effectivePixelRatio.toFixed(2)} | FPS_AVG=${perf.gameplayAvgFps} FPS_1LOW=${perf.gameplay1PctLowFps} DRAW=${perf.drawCalls} TRIS=${perf.triangles} | FREEZES=${perf.freezeCount} SPIKES=${perf.lagSpikeCount} DROPPED_TAPS=${perf.droppedTapSuspectsCount}`,
    { font: 'F3', size: 7.5, maxChars: 90 },
  );

  // Add page footer ("Page X of N") to every page
  const totalPages = pages.length;
  for (let idx = 0; idx < totalPages; idx++) {
    const p = pages[idx];
    p.ops.push('0.78 0.82 0.86 RG 0.6 w');
    p.ops.push(`${MARGIN_X} 38 m ${PAGE_W - MARGIN_X} 38 l S`);
    p.ops.push('0.38 0.43 0.49 rg');
    p.ops.push(
      `BT /F1 8 Tf ${MARGIN_X} 26 Td (${sanitizePdfWinAnsi(
        'Throne of Immortals - Built-In Gemini Testing Diagnostic OS',
      )}) Tj ET`,
    );
    p.ops.push(
      `BT /F2 8 Tf ${PAGE_W - MARGIN_X - 58} 26 Td (${sanitizePdfWinAnsi(
        `Page ${idx + 1} of ${totalPages}`,
      )}) Tj ET`,
    );
  }

  // Assemble PDF 1.4 objects with exact byte offsets
  // Obj 1: Catalog, Obj 2: Pages, Obj 3: F1 Helvetica, Obj 4: F2 Helvetica-Bold, Obj 5: F3 Courier
  // Page i: Page obj = 6 + i*2, Content stream obj = 7 + i*2
  const objects: string[] = [];
  const pageObjIds: number[] = [];
  for (let i = 0; i < totalPages; i++) {
    pageObjIds.push(6 + i * 2);
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`,
  );
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n');

  for (let i = 0; i < totalPages; i++) {
    const pageId = 6 + i * 2;
    const contentId = 7 + i * 2;
    const streamStr = `${pages[i].ops.join('\n')}\n`;
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}endstream\nendobj\n`,
    );
  }

  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const parts: string[] = [header];
  const offsets: number[] = [0]; // obj 0 is free head
  let byteCursor = header.length;

  // Since all object text is strictly 7-bit ASCII (header has 4 Latin-1 bytes), string length === byte length!
  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteCursor);
    parts.push(objects[i]);
    byteCursor += objects[i].length;
  }

  const xrefOffset = byteCursor;
  const totalObjCount = objects.length + 1;
  let xref = `xref\n0 ${totalObjCount}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${totalObjCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(xref, trailer);

  const fullStr = parts.join('');
  const bytes = new Uint8Array(fullStr.length);
  for (let i = 0; i < fullStr.length; i++) {
    bytes[i] = fullStr.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function buildGeminiLiveTestPdf(report: GeminiLiveTestReport): Blob {
  const bytes = buildGeminiLiveTestPdfBytes(report);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/pdf' });
}

export function formatGeminiReportAsText(report: GeminiLiveTestReport): string {
  const dev = report.deviceAndWebGL;
  const perf = report.performanceSummary;
  const passCount = report.testSteps.filter((s) => s.status === 'PASS').length;
  const warnCount = report.testSteps.filter((s) => s.status === 'WARN' || s.status === 'SLOW').length;
  const failCount = report.testSteps.filter((s) => s.status === 'FAIL').length;

  const lines: string[] = [
    `# GEMINI LIVE TEST REPORT — ${report.gameTitle}`,
    `Mode: ${report.mode} | Generated: ${report.generatedAtIso} | Duration: ${report.durationSec}s`,
    `Health Score: **${report.healthScore.toFixed(1)} / 10.0** | PASS: ${passCount} | WARN/SLOW: ${warnCount} | FAIL: ${failCount} | ERRORS: ${report.runtimeErrors.length}`,
    '',
    '## Hardware & WebGL',
    `- GPU: ${dev.gpuRenderer} (${dev.gpuVendor})`,
    `- WebGL: ${dev.webglVersion} (SoftwareGL: ${dev.isSoftwareGl}) | MaxTex: ${dev.maxTextureSize}`,
    `- Viewport: ${dev.viewport} (${dev.orientation}) | Device DPR: ${dev.devicePixelRatio} | Effective DPR: ${dev.effectivePixelRatio.toFixed(2)}`,
    `- Preset: ${dev.graphicsQuality} | Composer: ${dev.useComposerActive ? 'ON' : 'OFF'} | Touch: ${dev.touchCapable}`,
    '',
    '## Performance Metrics',
    `- Boot: ${perf.bootTimeMs}ms | Menu FPS: ${perf.menuFps} | Gameplay Avg FPS: ${perf.gameplayAvgFps} | 1% Low: ${perf.gameplay1PctLowFps} | Min FPS: ${perf.minFps}`,
    `- Frame Time: Avg ${perf.avgFrameTimeMs}ms | Worst ${perf.maxFrameTimeMs}ms | Jank (>33ms): ${perf.jankPercent}%`,
    `- Spikes (>36ms): ${perf.lagSpikeCount} | Freezes (>250ms): ${perf.freezeCount}`,
    `- Long Tasks: ${perf.longTaskSupported ? `${perf.longTaskCount} (Max ${perf.maxLongTaskMs}ms, TBT ${perf.totalBlockingTimeMs}ms)` : 'UNSUPPORTED_ON_DEVICE'}`,
    `- Draw Calls: ${perf.drawCalls} | Triangles: ${perf.triangles} | Geometries: ${perf.geometries} (${perf.geometriesDelta >= 0 ? '+' : ''}${perf.geometriesDelta}) | Textures: ${perf.textures} (${perf.texturesDelta >= 0 ? '+' : ''}${perf.texturesDelta})`,
    `- Heap Memory: ${perf.memoryMb === 'UNSUPPORTED_ON_DEVICE' ? 'UNSUPPORTED_ON_DEVICE' : `${perf.memoryMb} MB / ${perf.memoryLimitMb} MB`}`,
    `- Taps: ${perf.totalTaps} | Avg Latency: ${perf.avgTapLatencyMs}ms | Max: ${perf.maxTapLatencyMs}ms | Dropped Suspects: ${perf.droppedTapSuspectsCount}`,
    '',
    `## Confirmed Issues (${report.confirmedIssues.length})`,
  ];

  if (report.confirmedIssues.length === 0) {
    lines.push('- None detected.');
  } else {
    for (const iss of report.confirmedIssues) {
      lines.push(`- [${iss.severity}] ${iss.timestamp} (${iss.module}) ${iss.title}`);
      lines.push(`  Evidence: ${iss.evidence}`);
      lines.push(`  Fix Hint: ${iss.fixHint}`);
    }
  }

  lines.push('', `## Module-by-Module Test Ledger (${report.testSteps.length})`);
  for (const st of report.testSteps) {
    lines.push(`- [${st.status}] ${st.phase} / ${st.module} :: ${st.target} (${Math.round(st.latencyMs)}ms) — ${st.detail}`);
  }

  if (report.userFlaggedMoments.length > 0) {
    lines.push('', `## User-Flagged Video Moments (${report.userFlaggedMoments.length})`);
    for (const u of report.userFlaggedMoments) {
      lines.push(`- ${u.timestamp} FPS:${u.fps} Phase:${u.phase} Draws:${u.drawCalls} LastBtn:${u.lastButton} — ${u.note}`);
    }
  }

  if (report.lagSpikes.length > 0) {
    lines.push('', `## Lag Spike Timeline (${report.lagSpikes.length})`);
    for (const sp of report.lagSpikes.slice(0, 30)) {
      lines.push(`- ${sp.timestamp} [${sp.severity}] ${sp.durationMs}ms | Phase: ${sp.phase} | Modal: ${sp.activeModal ?? 'none'}`);
    }
  }

  lines.push('', `## Runtime Errors (${report.runtimeErrors.length})`);
  if (report.runtimeErrors.length === 0) {
    lines.push('- Zero errors captured.');
  } else {
    for (const err of report.runtimeErrors) {
      lines.push(`- ${err.timestamp} [${err.source}] ${err.message}${err.stackSnippet ? ` | ${err.stackSnippet}` : ''}`);
    }
  }

  return lines.join('\n');
}

export async function exportGeminiPdfReport(
  report: GeminiLiveTestReport,
): Promise<{ method: string; ok: boolean; message: string }> {
  try {
    const pdfBlob = buildGeminiLiveTestPdf(report);

    // Priority 1: Native Android / Mobile Web Share API (saves to Files/Drive or sends to Gemini)
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function' &&
      typeof File !== 'undefined'
    ) {
      try {
        const pdfFile = new File([pdfBlob], GEMINI_PDF_FILENAME, { type: 'application/pdf' });
        if (navigator.canShare({ files: [pdfFile] })) {
          await navigator.share({
            title: 'Gemini Live Test Report',
            text: `Throne of Immortals Diagnostic Report (Score ${report.healthScore.toFixed(1)}/10)`,
            files: [pdfFile],
          });
          return {
            method: 'web-share',
            ok: true,
            message: `Saved / Shared: ${GEMINI_PDF_FILENAME}`,
          };
        }
      } catch (shareErr) {
        // If user cancelled share sheet, don't force duplicate download; otherwise fall back to anchor download
        if (shareErr instanceof Error && shareErr.name === 'AbortError') {
          return {
            method: 'web-share-cancelled',
            ok: false,
            message: 'Share sheet dismissed. Tap again or use Copy Report.',
          };
        }
      }
    }

    // Priority 2: On native Android Capacitor WebView where Web Share is unavailable,
    // <a download="blob:..."> is silently blocked. Copy full text report honestly instead.
    if (typeof Capacitor !== 'undefined' && typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform()) {
      const copied = await copyGeminiReportToClipboard(report);
      return {
        method: copied ? 'clipboard-fallback' : 'webview-unavailable',
        ok: copied,
        message: 'WebView PDF download unavailable; full report copied to clipboard.',
      };
    }

    // Priority 3: Standard Desktop/Mobile Browser Blob Anchor Download
    const url = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = GEMINI_PDF_FILENAME;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 15000);

    return {
      method: 'blob-download',
      ok: true,
      message: `Saved / Shared: ${GEMINI_PDF_FILENAME}`,
    };
  } catch (err) {
    return {
      method: 'error',
      ok: false,
      message: `PDF export failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function copyGeminiReportToClipboard(report: GeminiLiveTestReport): Promise<boolean> {
  const text = formatGeminiReportAsText(report);
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to Android WebView textarea fallback
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
