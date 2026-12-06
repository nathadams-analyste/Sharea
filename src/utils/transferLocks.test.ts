import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_TRANSFER_WEB_LOCK_NAME,
  acquireActiveTransferLocks,
} from './transferLocks';

test('acquireActiveTransferLocks requests wakeLock, re-acquires on visibilitychange, and holds/releases Web Lock', async () => {
  let wakeRequests = 0;
  let wakeReleases = 0;
  let webLockName = '';
  let webLockReleased = false;
  const listeners = new Map<string, Set<() => void>>();

  const mockDoc = {
    visibilityState: 'visible',
    addEventListener(event: string, fn: () => void) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    removeEventListener(event: string, fn: () => void) {
      listeners.get(event)?.delete(fn);
    },
  };

  let lockPromise: Promise<void> | null = null;
  const handle = acquireActiveTransferLocks({
    documentRef: mockDoc,
    wakeLock: {
      async request(type) {
        assert.equal(type, 'screen');
        wakeRequests += 1;
        return {
          async release() {
            wakeReleases += 1;
          },
        };
      },
    },
    locks: {
      async request(name, _opts, cb) {
        webLockName = name;
        const callback = typeof _opts === 'function' ? _opts : cb!;
        lockPromise = callback().then(() => {
          webLockReleased = true;
        });
        await lockPromise;
      },
    },
  });

  await new Promise((r) => setTimeout(r, 10));
  assert.equal(wakeRequests, 1);
  assert.equal(webLockName, ACTIVE_TRANSFER_WEB_LOCK_NAME);
  assert.equal(webLockReleased, false);

  // Simulate returning to foreground -> re-acquires Wake Lock
  for (const fn of listeners.get('visibilitychange') ?? []) {
    fn();
  }
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(wakeRequests, 2);

  await handle.release();
  await lockPromise;
  assert.equal(handle.isReleased(), true);
  assert.equal(wakeReleases, 1);
  assert.equal(webLockReleased, true);
  assert.equal(listeners.get('visibilitychange')?.size ?? 0, 0);
});
