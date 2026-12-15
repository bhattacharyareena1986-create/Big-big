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
  window.setTimeout(() => {
    void clearWebViewCachesOnNativeStartup({ isNativePlatform: true });
  }, 1800);
}

if (import.meta.env.DEV && !Capacitor.isNativePlatform()) {
  import('./dev/QuickSourceZipExporter')
    .then(({ mountDevZipExporter }) => mountDevZipExporter())
    .catch(() => {});
}
