import React, { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Maximize2, RotateCw } from 'lucide-react';
import { GAME_LOGO_SRC } from './TitleLockup';

type LockableOrientation = {
  lock?: (orientation: 'landscape' | 'landscape-primary' | 'landscape-secondary' | 'any') => Promise<void>;
};

export function isNativeAndroidCapacitor(): boolean {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return true;
    }
  } catch {
    // Fall back to window.Capacitor inspection
  }
  if (typeof window !== 'undefined') {
    const cap = (
      window as unknown as {
        Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
      }
    ).Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      if (typeof cap.getPlatform !== 'function' || cap.getPlatform() === 'android') {
        return true;
      }
    }
  }
  return false;
}

function isPortraitMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeAndroidCapacitor()) return false;
  const w = window.innerWidth;
  const h = window.innerHeight;
  return h > w && w < 900;
}

const LANDSCAPE_DISMISS_KEY = 'toi_landscape_guard_dismissed_v1';

function readDismissedSession(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(LANDSCAPE_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export function LandscapeGuard() {
  const nativeAndroid = isNativeAndroidCapacitor();
  const [isPortrait, setIsPortrait] = useState<boolean>(() =>
    nativeAndroid ? false : isPortraitMobileViewport(),
  );
  const [dismissed, setDismissed] = useState<boolean>(() =>
    nativeAndroid ? true : readDismissedSession(),
  );

  const dismissGuard = useCallback(() => {
    setDismissed(true);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(LANDSCAPE_DISMISS_KEY, '1');
      }
    } catch {
      // Ignore restricted storage contexts
    }
  }, []);

  const requestLandscapeLock = useCallback(async () => {
    if (nativeAndroid) return;
    try {
      const rootEl = document.documentElement;
      if (!document.fullscreenElement && rootEl.requestFullscreen) {
        await rootEl.requestFullscreen().catch(() => undefined);
      }
      const orient = window.screen?.orientation as unknown as LockableOrientation | undefined;
      if (orient?.lock) {
        await orient.lock('landscape').catch(() => undefined);
      }
    } catch {
      // Orientation lock is ignored on unsupported browsers; native Android APK enforces sensorLandscape
    }
  }, [nativeAndroid]);

  useEffect(() => {
    if (nativeAndroid) {
      return undefined;
    }
    let settleTimer: number | null = null;
    const syncOrientation = () => {
      const portraitNow = isPortraitMobileViewport();
      setIsPortrait(portraitNow);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      }, 180);
    };

    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);

    const onFirstTouch = () => {
      const orient = window.screen?.orientation as unknown as LockableOrientation | undefined;
      if (orient?.lock) {
        orient.lock('landscape').catch(() => undefined);
      }
    };
    window.addEventListener('pointerdown', onFirstTouch, { once: true, passive: true });

    return () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
      window.removeEventListener('pointerdown', onFirstTouch);
    };
  }, [nativeAndroid]);

  if (nativeAndroid || !isPortrait || dismissed) return null;

  return (
    <div
      data-testid="landscape-guard"
      className="fixed inset-0 z-[999] pointer-events-auto bg-[#040608]/98 flex flex-col items-center justify-center px-6 py-8 text-center select-none"
      role="dialog"
      aria-label="Rotate device to horizontal landscape mode"
    >
      <img
        src={GAME_LOGO_SRC}
        alt="Throne of Immortals"
        referrerPolicy="no-referrer"
        className="w-full max-w-[320px] max-h-[26vh] object-contain mb-6"
      />

      {/* Animated Phone-to-Horizontal Icon */}
      <div className="relative w-20 h-20 flex items-center justify-center mb-5">
        <div className="ti-rotate-phone w-9 h-14 rounded-lg border-2 border-[#cfa253] bg-[#0f161e] flex flex-col items-center justify-between py-1.5 shadow-[0_0_24px_rgba(207,162,83,0.28)]">
          <span className="w-3 h-0.5 rounded-full bg-[#cfa253]/70" />
          <RotateCw className="w-4 h-4 text-[#e8c373]" />
          <span className="w-2 h-2 rounded-full border border-[#cfa253]/70" />
        </div>
      </div>

      <h2 className="font-cinzel text-lg font-bold tracking-[0.18em] uppercase text-[#f2ead9]">
        Rotate to Horizontal
      </h2>
      <p className="mt-2 max-w-xs text-xs text-[#a8b2bd] font-body leading-relaxed">
        Throne of Immortals is engineered for full horizontal Android gameplay. Turn your device sideways for the complete widescreen battlefield.
      </p>

      <div className="mt-6 flex flex-col items-center gap-3 w-full max-w-[260px]">
        <button
          type="button"
          onClick={() => {
            void requestLandscapeLock();
          }}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#cfa253] hover:bg-[#e3b868] text-[#090d11] text-xs font-bold tracking-[0.16em] uppercase border border-[#f0cf88] transition-colors cursor-pointer touch-none"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>Lock Horizontal Mode</span>
        </button>

        <button
          type="button"
          data-testid="landscape-continue-btn"
          onPointerDown={(e) => {
            e.stopPropagation();
            dismissGuard();
          }}
          onClick={(e) => {
            e.stopPropagation();
            dismissGuard();
          }}
          className="text-[11px] tracking-[0.14em] uppercase text-[#8894a0] hover:text-[#e6e0d2] transition-colors cursor-pointer py-2 px-4 touch-none"
        >
          Continue Anyway
        </button>
      </div>
    </div>
  );
}
