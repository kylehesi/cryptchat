import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HotkeyMatcher } from '../../src/renderer/js/input/hotkey-matcher.js';
import { describeKeys, isTypingCombo, keyName, sortKeys } from '../../src/renderer/js/input/keys.js';

const [CTRL, ALT, SHIFT] = [17, 18, 16];
const [M, V, W, F9, SPACE, MOUSE4] = [77, 86, 87, 120, 32, 5];

const run = (matcher, ...steps) => steps.flatMap(([vk, down]) => matcher.key(vk, down)).map(({ id, down }) => `${id}${down ? '+' : '-'}`);

test('a single key: press and release', () => {
  const matcher = new HotkeyMatcher();
  matcher.set([{ id: 'talk', keys: [V] }]);
  assert.deepEqual(run(matcher, [V, true], [V, false]), ['talk+', 'talk-']);
});

test('push-to-talk survives other keys, as in a game', () => {
  const matcher = new HotkeyMatcher();
  matcher.set([{ id: 'talk', keys: [V] }]);
  assert.deepEqual(run(matcher, [W, true], [SHIFT, true], [V, true], [W, false], [CTRL, true], [W, true]), ['talk+']);
  assert.deepEqual(run(matcher, [V, false]), ['talk-']);
});

test('a combination needs all its keys, and ends with the first one released', () => {
  const matcher = new HotkeyMatcher();
  matcher.set([{ id: 'mic', keys: [CTRL, SHIFT, M] }]);
  assert.deepEqual(run(matcher, [CTRL, true], [M, true], [M, false]), []);
  assert.deepEqual(run(matcher, [SHIFT, true], [M, true], [SHIFT, false], [M, false]), ['mic+', 'mic-']);
});

test('the longer hotkey wins, also when its modifier is released first', () => {
  const matcher = new HotkeyMatcher();
  matcher.set([{ id: 'mic', keys: [M] }, { id: 'deafen', keys: [CTRL, M] }]);
  assert.deepEqual(run(matcher, [CTRL, true], [M, true], [CTRL, false], [M, false]), ['deafen+', 'deafen-']);
  assert.deepEqual(run(matcher, [M, true], [M, false]), ['mic+', 'mic-'], 'alone it works again');
});

test('changing the hotkeys lets go of the held one', () => {
  const matcher = new HotkeyMatcher();
  matcher.set([{ id: 'talk', keys: [V] }]);
  matcher.key(V, true);
  assert.deepEqual(matcher.set([]), [{ id: 'talk', down: false }]);
  assert.deepEqual(matcher.releaseAll(), []);
});

test('names', () => {
  assert.equal(describeKeys(sortKeys([M, SHIFT, CTRL]), keyName(M, 'm')), 'Ctrl + Shift + M');
  assert.equal(describeKeys([CTRL], ''), 'Ctrl');
  assert.equal(keyName(F9), 'F9');
  assert.equal(keyName(MOUSE4), 'Mouse 4');
  assert.equal(keyName(101, '5'), 'Num 5');
  assert.equal(keyName(49, '!'), '1', 'Shift does not change the name');
  assert.equal(keyName(73, 'ı'), 'I', 'Turkish layout: the dotless i key');
  assert.equal(keyName(222, 'i'), 'İ', 'and the dotted one');
  assert.equal(keyName(219, 'ğ'), 'Ğ');
});

test('hotkeys that would write or edit text wait while you type', () => {
  for (const keys of [[V], [SHIFT, V], [SPACE], [8], [CTRL, ALT, M]]) assert.ok(isTypingCombo(keys), String(keys));
  for (const keys of [[F9], [MOUSE4], [CTRL, M], [CTRL, SHIFT, M], [ALT, M], [CTRL], [19]]) assert.ok(!isTypingCombo(keys), String(keys));
});
