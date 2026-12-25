// Themes: TERMINAL is the default, STAGE is chosen in Settings and remembered. STAGE changes the
// wording and the layout, and shows the shared screen only while there is one: in the window, in a
// floating window (PiP), or hidden. The "shared screen" here is a canvas, so no desktop is captured.
//
// CC_SHOTS=<folder> also saves a picture of every state.
const fs = require('node:fs');
const path = require('node:path');
const { e2e } = require('./harness');

const TERMINAL_WORDS = /[A-Z]{2,}_[A-Z]|^\[ .+ \]$|^> |\/\/ /;

e2e('theme', async (t) => {
  const { a, b } = t;
  const root = (win) => t.js(win, `({ ...document.documentElement.dataset })`);
  const shown = (win, selector) => t.js(win, `document.querySelector(${JSON.stringify(selector)}).checkVisibility()`);
  const box = (win, selector) => t.js(win, `(({ width, height }) => ({ width, height }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
  const shot = async (win, name) => {
    if (!process.env.CC_SHOTS) return;
    win.show();
    win.moveTop();
    await t.sleep(900);
    win.webContents.invalidate();
    await t.sleep(300);
    fs.writeFileSync(path.join(process.env.CC_SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  };
  const share = (win, active) => t.js(win, `(() => {
    if (${active}) {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
      const g = canvas.getContext('2d');
      let n = 0;
      window.__draw = setInterval(() => { g.fillStyle = '#26303a'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#c8cedb'; g.font = '40px Consolas'; g.fillText('TEST PATTERN ' + n++, 80, 120); }, 50);
      window.__track = canvas.captureStream(20).getVideoTracks()[0];
    } else { clearInterval(window.__draw); window.__track.stop(); }
    window.__cc.screenShare.dispatchEvent(new CustomEvent('remote', { detail: { active: ${active}, audio: ${active}, videoTrack: ${active} ? window.__track : null } }));
  })()`);
  const inPip = (win) => t.js(win, `document.pictureInPictureElement?.id === 'remote-video'`);

  // --- default ---------------------------------------------------------------------------

  t.equal((await root(a)).theme, 'terminal', 'the app opens in the terminal theme');
  t.equal(await t.text(a, 'btn-generate'), 'GENERATE_PAYLOAD', 'terminal wording');
  t.match(await t.text(a, 'h-connection'), /^\[ SYS \] ~ CONNECTION_MATRIX$/, 'terminal panel title');
  t.ok(await t.hidden(a, 'shared-screen-row'), 'the shared-screen choice is not offered in the terminal theme');
  await shot(a, 'terminal-idle');

  // --- switching (B; A stays on the terminal theme) ---------------------------------------

  await t.change(b, '#theme-select', 'stage');
  t.equal((await root(b)).theme, 'stage', 'Settings switches to STAGE at once');
  t.equal(await t.text(b, 'btn-generate'), 'Create code', 'buttons get plain names');
  t.ok(!(await t.hidden(b, 'shared-screen-row')), 'the shared-screen choice appears');
  t.ok(await t.logHas(b, /THEME: STAGE/), 'the switch is logged');
  await shot(b, 'stage-idle-small');

  const leftovers = await t.js(b, `[...document.querySelectorAll('[data-label], [data-label-placeholder]')]
    .flatMap((el) => ['label' in el.dataset ? el.textContent : '', 'labelPlaceholder' in el.dataset ? el.placeholder : ''])
    .filter((text) => ${TERMINAL_WORDS}.test(text))`);
  t.equal(leftovers, [], 'no label is left in the terminal wording');

  await t.change(b, '#theme-select', 'terminal');
  t.equal(await t.text(b, 'btn-generate'), 'GENERATE_PAYLOAD', 'switching back restores the terminal wording');
  t.equal(await t.js(b, `document.getElementById('chat-input').placeholder`), '> LINK OFFLINE', 'and the placeholders');

  // --- remembered -------------------------------------------------------------------------

  await t.change(b, '#theme-select', 'stage');
  await new Promise((resolve) => {
    b.webContents.once('did-finish-load', resolve);
    b.webContents.reload();
  });
  await t.sleep(600);
  t.equal((await root(b)).theme, 'stage', 'the choice survives a restart');
  t.equal(await t.js(b, `document.getElementById('theme-select').value`), 'stage', 'Settings shows it');

  // --- a call: conversation layout ---------------------------------------------------------

  await t.change(b, '#chat-alias', 'TRINITY');
  await t.change(a, '#chat-alias', 'NEO');
  await t.connectOrFail();
  await t.expect(async () => (await t.js(b, `document.querySelector('#peer-remote .avatar').textContent`)) === 'N', 'the avatar shows the first letter of the name', 5000);
  t.equal(await t.text(b, 'btn-generate'), 'Hang up', 'labels set from code are plain too');
  await t.say(a, 'Link is up. The code matched on my side too.');
  await t.say(b, 'Same here.');
  await t.expect(async () => (await t.js(b, `document.querySelectorAll('#chat-log .chat-line').length`)) === 3, 'chat works', 5000);
  t.match(await t.js(a, `document.querySelector('#chat-log .chat-line:last-child').textContent`), /^\[ TRINITY \] > Same here\.$/, 'the terminal side still reads "[ NAME ] > text"');

  t.ok(await shown(b, '#local-payload'), 'codes stay visible until the link is verified');
  await shot(b, 'stage-unverified-small');
  await t.click(b, 'btn-verify-ok');
  t.ok(!(await shown(b, '#local-payload')), 'after verifying, the codes make room');
  t.ok(await shown(b, '#btn-generate'), '"Hang up" stays');
  t.ok(!(await shown(b, '#screen')), 'no share: no empty screen area');
  const talk = await box(b, '#chat-log');
  await shot(b, 'stage-talk-small');

  // --- the peer shares: in the window --------------------------------------------------------

  await share(b, true);
  t.equal((await root(b)).screen, 'here', 'a share takes the large area by itself');
  t.ok(await shown(b, '#remote-video'), 'the picture is visible');
  t.ok((await box(b, '#chat-log')).width < talk.width, 'the chat moves to the side');
  const atBottom = (id) => t.js(b, `(({ scrollHeight, scrollTop, clientHeight }) => scrollHeight - scrollTop - clientHeight < 24)(document.getElementById('${id}'))`);
  await t.expect(() => atBottom('kernel-log'), 'the smaller log still shows its newest line', 3000);
  await shot(b, 'stage-here-small');

  await t.click(b, 'btn-screen-hide');
  t.ok(!(await shown(b, '#screen')) && (await shown(b, '#remote-strip')), 'Hide leaves one line');
  t.equal(await t.text(b, 'remote-strip-text'), 'NEO is sharing their screen', 'the line says who is sharing');
  await shot(b, 'stage-hidden-small');
  await t.click(b, 'btn-screen-show');
  t.ok(await shown(b, '#remote-video'), 'Show here brings it back');
  await t.expect(() => t.js(b, `!document.getElementById('remote-video').paused`), 'and it is playing', 3000);

  await share(b, false);
  t.ok(!(await shown(b, '#screen')) && !(await shown(b, '#remote-strip')), 'the end of the share restores the conversation');
  t.equal(await box(b, '#chat-log'), talk, 'with the same chat size');

  // --- setting: separate window, without a click -------------------------------------------------

  await t.change(b, '#shared-screen', 'window');
  await share(b, true);
  await t.expect(() => inPip(b), 'a share opens the floating window by itself', 6000);
  t.ok(!(await shown(b, '#screen')) && (await shown(b, '#remote-strip')), 'the main window keeps the conversation layout');
  const frames = () => t.js(b, `document.getElementById('remote-video').getVideoPlaybackQuality().totalVideoFrames`);
  const before = await frames();
  await t.expect(async () => (await frames()) > before + 5, 'the floating picture keeps moving', 5000);
  await t.click(b, 'btn-screen-show');
  await t.expect(async () => !(await inPip(b)) && (await shown(b, '#remote-video')), '"Bring it back" returns it to the window', 4000);
  await share(b, false);

  // --- setting: only tell me -----------------------------------------------------------------------

  await t.change(b, '#shared-screen', 'hidden');
  await share(b, true);
  t.ok(!(await shown(b, '#screen')) && (await shown(b, '#remote-strip')), '"Only tell me" shows the line, not the picture');
  await share(b, false);

  // --- our own share, a file, narrow header -----------------------------------------------------------

  const ownShare = (win, name) => t.js(win, `window.__cc.screenShare.dispatchEvent(new CustomEvent('local', { detail: ${name ? `{ name: '${name}' }` : 'null'} }))`);
  await ownShare(b, 'Visual Studio Code');
  t.ok(await shown(b, '#local-strip'), 'our own share is one line');
  t.equal(await t.text(b, 'local-strip-text'), 'You are sharing Visual Studio Code', 'that names the source');
  t.ok(!(await shown(b, '#screen')), 'and does not open the screen area');
  await t.js(a, `void window.__cc.transfers.send([new File(['x'.repeat(5000)], 'setup.exe')])`);
  await t.expect(() => t.js(b, `document.querySelector('#chat-log .transfer')?.textContent.includes('This is a program or script')`), 'a file offer is in plain words', 5000);
  t.ok(await t.js(a, `document.querySelector('#chat-log .transfer').textContent.includes('WAITING FOR PEER TO ACCEPT...')`), 'the terminal side keeps its wording');
  t.equal(await t.js(b, `[...document.querySelectorAll('.btn, .panel-title, .link-status')].filter((el) => el.checkVisibility() && el.scrollWidth > el.clientWidth + 1).map((el) => el.id || el.textContent)`), [], 'no button or title is cut off in the smallest window');
  t.ok(await t.js(b, `document.getElementById('btn-copy-log').getBoundingClientRect().right <= document.querySelector('.panel-log').getBoundingClientRect().right`), 'Copy log stays inside its panel');
  await shot(b, 'stage-mine-small');
  await ownShare(b, null);

  // --- the terminal theme ignores all of it ----------------------------------------------------------

  await share(a, true);
  t.ok((await shown(a, '#remote-video')) && !(await shown(a, '#remote-strip')) && !(await shown(a, '#btn-screen-hide')), 'the terminal theme keeps its fixed screen area');
  await shot(a, 'terminal-call');
  await share(a, false);
  t.ok(await shown(a, '#screen-placeholder'), 'and its placeholder');

  if (process.env.CC_SHOTS) {
    b.setContentSize(1160, 700);
    await t.change(b, '#shared-screen', 'here');
    await shot(b, 'stage-talk');
    await share(b, true);
    await shot(b, 'stage-here');
    await t.click(b, 'btn-settings');
    await shot(b, 'stage-settings');
    await t.click(b, 'btn-settings-close');
    await t.click(b, 'btn-help');
    await shot(b, 'stage-help');
    await t.click(b, 'btn-help-close');
    await share(b, false);
    await t.js(b, `window.__cc.screenShare.listSources = async () => [{ id: '1', kind: 'screen', name: 'Sample screen' }, { id: '2', kind: 'window', name: 'Sample window' }]; true`);
    await t.click(b, 'btn-share');
    await shot(b, 'stage-picker');
  }
}, { visible: true, timeoutMs: 120000 });
