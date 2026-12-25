import {createRoot} from 'react-dom/client';
import {Capacitor} from '@capacitor/core';
import {CapacitorUpdater} from '@capgo/capacitor-updater';
import App from './App.tsx';
import './index.css';
import {
  clearWebViewCachesOnNativeStartup,
  notifyOtaAppReadyOnce,
} from './game/otaUpdateService';

createRoot(document.getElementById('root')!).render(<App />);

// Immediate native anti-rollback handshake + WebView cache/SW cleanup at app bootstrap
// BEFORE heavy Three.js scene/texture initialization (idempotent; App.tsx keeps a safe backup call).
if (Capacitor.isNativePlatform()) {
  try {
    (
      window as unknown as {
        AndroidNativeOTA?: { confirmBundleReady?: () => boolean };
      }
    ).AndroidNativeOTA?.confirmBundleReady?.();
  } catch {
    // Non-fatal if native OTA bridge is unavailable
  }
  void notifyOtaAppReadyOnce({
    isNativePlatform: true,
    notifyFn: () => CapacitorUpdater.notifyAppReady(),
  });
  const runCacheCleanup = () => {
    void clearWebViewCachesOnNativeStartup({ isNativePlatform: true });
  };
  const winWithIdle = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
  };
  if (typeof winWithIdle.requestIdleCallback === 'function') {
    winWithIdle.requestIdleCallback(runCacheCleanup, { timeout: 300 });
  } else {
    window.setTimeout(runCacheCleanup, 300);
  }
}

// Register Service Worker ONLY in web/PWA browsers — never inside Capacitor Android WebView
if (
  !Capacitor.isNativePlatform() &&
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator
) {
  window.addEventListener(
    'load',
    () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    },
    { once: true },
  );
}

if (import.meta.env.DEV && !Capacitor.isNativePlatform()) {
  import('./dev/QuickSourceZipExporter')
    .then(({ mountDevZipExporter }) => mountDevZipExporter())
    .catch(() => {});
}
