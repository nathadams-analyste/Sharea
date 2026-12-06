import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTransferLottieData, getTerminalIconKind } from './lottieTransferBuilder';

test('getTerminalIconKind assigns laptop to PC/Mac/Linux and phone to iPhone/Android', () => {
  assert.equal(getTerminalIconKind('windows'), 'laptop');
  assert.equal(getTerminalIconKind('mac'), 'laptop');
  assert.equal(getTerminalIconKind('linux'), 'laptop');
  assert.equal(getTerminalIconKind('iphone'), 'phone');
  assert.equal(getTerminalIconKind('android'), 'phone');
});

test('buildTransferLottieData puts laptop icon under PC/Mac and smartphone icon under iPhone/Android', () => {
  const pcToAndroid = buildTransferLottieData('windows', 'android');
  const senderLayer = pcToAndroid.layers.find((l) => l.nm === 'SenderTerminal');
  const receiverLayer = pcToAndroid.layers.find((l) => l.nm === 'ReceiverTerminal');
  assert.ok(senderLayer && receiverLayer);
  assert.equal(senderLayer.shapes[0].nm, 'LaptopLid');
  assert.equal(receiverLayer.shapes[0].nm, 'PhoneFrame');

  const iphoneToPc = buildTransferLottieData('iphone', 'windows');
  const s2 = iphoneToPc.layers.find((l) => l.nm === 'SenderTerminal');
  const r2 = iphoneToPc.layers.find((l) => l.nm === 'ReceiverTerminal');
  assert.ok(s2 && r2);
  assert.equal(s2.shapes[0].nm, 'PhoneFrame');
  assert.equal(r2.shapes[0].nm, 'LaptopLid');
});
