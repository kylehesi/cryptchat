// CALLS settings: JOIN_MUTED, and the question before the window closes during a call.
//
// CC_SHOTS=<folder> also saves pictures.
const fs = require('node:fs');
const path = require('node:path');
const { e2e } = require('./harness');

e2e('calls', async (t) => {
  const { a, b } = t;
  const voice = (what) => t.js(a, `window.__cc.voice.${what}`);
  const sends = () => t.js(a, 'window.__cc.microphone.track?.enabled ?? null');
  const asking = () => t.js(a, `document.getElementById('close-dialog').open`);
  const closes = () => t.waitFor(() => a.isDestroyed(), 1500);
  const shot = async (name) => {
    if (!process.env.CC_SHOTS) return;
    await t.sleep(300);
    fs.writeFileSync(path.join(process.env.CC_SHOTS, `${name}.png`), (await a.webContents.capturePage()).toPNG());
  };
  const micOpens = () => t.expect(async () => (await sends()) !== null, 'the call opens the mic', 10000);

  // --- JOIN_MUTED ------------------------------------------------------------------------------------

  t.equal([await voice('joinMuted'), await t.js(a, `document.getElementById('ask-close').checked`)], [false, true], 'by default calls start with the mic on, and closing asks');
  await t.change(a, '#join-muted', true, 'checked');
  t.ok(await voice('micOn'), 'turning it on mutes nothing before a call');

  // Every state of the mic from here on: it must never have been open, not even for a moment.
  await t.js(a, `window.__open = 0; window.__cc.microphone.addEventListener('track', ({ detail }) => { if (detail.track) setTimeout(() => { if (detail.track.enabled) window.__open += 1; }); })`);
  const soundsBefore = await t.js(a, `window.__cc.sounds.history.filter((s) => JSON.stringify(s).includes('off')).length`);
  await t.connectOrFail();
  await micOpens();
  t.equal([await sends(), await voice('micOn'), await t.js(a, 'window.__open')], [false, false, 0], 'the call starts muted');
  t.ok(await t.js(a, `document.getElementById('btn-mic').classList.contains('is-off')`), 'and the button says so');
  await t.expect(() => t.js(b, 'window.__cc.voice.remoteState?.micOn === false'), 'the peer sees us muted', 5000);
  t.ok(await t.logHas(a, /You joined with your mic off/), 'the log tells how to speak');
  t.equal(await t.js(a, `window.__cc.sounds.history.filter((s) => JSON.stringify(s).includes('off')).length`), soundsBefore, 'without a switch sound');
  t.ok(await t.js(b, 'window.__cc.voice.micOn'), 'the other side is not affected');
  await t.click(a, 'btn-mic');
  t.equal(await sends(), true, 'one press and we can speak');
  await t.terminate(a);
  t.ok(await voice('micOn'), 'the mic stays on after the call');

  await t.connectOrFail();
  await micOpens();
  t.equal(await sends(), false, 'the next call starts muted again');
  await t.click(a, 'btn-deafen');
  await t.click(a, 'btn-deafen');
  t.equal(await sends(), false, 'deafen and back does not open the mic');
  await t.terminate(a);
  t.ok(await voice('micOn'), 'never unmuted: after the call everything is as before it');

  await t.js(a, `window.__cc.voice.setTalkMode('push')`);
  t.ok(!(await t.hidden(a, 'join-muted-note')), 'with push-to-talk it is not used, and Settings says so');
  await t.connectOrFail();
  await micOpens();
  t.equal([await voice('micOn'), await sends()], [true, false], 'the call starts silent, but not muted');
  await t.js(a, 'window.__cc.voice.setTalking(true)');
  t.equal(await sends(), true, 'and the key works right away');
  await t.js(a, `window.__cc.voice.setTalking(false); window.__cc.voice.setTalkMode('open')`);

  // --- closing the window -------------------------------------------------------------------------------

  a.close();
  await t.expect(asking, 'closing during a call asks', 3000);
  t.ok(await t.hidden(a, 'close-files'), 'no file is mentioned when there is none');
  t.equal(await t.js(a, 'document.activeElement.id'), 'btn-close-stay', 'Enter would stay');
  await shot('close-question');
  a.close();
  t.ok(!(await closes()), 'a double click on X does not answer the question');
  await t.click(a, 'btn-close-stay');
  t.ok(!(await asking()) && (await t.connected()), 'STAY keeps the call');

  // A file on its way (B has not accepted it yet).
  await t.js(a, `window.__cc.transfers.send([new File(['hello'], 'hello.txt')])`);
  a.minimize();
  await t.expect(() => a.isMinimized(), 'minimized', 3000);
  a.close();
  await t.expect(async () => (await asking()) && !a.isMinimized(), 'closed from the taskbar: the window comes back to ask', 3000);
  t.ok(!(await t.hidden(a, 'close-files')), 'and mentions the unfinished file');
  await shot('close-question-file');

  await t.terminate(b);
  await t.expect(async () => !(await asking()), 'the call ended meanwhile: the question goes away', 3000);
  t.ok(!a.isDestroyed(), 'and the window stays');

  if (process.env.CC_SHOTS) {
    await t.click(a, 'btn-settings');
    await t.click(a, 'tab-calls');
    await shot('settings-calls');
    await t.change(a, '#theme-select', 'stage');
    await shot('stage-calls');
    await t.click(a, 'btn-settings-close');
  }

  // For real now. B must hear about it at once, not after a timeout.
  await t.connectOrFail();
  a.close();
  await t.expect(asking, 'asks again in the next call', 3000);
  await shot('stage-close-question');
  await t.click(a, 'btn-close-leave').catch(() => {}); // the window may be gone before it answers
  await t.expect(() => a.isDestroyed(), 'HANG_UP_AND_CLOSE closes', 3000);
  await t.expect(async () => (await t.phase(b)) === 'idle', 'and the peer knows right away', 3000);
}, { timeoutMs: 120000 });
