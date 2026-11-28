import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BeforeInstallPromptEventLike,
  detectPWADevicePlatform,
  isIOSUserAgent,
  isStandaloneMode,
  triggerInstallPrompt,
} from './pwaHelpers.ts';

test('isIOSUserAgent detects iPhone, iPad, iPod, and iPadOS touch user agents', () => {
  assert.equal(
    isIOSUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'),
    true
  );
  assert.equal(
    isIOSUserAgent('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15'),
    true
  );
  assert.equal(
    isIOSUserAgent('Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)'),
    true
  );
  assert.equal(
    isIOSUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 5),
    true
  );
  assert.equal(
    isIOSUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 0),
    false
  );
});

test('detectPWADevicePlatform classifies android, ios, and desktop accurately', () => {
  assert.equal(
    detectPWADevicePlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/124.0'),
    'android'
  );
  assert.equal(
    detectPWADevicePlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)'),
    'ios'
  );
  assert.equal(
    detectPWADevicePlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0'),
    'desktop'
  );
  assert.equal(
    detectPWADevicePlatform('Mozilla/5.0 (X11; Linux x86_64) Chrome/124.0'),
    'desktop'
  );
});

test('isStandaloneMode detects display-mode standalone and navigator.standalone', () => {
  assert.equal(isStandaloneMode(null), false);
  assert.equal(isStandaloneMode({}), false);
  assert.equal(
    isStandaloneMode({
      matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
    }),
    true
  );
  assert.equal(
    isStandaloneMode({
      matchMedia: () => ({ matches: false }),
      navigator: { standalone: true },
    }),
    true
  );
  assert.equal(
    isStandaloneMode({
      matchMedia: () => ({ matches: false }),
      navigator: { standalone: false },
    }),
    false
  );
});

test('triggerInstallPrompt handles accepted, dismissed, unavailable, and thrown errors', async () => {
  assert.equal(await triggerInstallPrompt(null), 'unavailable');

  const acceptedEvent: BeforeInstallPromptEventLike = {
    prompt: async () => {},
    userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
  };
  assert.equal(await triggerInstallPrompt(acceptedEvent), 'accepted');

  const dismissedEvent: BeforeInstallPromptEventLike = {
    prompt: async () => {},
    userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
  };
  assert.equal(await triggerInstallPrompt(dismissedEvent), 'dismissed');

  const throwingEvent: BeforeInstallPromptEventLike = {
    prompt: async () => {
      throw new Error('InvalidStateError');
    },
    userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
  };
  assert.equal(await triggerInstallPrompt(throwingEvent), 'error');
});
