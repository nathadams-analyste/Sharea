export interface BeforeInstallPromptEventLike {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface BeforeInstallPromptEvent extends Event, BeforeInstallPromptEventLike {}

export interface StandaloneCheckWindow {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { standalone?: boolean } | Navigator;
}

export type PWADevicePlatform = 'android' | 'ios' | 'desktop';

export function isIOSUserAgent(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPad|iPhone|iPod/.test(userAgent)) {
    return true;
  }
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

export function detectPWADevicePlatform(
  userAgent: string,
  maxTouchPoints = 0
): PWADevicePlatform {
  if (isIOSUserAgent(userAgent, maxTouchPoints)) {
    return 'ios';
  }
  if (/Android/i.test(userAgent)) {
    return 'android';
  }
  return 'desktop';
}

export function isStandaloneMode(win?: StandaloneCheckWindow | null): boolean {
  if (!win) return false;
  const mediaMatches = Boolean(win.matchMedia?.('(display-mode: standalone)').matches);
  const safariStandalone = (win.navigator as { standalone?: boolean } | undefined)?.standalone === true;
  return mediaMatches || safariStandalone;
}

export type InstallPromptResult = 'accepted' | 'dismissed' | 'unavailable' | 'error';

export async function triggerInstallPrompt(
  promptEvent: BeforeInstallPromptEventLike | null | undefined
): Promise<InstallPromptResult> {
  if (!promptEvent) {
    return 'unavailable';
  }
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    return 'error';
  }
}
