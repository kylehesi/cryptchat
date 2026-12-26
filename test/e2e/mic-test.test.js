// MICROPHONE settings: the mic test (idle and in a call), input volume and voice gate, measured at the
// peer. Chromium's fake mic beeps about once a second.
//
// CC_SHOTS=<folder> also saves pictures of the settings.
const fs = require('node:fs');
const path = require('node:path');
const { e2e } = require('./harness');

e2e('mic test', async (t) => {
  const { a, b } = t;
  const slide = (id, value) => t.js(a, `(() => { const el = document.getElementById('${id}'); el.value = '${value}'; el.dispatchEvent(new Event('input')); })()`);
  const state = () => t.js(a, 'window.__cc.micTest.state');
  const captures = () => t.js(a, `window.__captures.map((track) => track.readyState)`);
  const live = async () => (await captures()).filter((s) => s === 'live').length;
  const seen = () => t.js(a, `(() => { const levels = window.__levels.splice(0); return { count: levels.length, loudest: Math.max(-200, ...levels.map((l) => l.db)), opened: levels.some((l) => l.open), closed: levels.some((l) => !l.open) }; })()`);
  const shot = async (name) => {
    if (!process.env.CC_SHOTS) return;
    await t.sleep(300);
    fs.writeFileSync(path.join(process.env.CC_SHOTS, `${name}.png`), (await a.webContents.capturePage()).toPNG());
  };
  /** Energy the peer receives over two seconds. */
  const heard = async () => {
    const read = () => t.js(b, `(async () => {
      let energy = 0;
      (await window.__cc.connection.session.slots.mic.receiver.getStats()).forEach((s) => { if (s.type === 'inbound-rtp') energy = s.totalAudioEnergy ?? 0; });
      return energy;
    })()`);
    await t.sleep(700); // what is still on its way
    const start = await read();
    await t.sleep(2000);
    return (await read()) - start;
  };

  await t.js(a, `(() => {
    window.__captures = [];
    window.__levels = [];
    window.__results = [];
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (options) => {
      const stream = await original(options);
      window.__captures.push(...stream.getTracks());
      return stream;
    };
    window.__cc.micTest.addEventListener('level', ({ detail }) => window.__levels.push(detail));
    window.__cc.micTest.addEventListener('result', ({ detail }) => window.__results.push(detail));
  })()`);

  // --- without a call ----------------------------------------------------------------------------

  await t.click(a, 'btn-settings');
  await t.click(a, 'tab-media');
  t.equal(await t.js(a, `document.getElementById('mic-src-settings').options.length`), await t.js(a, `document.getElementById('mic-src').options.length`), 'the mic can be chosen here too');
  t.equal(await captures(), [], 'opening the settings does not open the mic');

  await t.click(a, 'btn-mic-test');
  await t.expect(async () => (await t.js(a, 'window.__levels.length')) > 40, 'the test shows the level', 8000);
  const plain = await seen();
  t.ok(plain.loudest > -50 && plain.loudest <= 0, `at a sensible height (${plain.loudest.toFixed(1)} dB)`);
  t.equal([await live(), await t.text(a, 'btn-mic-test')], [1, 'STOP_AND_PLAY'], 'the mic is open during the test');
  t.equal(await t.js(a, 'window.__cc.microphone.track'), null, 'but not for a call');
  await shot('mic-test');
  await t.click(a, 'btn-mic-test');
  await t.expect(async () => (await state()) === 'playing', 'then it plays back', 3000);
  t.equal(await live(), 0, 'with the mic closed');
  t.equal(await t.js(a, 'window.__results.at(-1)'), { silent: false }, 'and there is something to hear');
  await t.expect(async () => (await state()) === 'idle', 'and ends by itself', 12000);
  t.equal(await t.text(a, 'btn-mic-test'), 'TEST_MIC', 'the button is ready again');

  // --- gate in the test ---------------------------------------------------------------------------

  t.ok(await t.hidden(a, 'gate-row'), 'the gate level is hidden while the gate is off');
  await t.change(a, '#voice-gate', true, 'checked');
  t.ok(!(await t.hidden(a, 'gate-row')), 'and appears with it');
  await slide('gate-level', Math.round(plain.loudest) - 12);
  await t.click(a, 'btn-mic-test');
  await seen();
  await t.sleep(2500);
  const gated = await seen();
  t.ok(gated.opened && gated.closed, 'a level below the beeps: open for them, closed in between');
  await shot('mic-gate');
  await t.click(a, 'btn-settings-close');
  await t.expect(async () => (await live()) === 0 && (await state()) === 'idle', 'closing Settings closes the mic', 2000);
  await t.change(a, '#voice-gate', false, 'checked');

  // Pressed twice quickly, and cancelled while the mic is still opening.
  await t.js(a, `window.__cc.micTest.start(); window.__cc.micTest.start(); window.__cc.micTest.cancel()`);
  await t.sleep(1000);
  t.equal([await live(), await state()], [0, 'idle'], 'no mic is left open by an interrupted start');

  // --- in a call -------------------------------------------------------------------------------------

  await t.connectOrFail();
  await t.expect(async () => (await t.js(a, 'window.__cc.microphone.track?.readyState')) === 'live', 'the call opens the mic', 10000);
  t.ok(await t.js(a, 'window.__cc.microphone.track === window.__captures.at(-1)'), 'at 100% without a gate the captured track goes out untouched');
  const opened = (await captures()).length;
  const normal = await heard();
  t.ok(normal > 0.001, `the peer hears us (${normal.toFixed(4)})`);

  await slide('mic-volume', 50);
  await t.expect(() => t.js(a, 'window.__cc.microphone.track !== window.__captures.at(-1)'), 'another volume puts the processor in between', 3000);
  const quiet = await heard();
  t.ok(quiet > 0.0001 && quiet < normal * 0.5, `50% is quieter at the peer (${quiet.toFixed(4)})`);
  await slide('mic-volume', 0);
  t.ok((await heard()) < 1e-4, '0% is silent');
  await slide('mic-volume', 100);
  const again = await heard();
  t.ok(again > normal * 0.4, `100% is back to normal (${again.toFixed(4)})`);
  t.equal((await captures()).length, opened, 'all without opening the mic again');

  // The beeps are louder than the highest gate level, so turn them down first (20% = 14 dB less).
  await slide('mic-volume', 20);
  const beeps = plain.loudest - 14;
  t.ok(beeps < -15, `beeps now at ${beeps.toFixed(1)} dB`);
  await t.change(a, '#voice-gate', true, 'checked');
  await slide('gate-level', -10);
  const blocked = await heard();
  t.ok(blocked < 1e-4, `a gate above the beeps blocks them (${blocked.toFixed(5)})`);
  await slide('gate-level', Math.round(beeps) - 12);
  const passed = await heard();
  t.ok(passed > 0.001, `one below them lets them through (${passed.toFixed(4)})`);
  await slide('mic-volume', 100);

  await t.click(a, 'btn-mic');
  t.ok((await heard()) < 1e-4, 'mute works with the processor');
  await t.click(a, 'btn-settings');
  await t.click(a, 'btn-mic-test');
  await seen();
  await t.sleep(2000);
  t.ok((await seen()).loudest > -50, 'the test works while muted');
  t.ok((await heard()) < 1e-4, 'and stays private');
  t.equal((await captures()).length, opened, 'on a copy of the running mic');
  await t.click(a, 'btn-settings-close');
  await t.click(a, 'btn-mic');
  t.ok((await heard()) > 0.001, 'unmuting brings the voice back');

  const other = await t.js(a, `[...document.getElementById('mic-src-settings').options].map((o) => o.value).find((v) => v !== window.__cc.microphone.deviceId)`);
  await t.change(a, '#mic-src-settings', other);
  await t.expect(async () => (await captures()).length === opened + 1 && (await live()) === 1, 'another mic replaces the old one', 8000);
  t.equal(await t.val(a, 'mic-src'), other, 'and shows on the main window');
  t.ok((await heard()) > 0.001, 'the peer hears the new one');

  await t.js(a, `window.__cc.voice.setTalkMode('push')`);
  t.equal(await t.js(a, 'window.__cc.microphone.levelSettings.gateDb'), null, 'push-to-talk does not use the gate');
  t.ok(!(await t.hidden(a, 'gate-note')), 'and Settings says so');
  await t.js(a, `window.__cc.voice.setTalkMode('open')`);

  await t.terminate(a);
  await t.expect(async () => (await live()) === 0, 'the mic closes with the call', 3000);

  // --- remembered --------------------------------------------------------------------------------------

  await slide('mic-volume', 130);
  await new Promise((resolve) => {
    a.webContents.once('did-finish-load', resolve);
    a.webContents.reload();
  });
  await t.sleep(600);
  t.equal([await t.val(a, 'mic-volume'), await t.text(a, 'mic-volume-value'), await t.js(a, `document.getElementById('voice-gate').checked`)], ['130', '130%', true], 'volume and gate survive a restart');
  if (process.env.CC_SHOTS) {
    await t.change(a, '#theme-select', 'stage');
    await t.click(a, 'btn-settings');
    await t.click(a, 'tab-media');
    await t.click(a, 'btn-mic-test');
    await t.sleep(1500);
    await shot('stage-mic');
    await t.click(a, 'btn-settings-close');
  }
}, { timeoutMs: 120000 });
