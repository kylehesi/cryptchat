// Hotkeys: choosing keys in Settings, push-to-talk, the panic key, and the settings tabs.
// The keyboard is a pretend one (setKeyReader): no real key is read or pressed until the last step,
// which only checks that Windows' key state can be read at all.
//
// CC_SHOTS=<folder> also saves pictures of the settings.
const fs = require('node:fs');
const path = require('node:path');
const { setKeyReader } = require('../../src/main/hotkeys');
const { e2e } = require('./harness');

const [CTRL, SHIFT, M, V, W, F8, F9, F10, MOUSE4, ESC] = [17, 16, 77, 86, 87, 119, 120, 121, 5, 27];
const pressed = new Set();
const asked = new Set();
setKeyReader((vk) => {
  asked.add(vk);
  return pressed.has(vk);
});

e2e('hotkeys', async (t) => {
  const { a, b } = t;
  const POLL = 60; // a few rounds of the 15 ms poll
  const hold = async (...keys) => { keys.forEach((vk) => pressed.add(vk)); await t.sleep(POLL); };
  const release = async (...keys) => { keys.forEach((vk) => pressed.delete(vk)); await t.sleep(POLL); };
  const tap = async (...keys) => { await hold(...keys); await release(...keys); };

  /** A key event in the page, as Chromium sends it. */
  const dom = (type, vk, key, init = {}) => t.js(a, `(() => {
    const event = new KeyboardEvent('${type}', { keyCode: ${vk}, key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(init)} });
    return !(document.activeElement ?? document.body).dispatchEvent(event);
  })()`);
  const keyButton = (id) => `[data-hotkey="${id}"] .hotkey-key`;
  const click = (selector) => t.js(a, `document.querySelector('${selector}').click()`);
  const label = (id) => t.js(a, `document.querySelector('${keyButton(id)}').textContent`);
  /** Sets a hotkey the way a user does: click its button, press the keys. */
  const choose = async (id, vk, key, init) => {
    await click(keyButton(id));
    await dom('keydown', vk, key, init);
    await dom('keyup', vk, key);
    await t.sleep(100);
  };
  const voice = (win, what) => t.js(win, `window.__cc.voice.${what}`);
  const micSends = () => t.js(a, 'window.__cc.microphone.track?.enabled ?? null');
  const status = () => t.text(a, 'hotkeys-status');
  const shot = async (name) => {
    if (!process.env.CC_SHOTS) return;
    await t.sleep(400);
    fs.writeFileSync(path.join(process.env.CC_SHOTS, `${name}.png`), (await a.webContents.capturePage()).toPNG());
  };

  // --- tabs ----------------------------------------------------------------------------------

  t.equal(asked.size, 0, 'with no hotkeys set, no key is looked at');
  await t.click(a, 'btn-settings');
  const openPanels = () => t.js(a, `[...document.querySelectorAll('.settings-panel')].filter((panel) => panel.checkVisibility()).map((panel) => panel.id)`);
  t.equal(await openPanels(), ['settings-appearance'], 'Settings opens on the first tab');
  const size = () => t.js(a, `(({ width, height }) => [width, height])(document.getElementById('settings-dialog').getBoundingClientRect())`);
  const before = await size();
  for (const id of ['appearance', 'calls', 'media', 'notifications', 'privacy', 'network', 'hotkeys']) {
    await t.click(a, `tab-${id}`);
    t.equal(await openPanels(), [`settings-${id}`], `tab ${id} shows its own settings only`);
    t.equal(await size(), before, 'and the window keeps its size');
    t.ok(await t.js(a, `(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth)(document.getElementById('settings-body'))`), 'nothing sticks out sideways');
    await shot(`settings-${id}`);
  }

  // --- choosing keys ---------------------------------------------------------------------------

  t.equal(await label('mic'), 'NOT SET', 'nothing is set at first');
  await click(keyButton('mic'));
  t.match(await label('mic'), /PRESS A KEY/, 'the button waits for a key');
  await dom('keydown', CTRL, 'Control', { ctrlKey: true });
  t.equal(await label('mic'), 'CTRL + ...', 'modifiers show while they are held');
  await dom('keydown', SHIFT, 'Shift', { ctrlKey: true, shiftKey: true });
  t.ok(await dom('keydown', M, 'M', { ctrlKey: true, shiftKey: true }), 'the page itself does not react to the key');
  await t.sleep(100);
  t.equal(await label('mic'), 'CTRL + SHIFT + M', 'a combination');
  t.ok(await t.logHas(a, /HOTKEY TOGGLE_MIC: CTRL \+ SHIFT \+ M/), 'is logged');

  await choose('deafen', M, 'M', { ctrlKey: true, shiftKey: true });
  t.match(await status(), /Already used for TOGGLE_MIC/, 'the same keys cannot be used twice');
  t.equal(await label('deafen'), 'NOT SET', 'and are not set');
  await choose('deafen', F8, 'F8');
  t.equal(await label('deafen'), 'F8', 'another key is fine');

  await click(keyButton('camera'));
  await t.js(a, `document.body.dispatchEvent(new MouseEvent('mousedown', { button: 3, bubbles: true, cancelable: true }))`);
  await t.sleep(100);
  t.equal(await label('camera'), 'MOUSE 4', 'mouse side buttons work too');

  await click(keyButton('panic'));
  await dom('keydown', ESC, 'Escape');
  t.equal(await label('panic'), 'NOT SET', 'Esc leaves it as it was');
  t.ok(await t.js(a, `document.getElementById('settings-dialog').open`), 'and does not close Settings');
  await click(keyButton('panic'));
  await dom('keydown', 91, 'Meta', { metaKey: true });
  t.match(await status(), /Windows key/, 'the Windows key is refused, with the reason');
  await choose('panic', F10, 'F10');

  await tap(M);
  t.ok(await voice(a, 'micOn'), 'M alone does nothing');
  await tap(CTRL, SHIFT, M);
  t.ok(!(await voice(a, 'micOn')), 'Ctrl + Shift + M mutes');
  await tap(CTRL, SHIFT, M);
  t.ok(await voice(a, 'micOn'), 'and unmutes');
  t.ok(await voice(b, 'micOn'), 'the other window is not affected');
  t.equal([...asked].sort((x, y) => x - y), [MOUSE4, SHIFT, CTRL, M, F8, F10], 'only the chosen keys are looked at');

  // --- push-to-talk -----------------------------------------------------------------------------

  t.ok(await t.hidden(a, 'release-delay-row'), 'the release delay belongs to push-to-talk');
  await t.change(a, '#talk-mode', 'push');
  t.match(await label('talk'), /PRESS A KEY/, 'push-to-talk asks for its key first');
  await dom('keydown', ESC, 'Escape');
  await t.sleep(50);
  t.equal(await voice(a, 'talkMode'), 'open', 'no key, no push-to-talk');
  t.equal(await t.val(a, 'talk-mode'), 'open', 'and the list says so');
  await t.change(a, '#talk-mode', 'push');
  await dom('keydown', V, 'v');
  await dom('keyup', V, 'v');
  await t.sleep(100);
  t.equal([await voice(a, 'talkMode'), await label('talk')], ['push', 'V'], 'with a key it is on');
  t.ok(!(await t.hidden(a, 'release-delay-row')), 'the release delay appears');
  await shot('settings-hotkeys-set');
  await t.click(a, 'btn-settings-close');

  // As if CryptChat were in front (off-screen windows never are): letters then belong to text fields.
  await t.js(a, `document.hasFocus = () => true; document.getElementById('remote-payload').focus()`);
  await t.connectOrFail();
  const focused = (win) => t.js(win, 'document.activeElement.id');
  await t.expect(async () => (await focused(b)) === 'chat-input', 'without hotkeys the chat is ready to type in', 5000);
  t.equal(await focused(a), '', 'with a letter for push-to-talk no text field has the focus');
  await t.expect(async () => (await micSends()) !== null, 'the call opens the mic', 10000);
  t.equal(await micSends(), false, 'but it sends nothing until the key is held');
  t.ok(await t.js(a, `document.querySelector('#peer-local [data-role="mic"]').classList.contains('is-standby')`), 'the mic on our card is dim');
  await t.expect(async () => (await voice(b, 'remoteState'))?.micOn === true, 'the peer does not see us as muted', 5000);
  const heard = async () => t.js(b, `(async () => {
    const stats = [...(await window.__cc.connection.session.slots.mic.receiver.getStats()).values()].find((s) => s.type === 'inbound-rtp');
    return stats?.totalAudioEnergy ?? 0;
  })()`);
  const silent = await heard();
  await t.sleep(1200);
  t.ok((await heard()) - silent < 1e-4, 'the peer hears nothing');

  await hold(W, SHIFT);
  await hold(V);
  t.equal(await micSends(), true, 'holding the key opens it, other keys do not matter');
  const start = await heard();
  await t.expect(async () => (await heard()) - start > 1e-3, 'and the peer hears us', 8000);
  pressed.delete(V);
  await t.sleep(80);
  t.equal(await micSends(), true, 'after letting go it stays open for a moment');
  await t.expect(async () => (await micSends()) === false, 'then closes', 1000, 20);
  await release(W, SHIFT);

  await t.js(a, `document.getElementById('local-payload').focus()`);
  await hold(V);
  t.equal(await micSends(), true, 'the code field cannot be typed in, so the key works there');
  await release(V);
  await t.expect(async () => (await micSends()) === false, 'and closes again', 1000, 20);
  await t.js(a, `document.getElementById('chat-input').focus()`);
  await hold(V);
  t.equal(await micSends(), false, 'typing a v in the chat does not open the mic');
  await release(V);
  await tap(F8);
  t.ok(await voice(a, 'deafened'), 'F8 works while typing');
  await tap(F8);
  await t.js(a, `delete document.hasFocus; document.activeElement.blur()`);

  // --- panic -------------------------------------------------------------------------------------

  await tap(MOUSE4);
  await t.expect(() => t.js(a, 'Boolean(window.__cc.camera.local)'), 'the camera key turns the camera on', 10000);
  const sounds = () => t.js(a, 'window.__cc.sounds.history.length');
  await tap(F10);
  await t.expect(() => !a.isVisible(), 'the panic key hides the window', 2000);
  const quietSince = await sounds();
  t.ok(await voice(a, 'deafened'), 'sound and mic are off');
  await t.expect(async () => !(await t.js(a, 'Boolean(window.__cc.camera.local)')), 'the camera is off', 3000);
  await t.say(b, 'Are you there?');
  await t.expect(() => t.js(a, `document.getElementById('chat-log').textContent.includes('Are you there?')`), 'messages still arrive: the call goes on', 5000);
  await t.sleep(300);
  t.equal(await sounds(), quietSince, 'without a sound');
  t.ok(await t.connected(), 'and the link is up');
  await tap(F10);
  await t.expect(() => a.isVisible(), 'the same key brings the window back', 2000);
  t.ok(await voice(a, 'deafened'), 'still deafened, so nothing blares');
  await t.say(b, 'Hello?');
  await t.expect(async () => (await sounds()) > quietSince, 'sounds are back', 3000);
  await t.click(a, 'btn-deafen');

  // --- removing keys, other ways to work ------------------------------------------------------------

  await click('[data-hotkey="talk"] .hotkey-clear');
  await t.sleep(100);
  t.equal(await voice(a, 'talkMode'), 'open', 'removing the push-to-talk key ends push-to-talk');
  t.equal(await micSends(), false, 'but the mic does not open by itself');
  t.match(await status(), /your mic is muted/, 'and Settings says so');
  await tap(V);
  t.equal(await micSends(), false, 'the old key does nothing');
  await tap(CTRL, SHIFT, M);
  t.equal(await micSends(), true, 'unmuting opens it');

  setKeyReader(null); // as if koffi were missing or blocked
  await choose('talk', F9, 'F9');
  t.ok(!(await t.hidden(a, 'hotkeys-local')), 'Settings says when hotkeys work in our window only');
  await tap(F8);
  t.ok(!(await voice(a, 'deafened')), 'keys outside do nothing then');
  t.ok(await dom('keydown', F8, 'F8'), 'in our window they do');
  await dom('keyup', F8, 'F8');
  t.ok(await voice(a, 'deafened'), 'F8 deafens');

  await new Promise((resolve) => {
    a.webContents.once('did-finish-load', resolve);
    a.webContents.reload();
  });
  await t.sleep(600);
  t.equal([await label('talk'), await label('mic'), await label('camera')], ['F9', 'CTRL + SHIFT + M', 'MOUSE 4'], 'the hotkeys survive a restart');

  t.equal(await t.js(a, `(() => {
    window.__cc.theme.set('stage');
    const left = [...document.querySelectorAll('#settings-dialog [data-label], #settings-dialog option')].map((el) => el.textContent.trim()).filter((text) => /[A-Z]{2,}_[A-Z]|^\\[ .+ \\]$/.test(text));
    window.__cc.theme.set('terminal');
    return left;
  })()`), [], 'STAGE has plain wording for every setting');
  await choose('talk', V, 'v');
  t.match(await status(), /Choose PUSH_TO_TALK/, 'a push-to-talk key alone does not switch the mode, and Settings says so');

  setKeyReader(undefined); // the real thing, only to see that it loads
  await click('[data-hotkey="camera"] .hotkey-clear');
  await t.expect(() => t.js(a, 'window.__cc.hotkeys.global === true'), 'the key state can be read from Windows', 3000);

  if (process.env.CC_SHOTS) {
    await t.change(a, '#theme-select', 'stage');
    await t.click(a, 'btn-settings');
    await t.click(a, 'tab-hotkeys');
    await shot('stage-hotkeys');
    await t.click(a, 'tab-media');
    await shot('stage-media');
  }
}, { timeoutMs: 120000 });
