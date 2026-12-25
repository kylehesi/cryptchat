// Camera: never open unless the user turned it on, picture on the peer's card, quality and device
// changes without a gap, codec order, and links with a version that has no camera.
// The cameras are Chromium's fake ones (a moving test picture), never a real one.
//
// CC_SHOTS=<folder> also saves a picture of every state.
const fs = require('node:fs');
const path = require('node:path');
const { e2e } = require('./harness');

e2e('camera', async (t) => {
  const { a, b } = t;
  const cam = (win, code) => t.js(win, `window.__cc.camera.${code}`);
  const shows = (win, card) => t.js(win, `(() => { const v = document.querySelector('#${card} .peer-video'); return !v.hidden && v.videoWidth > 0 && !v.paused; })()`);
  const height = (win, card) => t.js(win, `document.querySelector('#${card} .peer-video').videoHeight`);
  const shot = async (win, name) => {
    if (!process.env.CC_SHOTS) return;
    win.show();
    win.moveTop();
    await t.sleep(900);
    win.webContents.invalidate();
    await t.sleep(300);
    fs.writeFileSync(path.join(process.env.CC_SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  };

  // Every camera this page opens, and a switch to make opening slow or fail.
  for (const win of [a, b]) {
    await t.js(win, `(() => {
      window.__opened = [];
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        if (constraints.video && window.__camError) throw new DOMException('test', window.__camError);
        const stream = await real(constraints);
        if (constraints.video) {
          window.__opened.push(stream.getVideoTracks()[0]);
          if (window.__camDelay) await new Promise((resolve) => setTimeout(resolve, window.__camDelay));
        }
        return stream;
      };
    })()`);
  }
  const live = (win) => t.js(win, `window.__opened.filter((track) => track.readyState === 'live').length`);

  // --- off until asked -------------------------------------------------------------------

  t.ok(await t.js(a, `document.getElementById('btn-camera').disabled`), 'TOGGLE_CAM is disabled without a link');
  t.equal(await t.js(a, `document.querySelectorAll('#camera-src option').length`), 2, 'cameras are listed without opening one');
  await t.connectOrFail();
  await t.expect(() => t.js(a, `!document.getElementById('btn-camera').disabled`), 'TOGGLE_CAM is enabled by the link', 3000);
  await t.sleep(500);
  t.equal([await t.js(a, 'window.__opened.length'), await t.js(b, 'window.__opened.length')], [0, 0], 'connecting opens no camera');

  // --- on --------------------------------------------------------------------------------

  const sending = (win) => t.js(win, `Object.fromEntries(Object.entries(window.__cc.connection.session.slots).map(([name, { sender }]) => [name, sender.getParameters().encodings[0].active]))`);
  t.equal(await sending(a), { mic: true, screen: false, screenAudio: false, camera: false }, 'idle slots are off, so they reserve no bandwidth');

  const sdp = (win) => t.js(win, 'window.__cc.connection.session.pc.localDescription.sdp');
  const sdpBefore = await sdp(a);
  await t.click(a, 'btn-camera');
  await t.expect(() => shows(b, 'peer-remote'), 'B sees the camera of A', 10000);
  t.ok(await shows(a, 'peer-local'), 'A sees itself');
  t.equal(await sending(a), { mic: true, screen: false, screenAudio: false, camera: true }, 'only the camera is switched on');
  t.match(await t.js(a, `getComputedStyle(document.querySelector('#peer-local .peer-video')).transform`), /^matrix\(-1,/, 'the own picture is mirrored');
  t.equal(await t.js(b, `getComputedStyle(document.querySelector('#peer-remote .peer-video')).transform`), 'none', "the peer's is not");
  t.ok(!(await t.js(b, `document.getElementById('btn-fullscreen').disabled`)), '[FULL] works for the camera');
  t.equal(await t.js(b, 'window.__opened.length'), 0, "the peer's own camera stays closed");
  await t.expect(async () => /TX VP9/.test(await t.js(a, `document.querySelector('#peer-local .peer-video-stats').textContent`)), 'VP9 is the first choice', 8000);
  await t.expect(async () => (await height(b, 'peer-remote')) === 1080, 'full resolution arrives', 20000);

  await t.click(b, 'btn-camera');
  await t.expect(() => shows(a, 'peer-remote'), 'both cameras at once', 10000);
  t.equal(await sdp(a), sdpBefore, 'no renegotiation was needed');

  const streamIds = await t.js(b, `(() => {
    const sections = window.__cc.connection.session.pc.remoteDescription.sdp.split('\\r\\nm=').slice(1);
    return [0, 3].map((i) => /a=msid:(\\S+)/.exec(sections[i])?.[1]);
  })()`);
  t.ok(streamIds[0] && streamIds[0] !== '-' && streamIds[0] === streamIds[1], 'voice and camera share a stream, so they stay in sync');

  await shot(a, 'cam-terminal');
  await t.change(b, '#theme-select', 'stage');
  await shot(b, 'cam-stage-small');
  await t.change(a, '#theme-select', 'stage');
  await shot(a, 'cam-stage');
  for (const win of [a, b]) {
    const clipped = await t.js(win, `[...document.querySelectorAll('.controls .btn, .peer-card, .peer-card.has-video > :not(video)')].filter((el) => el.checkVisibility() && el.getBoundingClientRect().right > el.parentElement.getBoundingClientRect().right).map((el) => el.id || el.className)`);
    t.equal(clipped, [], 'nothing is cut off on the cards');
    t.ok(await t.js(win, `document.getElementById('peer-local').getBoundingClientRect().right < document.getElementById('peer-remote').getBoundingClientRect().left`), 'the cards do not overlap');
  }

  // Next to a shared screen (a canvas) the cards become thumbnails.
  const before = await t.js(a, `document.getElementById('peer-remote').offsetHeight`);
  await t.js(a, `(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
    const g = canvas.getContext('2d');
    window.__draw = setInterval(() => { g.fillStyle = '#26303a'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#c8cedb'; g.font = '40px Consolas'; g.fillText('SHARED SCREEN', 80, 120); }, 50);
    window.__track = canvas.captureStream(20).getVideoTracks()[0];
    window.__cc.screenShare.dispatchEvent(new CustomEvent('remote', { detail: { active: true, audio: false, videoTrack: window.__track } }));
  })()`);
  await shot(a, 'cam-stage-share');
  t.ok((await t.js(a, `document.getElementById('peer-remote').offsetHeight`)) < before, 'a shared screen gets the room');
  await t.change(a, '#theme-select', 'terminal');
  await shot(a, 'cam-terminal-share');
  await t.js(a, `(() => { clearInterval(window.__draw); window.__track.stop(); window.__cc.screenShare.dispatchEvent(new CustomEvent('remote', { detail: { active: false, audio: false, videoTrack: null } })); })()`);

  if (t.visible) {
    await t.js(b, `document.getElementById('btn-fullscreen').click()`, true);
    await t.expect(() => t.js(b, `document.fullscreenElement?.id === 'peer-remote'`), "fullscreen shows the peer's camera", 4000);
    await t.js(b, 'document.exitFullscreen().catch(() => {})');
  }

  // --- quality and device, without a gap ----------------------------------------------------

  await t.js(b, `(() => { window.__gaps = 0; window.__watch = setInterval(() => { if (document.querySelector('#peer-remote .peer-video').hidden) window.__gaps++; }, 25); })()`);
  await t.change(a, '#camera-quality', '480p');
  await t.expect(async () => (await height(b, 'peer-remote')) === 480, 'CAMERA_QUALITY limits what is sent', 10000);
  t.equal(await t.js(a, 'window.__opened.length'), 1, 'without reopening the camera');

  const second = await t.js(a, `document.querySelectorAll('#camera-src option')[1].value`);
  await t.change(a, '#camera-src', second);
  await t.expect(async () => (await t.js(a, 'window.__opened.length')) === 2 && (await live(a)) === 1, 'another camera replaces the first, which closes', 8000);
  await t.js(a, `window.__camError = 'NotReadableError'`);
  await t.change(a, '#camera-src', await t.js(a, `document.querySelectorAll('#camera-src option')[0].value`));
  await t.expect(() => t.logHas(a, /Could not switch camera: the camera could not start.*Keeping the previous one/), 'a camera that fails to open says why', 4000);
  t.equal([await live(a), await t.val(a, 'camera-src')], [1, second], 'and the running one stays');
  await t.js(a, `window.__camError = null`);
  t.equal(await t.js(b, 'clearInterval(window.__watch), window.__gaps'), 0, 'the peer never lost the picture');

  // --- off -------------------------------------------------------------------------------

  await t.click(a, 'btn-camera');
  await t.expect(async () => (await live(a)) === 0, 'turning it off closes the camera', 2000);
  await t.expect(async () => !(await shows(b, 'peer-remote')), "the peer's card is back to normal", 4000);

  await t.expect(async () => !(await sending(a)).camera, 'the slot is off again', 2000);

  await t.js(a, 'window.__camDelay = 800');
  await t.click(a, 'btn-camera');
  await t.sleep(200);
  await t.terminate(a);
  await t.expect(async () => (await t.js(a, 'window.__opened.length')) === 3 && (await live(a)) === 0, 'a call that ends while the camera opens leaves it closed', 4000);
  await t.js(a, 'window.__camDelay = 0');
  t.equal([await live(b), await cam(b, 'local')], [0, null], 'hanging up closes the camera of the peer too');
  t.equal(await t.js(b, 'document.documentElement.dataset.camera'), 'off', 'no picture is left on screen');

  // --- a version without a camera, on either side ----------------------------------------------

  await t.js(a, `(() => {
    const real = RTCPeerConnection.prototype.addTransceiver;
    window.__restore = () => { RTCPeerConnection.prototype.addTransceiver = real; };
    RTCPeerConnection.prototype.addTransceiver = function (...args) { return this.getTransceivers().length < 3 ? real.apply(this, args) : undefined; };
  })()`);
  await t.connectOrFail();
  t.equal(await cam(b, 'available'), false, 'an old offerer: no camera');
  t.ok(await t.js(b, `document.getElementById('btn-camera').disabled`), 'and the button says so');
  await t.terminate(a);
  await t.js(a, 'window.__restore()');

  await t.js(b, `(() => {
    const real = RTCPeerConnection.prototype.getTransceivers;
    RTCPeerConnection.prototype.getTransceivers = function () { return real.call(this).slice(0, 3); };
  })()`);
  await t.connectOrFail();
  t.equal(await cam(a, 'available'), false, 'an old answerer: no camera');
  t.ok(await t.logHas(a, /older version without camera support/), 'the log says why');
}, { switches: [['use-fake-device-for-media-stream', 'device-count=2']] });
