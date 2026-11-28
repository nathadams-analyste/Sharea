import { useCallback, useEffect, useState } from 'react';
import {
  BeforeInstallPromptEvent,
  InstallPromptResult,
  PWADevicePlatform,
  detectPWADevicePlatform,
  isStandaloneMode,
  triggerInstallPrompt,
} from '../utils/pwaHelpers';

declare global {
  interface Window {
    __deferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__deferredInstallPrompt ?? null : null
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isStandaloneMode(window) : false
  );
  const [platform, setPlatform] = useState<PWADevicePlatform>(() =>
    typeof window !== 'undefined'
      ? detectPWADevicePlatform(window.navigator.userAgent, window.navigator.maxTouchPoints ?? 0)
      : 'desktop'
  );
  const [isPrompting, setIsPrompting] = useState(false);

  useEffect(() => {
    const syncStandalone = () => {
      setIsInstalled(isStandaloneMode(window));
    };

    syncStandalone();
    setPlatform(
      detectPWADevicePlatform(window.navigator.userAgent, window.navigator.maxTouchPoints ?? 0)
    );

    if (window.__deferredInstallPrompt) {
      setDeferredPrompt(window.__deferredInstallPrompt);
    }

    const handleInstallReady = () => {
      if (window.__deferredInstallPrompt) {
        setDeferredPrompt(window.__deferredInstallPrompt);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__deferredInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__deferredInstallPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
      setIsPrompting(false);
    };

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = () => syncStandalone();

    window.addEventListener('pwa-install-ready', handleInstallReady);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery?.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('pwa-install-ready', handleInstallReady);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery?.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  const install = useCallback(async (): Promise<InstallPromptResult> => {
    const promptEvent = deferredPrompt ?? window.__deferredInstallPrompt ?? null;
    if (!promptEvent) {
      return 'unavailable';
    }

    setIsPrompting(true);
    try {
      const outcome = await triggerInstallPrompt(promptEvent);
      if (outcome === 'accepted') {
        window.__deferredInstallPrompt = null;
        setDeferredPrompt(null);
        setIsInstalled(true);
      } else if (outcome === 'error') {
        window.__deferredInstallPrompt = null;
        setDeferredPrompt(null);
      }
      return outcome;
    } finally {
      setIsPrompting(false);
    }
  }, [deferredPrompt]);

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS: platform === 'ios',
    platform,
    isPrompting,
    install,
  };
}
