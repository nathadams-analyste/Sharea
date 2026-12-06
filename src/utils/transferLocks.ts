export interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

export interface TransferLockEnvironment {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
  locks?: {
    request: (
      name: string,
      optionsOrCallback: { mode?: 'exclusive' | 'shared' } | (() => Promise<void>),
      callback?: () => Promise<void>
    ) => Promise<void>;
  };
  documentRef?: {
    visibilityState: string;
    addEventListener: (event: string, listener: () => void) => void;
    removeEventListener: (event: string, listener: () => void) => void;
  };
}

export interface ActiveTransferLockHandle {
  release: () => Promise<void>;
  isReleased: () => boolean;
}

export const ACTIVE_TRANSFER_WEB_LOCK_NAME = 'sharea-active-transfer';

function getDefaultEnv(): TransferLockEnvironment {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const doc = typeof document !== 'undefined' ? document : undefined;
  return {
    wakeLock: nav && 'wakeLock' in nav ? (nav.wakeLock as TransferLockEnvironment['wakeLock']) : undefined,
    locks: nav && 'locks' in nav ? (nav.locks as TransferLockEnvironment['locks']) : undefined,
    documentRef: doc,
  };
}

/**
 * Acquires Screen Wake Lock (with automatic re-acquisition on visibilitychange)
 * and holds a Web Lock ('sharea-active-transfer') to minimize background throttling.
 */
export function acquireActiveTransferLocks(
  env: TransferLockEnvironment = getDefaultEnv()
): ActiveTransferLockHandle {
  let released = false;
  let sentinel: WakeLockSentinelLike | null = null;
  let releaseWebLock: (() => void) | null = null;

  const requestWakeLock = async () => {
    if (released || !env.wakeLock?.request) return;
    if (env.documentRef && env.documentRef.visibilityState !== 'visible') return;
    try {
      const nextSentinel = await env.wakeLock.request('screen');
      if (released) {
        await nextSentinel.release().catch(() => undefined);
        return;
      }
      sentinel = nextSentinel;
    } catch {
      // Ignore permission/battery-saver restrictions cleanly
    }
  };

  const handleVisibilityChange = () => {
    if (!released && env.documentRef?.visibilityState === 'visible') {
      void requestWakeLock();
    }
  };

  if (env.documentRef?.addEventListener) {
    env.documentRef.addEventListener('visibilitychange', handleVisibilityChange);
  }

  void requestWakeLock();

  if (env.locks?.request) {
    const holdLock = () =>
      new Promise<void>((resolve) => {
        if (released) {
          resolve();
          return;
        }
        releaseWebLock = resolve;
      });

    try {
      void env.locks
        .request(ACTIVE_TRANSFER_WEB_LOCK_NAME, { mode: 'shared' }, holdLock)
        .catch(() => {
          // Fallback if options overload is unsupported
          if (!released && env.locks?.request) {
            return env.locks.request(ACTIVE_TRANSFER_WEB_LOCK_NAME, holdLock).catch(() => undefined);
          }
          return undefined;
        });
    } catch {
      // Ignore Web Locks errors in restricted contexts
    }
  }

  return {
    isReleased: () => released,
    release: async () => {
      if (released) return;
      released = true;

      if (env.documentRef?.removeEventListener) {
        env.documentRef.removeEventListener('visibilitychange', handleVisibilityChange);
      }

      if (releaseWebLock) {
        releaseWebLock();
        releaseWebLock = null;
      }

      if (sentinel) {
        const current = sentinel;
        sentinel = null;
        await current.release().catch(() => undefined);
      }
    },
  };
}
