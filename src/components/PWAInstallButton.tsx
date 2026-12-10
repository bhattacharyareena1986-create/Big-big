import React, { useEffect, useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export const isNativeCapacitor = (): boolean =>
  typeof window !== 'undefined' &&
  Boolean(
    (
      window as unknown as {
        Capacitor?: { isNativePlatform?: () => boolean };
      }
    ).Capacitor?.isNativePlatform?.(),
  );

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isNativeCapacitor());
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (isNativeCapacitor()) {
      setIsInstalled(true);
      return;
    }

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIOSDevice);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export const OfflineIndicator: React.FC<{ hidden?: boolean }> = ({ hidden = false }) => {
  const isOnline = useOnlineStatus();

  if (hidden || isNativeCapacitor() || isOnline) return null;

  return (
    <div
      data-testid="offline-indicator"
      className="fixed top-2 left-1/2 -translate-x-1/2 z-50 pointer-events-none flex items-center gap-2 bg-[#141c24] border border-[#cfa253] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#f0ebe0]"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#cfa253]" />
      <span>Offline Campaign Active — Local Save &amp; Cached Assets</span>
    </div>
  );
};

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isNativeCapacitor() || isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          compact
            ? 'flex items-center gap-1.5 px-3 py-1.5 bg-[#121a23] hover:bg-[#cfa253] hover:text-[#090d11] text-[#e6e0d2] text-[11px] font-bold tracking-[0.14em] uppercase border border-[#cfa253]/60 transition-colors cursor-pointer'
            : 'w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] text-xs font-bold tracking-[0.16em] uppercase transition-colors cursor-pointer'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span>INSTALL ANDROID / OFFLINE APP</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={
          compact
            ? 'flex items-center gap-1.5 px-3 py-1.5 bg-[#121a23] hover:bg-[#1e2a36] text-[#d5d0c4] text-[11px] font-bold tracking-[0.14em] uppercase border border-[#2c3846] hover:border-[#cfa253]/60 transition-colors cursor-pointer'
            : 'w-full flex items-center justify-center gap-2 px-4 py-2 bg-[#141d26] hover:bg-[#1e2b38] text-[#e6e0d2] text-xs font-bold tracking-[0.14em] uppercase border border-[#cfa253]/50 transition-colors cursor-pointer'
        }
      >
        <Smartphone className="w-3.5 h-3.5 text-[#cfa253]" />
        <span>{isIOS ? 'INSTALL ON IOS' : 'ANDROID / OFFLINE INSTALL GUIDE'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#05080b]/85 p-4 pointer-events-auto">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install Throne of Immortals Offline App"
            className="w-full max-w-md bg-[#0c1117] border-2 border-[#cfa253]/70 p-6 text-left"
          >
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#cfa253]">
              STANDALONE ANDROID &amp; OFFLINE PACKAGING
            </div>
            <h3 className="font-cinzel text-lg font-bold text-[#f2ede2] mt-1">
              INSTALL THRONE OF IMMORTALS
            </h3>
            {isIOS ? (
              <p className="mt-3 text-xs text-[#cdc8bc] font-body leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.<br />
                2. Select <strong>Add to Home Screen</strong> to launch Throne of Immortals in full-screen offline standalone mode.
              </p>
            ) : (
              <div className="mt-3 text-xs text-[#cdc8bc] font-body leading-relaxed space-y-2">
                <p>
                  <strong>Android Chrome / Edge Standalone Install:</strong> Open the browser menu (⋮) and tap{' '}
                  <strong className="text-[#e6be70]">Install App</strong> or{' '}
                  <strong className="text-[#e6be70]">Add to Home screen</strong>. All 3D shaders, PBR textures, and multi-slot saves are cached locally for 100% offline play.
                </p>
                <p>
                  <strong>Native Android APK (Capacitor):</strong> Project includes{' '}
                  <code className="text-[#cfa253]">capacitor.config.json</code> (<code className="text-[#cfa253]">com.throneofimmortals.game</code>) targeting the compiled <code className="text-[#cfa253]">dist/</code> bundle.
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full py-2 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              CLOSE GUIDE
            </button>
          </div>
        </div>
      )}
    </>
  );
};
