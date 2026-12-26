// PANIC_KEY: somebody walked in. Hides the window at once and turns everything off that can be seen or
// heard: output and mic, camera, screen share, notification sounds. The call itself stays up.
//
// The same key brings the window back; so does starting CryptChat again. Sound, camera and share stay
// off until the user turns them on, so nothing blares or shows by surprise.

import { log } from '../core/logger.js';

export class Panic {
  active = false;

  constructor({ hotkeys, voice, micTest, camera, screenShare, sounds, attention }) {
    Object.assign(this, { hotkeys, voice, micTest, camera, screenShare, sounds, attention });
    window.addEventListener('focus', () => this.end()); // came back another way
  }

  toggle() {
    if (this.active) window.cc.window.show().then(() => this.end());
    else this.start();
  }

  start() {
    this.active = true;
    this.sounds.silenced = this.attention.silenced = true;
    // Without global hotkeys the key cannot bring a hidden window back: leave the taskbar button then.
    window.cc.window.hide({ keepInTaskbar: !this.hotkeys.global });
    if (!this.voice.deafened) this.voice.toggleDeafen();
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.micTest.cancel();
    this.camera.stop().catch(() => {});
    this.screenShare.stop().catch(() => {});
    log.info('PANIC_KEY: window hidden; sound, mic, camera and screen share are off.');
  }

  end() {
    if (!this.active) return;
    this.active = false;
    this.sounds.silenced = this.attention.silenced = false;
    log.info('Back again. Press DEAFEN to hear and speak.');
  }
}
