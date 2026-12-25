// Saved contacts: adding each other on a verified link, then calling with one-line codes.
// CC_SHOTS=<folder> saves screenshots.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');
const { e2e } = require('./harness');

// Both windows live in one process with one profile, but these are two people: window B gets a
// profile folder of its own for contacts. The handlers are synchronous, so switching is safe.
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) => handle(channel, !channel.startsWith('contacts:') ? fn : (event, ...args) => {
  const home = app.getPath('userData');
  if (BrowserWindow.fromWebContents(event.sender).id !== 1) app.setPath('userData', path.join(home, 'person-b'));
  try {
    return fn(event, ...args);
  } finally {
    app.setPath('userData', home);
  }
});

e2e('contacts', async (t) => {
  const { a, b } = t;
  const names = (win) => t.js(win, `[...document.querySelectorAll('.contact')].map((row) => row.querySelector('.contact-name').textContent)`);
  const inRow = (win, selector) => t.js(win, `document.querySelector('.contact ${selector}').click()`);
  const press = (win, label) => t.js(win, `[...document.querySelectorAll('.contact button')].find((button) => button.textContent === ${JSON.stringify(label)}).click()`);
  const paste = async (win, code) => { await t.setVal(win, 'remote-payload', code); await t.click(win, 'btn-connect'); };
  const codeOf = async (win) => {
    await t.expect(async () => (await t.val(win, 'local-payload')).startsWith('CC2.'), 'a contact code is ready', 10000);
    return t.val(win, 'local-payload');
  };
  const shot = async (win, name) => {
    if (!process.env.CC_SHOTS) return;
    win.webContents.invalidate();
    await t.sleep(400);
    fs.writeFileSync(path.join(process.env.CC_SHOTS, `contacts-${name}.png`), (await win.webContents.capturePage()).toPNG());
  };

  await t.change(a, '#chat-alias', 'NEO');
  await t.change(b, '#chat-alias', 'TRINITY');
  t.equal(await names(a), [], 'no contacts at first');
  t.ok(await t.hidden(a, 'contact-section'), 'nothing to add without a link');

  // --- the first link: verify, then add each other -----------------------------------------
  await t.connectOrFail();
  await t.expect(() => t.js(a, `window.__cc.contacts.pairing === 'possible' && window.__cc.contacts.peerName === 'TRINITY'`), 'both versions know contacts', 5000);
  t.ok(await t.hidden(a, 'contact-section'), 'not offered before the link is verified');
  await t.js(a, 'window.__cc.contacts.add()');
  t.equal(await t.js(a, 'window.__cc.contacts.pairing'), 'possible', 'and not possible from code either');

  await t.click(a, 'btn-verify-ok');
  await t.expect(async () => !(await t.hidden(a, 'contact-section')), 'ADD_CONTACT appears after MATCH', 2000);
  await shot(a, '1-add');
  await t.click(a, 'btn-contact-add');
  await t.expect(async () => !(await t.hidden(b, 'contact-section')), 'the peer is asked', 5000);
  t.ok(await t.js(b, `document.getElementById('btn-contact-add').disabled`), 'the peer has to verify before accepting');
  t.match(await t.text(b, 'contact-text'), /^NEO wants to be a contact.*MATCH first/, 'and is told so');
  await shot(b, '2-asked');

  await t.click(b, 'btn-verify-ok');
  await t.click(b, 'btn-contact-decline');
  await t.expect(() => t.logHas(a, /TRINITY declined/), 'DECLINE reaches the other side', 5000);
  t.equal([await names(a), await names(b)], [[], []], 'nobody was saved');

  await t.js(a, `window.__cc.theme.set('stage')`);
  await shot(a, '2-add-stage');
  await t.js(a, `window.__cc.theme.set('terminal')`);
  await t.click(b, 'btn-contact-add'); // the other way round this time
  await t.expect(() => t.js(a, `document.getElementById('btn-contact-add').textContent === 'ACCEPT'`), 'A can accept', 5000);
  await shot(a, '3-accept');
  await t.click(a, 'btn-contact-add');
  await t.expect(async () => (await names(a))[0] === 'TRINITY' && (await names(b))[0] === 'NEO', 'both sides saved each other', 5000);
  t.ok(await t.hidden(a, 'contact-section'), 'nothing left to add');
  t.ok(!JSON.stringify(await t.js(a, 'window.cc.contacts.list()')).includes('key'), 'the page never sees the key');
  const onDisk = fs.readFileSync(path.join(app.getPath('userData'), 'contacts.bin'));
  t.ok(!onDisk.includes('TRINITY'), 'the file is encrypted');
  await t.terminate();

  // --- calling a contact -------------------------------------------------------------------
  const clipped = (win) => t.js(win, `[...document.querySelectorAll('.panel-connection .btn')].filter((el) => {
    const box = el.getBoundingClientRect();
    return box.width && (el.scrollWidth > el.clientWidth || box.right > el.closest('.panel').getBoundingClientRect().right - 8);
  }).map((el) => el.id)`);
  t.equal(await clipped(a), [], 'every button fits (TERMINAL)');
  await t.js(a, `window.__cc.theme.set('stage')`);
  t.equal(await clipped(a), [], 'every button fits (STAGE)');
  await t.click(a, 'btn-contacts');
  await shot(a, '4-list-stage');
  await t.click(a, 'btn-contacts-close');
  await shot(a, '4-idle-stage');
  await t.js(a, `window.__cc.theme.set('terminal')`);
  await shot(a, '4-idle');
  await t.click(a, 'btn-contacts');
  await shot(a, '4-list');
  await inRow(a, '.contact-call');
  t.ok(!(await t.js(a, `document.getElementById('contacts-dialog').open`)), 'CALL closes the list');
  const offer = await codeOf(a);
  t.ok(offer.length < 260 && !/\s/.test(offer), `the code is one line (${offer.length} characters)`);
  await shot(a, '5-calling');

  await paste(a, offer);
  await t.expect(() => t.logHas(a, /That is your own OFFER/), 'our own code is recognized', 3000);
  await paste(b, `${offer.slice(0, 40)}\n ${offer.slice(40)}`); // wrapped by a chat app
  const answer = await codeOf(b);
  t.ok(answer.length < 260, `so is the answer (${answer.length} characters)`);
  await paste(a, answer);
  await t.expect(() => t.connected(), 'linked with one-line codes', 30000);
  for (const [win, name] of [[a, 'TRINITY'], [b, 'NEO']]) {
    await t.expect(async () => (await t.text(win, 'verify-tag')) === '[ VERIFIED ]', 'verified without reading anything aloud', 5000);
    t.ok(await t.logHas(win, new RegExp(`Link VERIFIED: ${name} is a saved contact`)), 'and the log says why');
  }
  t.equal(await t.text(b, 'verify-code'), await t.text(a, 'verify-code'), 'both sides still compute the same code');
  t.ok(await t.hidden(a, 'contact-section'), 'a contact is not offered again');
  await shot(a, '6-linked');

  // Voice, camera and chat work on slots that were negotiated inside the tunnel.
  const slots = `Object.fromEntries(Object.entries(window.__cc.connection.session.slots).map(([name, slot]) => [name, slot.currentDirection]))`;
  const all = { mic: 'sendrecv', screen: 'sendrecv', screenAudio: 'sendrecv', camera: 'sendrecv' };
  t.equal([await t.js(a, slots), await t.js(b, slots)], [all, all], 'all four media slots are there on both sides');
  t.ok(await t.js(b, `/opus.*[\\s\\S]*stereo=1/.test(window.__cc.connection.session.pc.remoteDescription.sdp.split('m=')[4])`), 'system audio is still hi-fi');
  const heard = (win) => t.js(win, `window.__cc.connection.session.slots.mic.receiver.getStats().then((s) => { let n = 0; s.forEach((r) => { if (r.type === 'inbound-rtp') n = r.packetsReceived; }); return n; })`);
  await t.expect(async () => (await heard(a)) > 20 && (await heard(b)) > 20, 'voice arrives both ways', 10000);
  await t.click(b, 'btn-camera');
  await t.expect(() => t.js(a, `document.querySelector('#peer-remote video').videoWidth > 0`), "the peer's camera arrives", 15000);
  await t.say(b, 'one line!');
  await t.expect(() => t.js(a, `document.getElementById('chat-log').textContent.includes('one line!')`), 'chat works', 5000);
  const size = await t.js(a, 'JSON.stringify(window.__cc.connection.session.pc.localDescription).length');
  t.ok(size < 32 * 1024, `renegotiation is far below the protocol's message limit (${size} characters)`);

  const ufrag = (win) => t.js(win, `/a=ice-ufrag:(\\S+)/.exec(window.__cc.connection.session.pc.localDescription.sdp)[1]`);
  const before = await ufrag(a);
  await t.js(b, 'window.__cc.connection.restartIce()');
  await t.expect(async () => (await ufrag(a)) !== before, 'an ICE restart still works', 10000);
  await t.sleep(1000);
  t.ok(await t.connected(), 'and keeps the link');
  await t.terminate(b);

  // --- wrong codes ------------------------------------------------------------------------
  await inRow(b, '.contact-call'); // B calls this time
  const newOffer = await codeOf(b);
  await paste(b, answer.replace(/.$/, (c) => (c === 'A' ? 'Q' : 'A')));
  await t.expect(() => t.logHas(b, /does not open with any contact/), 'a changed code is refused', 3000);
  await paste(a, offer);
  await t.expect(() => t.logHas(a, /That is your own OFFER/), 'an old code of ours is not mistaken for a call', 3000);
  await paste(a, newOffer);
  await codeOf(a);
  await t.click(b, 'btn-generate'); // B hangs up and calls again: A's answer is for the old call
  await inRow(b, '.contact-call');
  await codeOf(b);
  await paste(b, await t.val(a, 'local-payload'));
  await t.expect(() => t.logHas(b, /belongs to an older call/), 'an answer to an older call is named as such', 3000);
  await t.click(b, 'btn-generate');
  await t.click(a, 'btn-generate');

  // --- rename and delete ------------------------------------------------------------------
  await press(a, 'RENAME');
  await t.js(a, `(() => { const input = document.querySelector('.contact input'); input.value = 'my friend!'; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); })()`);
  await t.expect(async () => (await names(a))[0] === 'MYFRIEND', 'RENAME cleans and saves the name', 3000);
  await press(a, 'DELETE');
  t.equal(await names(a), ['MYFRIEND'], 'the first click only asks');
  await press(a, 'SURE?');
  await t.expect(async () => (await names(a)).length === 0, 'the second one deletes', 3000);
  await inRow(b, '.contact-call');
  await paste(a, await codeOf(b));
  await t.expect(() => t.logHas(a, /does not open with any contact/), 'a deleted contact cannot reach us any more', 3000);
  t.equal(await t.phase(a), 'idle', 'and nothing is sent back');
  await t.click(b, 'btn-generate');

  // --- the code format ----------------------------------------------------------------------
  const format = await t.js(a, `(async () => {
    const { pack, unpack } = await import('/js/net/contact-code.js');
    const { deriveContactKey } = await import('/js/security/contacts.js');
    const sdp = ['v=0', 'a=ice-ufrag:ab+/', 'a=ice-pwd:' + 'x'.repeat(24), 'a=fingerprint:sha-256 ' + Array(32).fill('0F').join(':'),
      'a=candidate:1 1 udp 1 192.168.1.20 50000 typ host', 'a=candidate:2 1 tcp 1 192.168.1.20 9 typ host tcptype active',
      'a=candidate:3 1 udp 1 2001:db8::1:0:5 50001 typ srflx raddr :: rport 0', 'a=candidate:4 1 udp 1 203.0.113.9 65535 typ relay raddr 0.0.0.0 rport 0',
      'a=candidate:5 1 udp 1 0a1b2c3d-0000-4000-8000-00000000000f.local 50002 typ host', ''].join('\\r\\n');
    const back = unpack(pack({ type: 'answer', sdp }, new Uint8Array([1, 2, 3, 4])));
    const [x, y] = [crypto.getRandomValues(new Uint8Array(32)), crypto.getRandomValues(new Uint8Array(32))];
    const [one, two, mitm] = [await deriveContactKey(x, y, ['f1', 'f2']), await deriveContactKey(y, x, ['f2', 'f1']), await deriveContactKey(x, y, ['f1', 'f3'])];
    return {
      type: back.type, tag: [...back.offerTag], ice: /ufrag:(\\S+)/.exec(back.sdp)[1] + /pwd:(\\S+)/.exec(back.sdp)[1],
      fingerprint: /sha-256 (\\S+)/.exec(back.sdp)[1] === Array(32).fill('0F').join(':'),
      addresses: [...back.sdp.matchAll(/udp \\d+ (\\S+ \\d+ typ \\w+)/g)].map((m) => m[1]),
      accepted: await new RTCPeerConnection().setRemoteDescription({ type: 'offer', sdp: unpack(pack({ type: 'offer', sdp })).sdp }).then(() => true, (e) => e.message),
      sameKey: one.key.toHex() === two.key.toHex(), sides: one.side !== two.side, bound: one.key.toHex() !== mitm.key.toHex(),
    };
  })()`);
  t.equal(format, {
    type: 'answer', tag: [1, 2, 3, 4], ice: `ab+/${'x'.repeat(24)}`, fingerprint: true,
    addresses: ['203.0.113.9 65535 typ relay', '2001:db8:0:0:0:1:0:5 50001 typ srflx', '192.168.1.20 50000 typ host', '0a1b2c3d-0000-4000-8000-00000000000f.local 50002 typ host'],
    accepted: true, sameKey: true, sides: true, bound: true,
  }, 'addresses, credentials and keys survive the trip');
}, { timeoutMs: 120000 });
