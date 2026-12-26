// Voice call: puts the mic on the 'mic' slot, plays the peer's voice, mute/deafen, state sync.
// Never touches the DOM.
//
// Mute/deafen follow Discord semantics: deafen also mutes the mic; undeafen restores the mic
// to what it was before; unmuting while deafened undeafens.
//
// Push-to-talk is a second gate behind mute: the mic sends only while the key is held (plus a short
// delay, so the last syllable is not cut off). The peer sees "mic on" all the time, not every press.
//
// Events (CustomEvent.detail):
//   'local-state'   { micOn, deafened, automatic }   automatic: JOIN_MUTED did it, not the user
//   'remote-state'  { micOn, deafened } | null (no peer)
//   'speaking'      { who: 'local' | 'remote', speaking }
//   'transmitting'  { transmitting }          the mic opened or closed, for whatever reason
//   'talk-mode'     { mode }

import { log } from '../core/logger.js';
import { describeMicError } from './device-errors.js';
import { clampVolume, loadVolume, saveVolume } from './volume.js';

const VOLUME_KEY = 'cc.volume.voice';
const TALK_KEY = 'cc.talk';
const TALK_MODES = ['open', 'push'];
export const RELEASE_DELAYS = [0, 200, 500, 1000]; // ms
const DEFAULT_RELEASE_DELAY = 200;

export class Voice extends EventTarget {
  micMuted = false;
  deafened = false;
  /** @type {{ micOn: boolean, deafened: boolean } | null} */
  remoteState = null;
  /** The peer's voice volume, 0–1 (independent of DEAFEN). Remembered on this PC. */
  volume = loadVolume(VOLUME_KEY);
  /** 'open' = the mic is on unless muted, 'push' = only while the push-to-talk key is held. */
  talkMode = 'open';
  /** Push-to-talk: how long the mic stays open after the key is released (ms). */
  releaseDelay = DEFAULT_RELEASE_DELAY;
  /** Start every call muted. Not used with push-to-talk, which starts silent anyway. */
  joinMuted = false;

  #talking = false;
  #releaseTimer = null;
  #session = null;
  #mutedBeforeDeafen = false;
  #mutedByJoin = false;
  #playback = new Audio();
  #stopLocalActivity = null;
  #stopRemoteActivity = null;

  /**
   * @param {{ connection: import('../net/connection.js').Connection,
   *           microphone: import('./microphone.js').Microphone,
   *           activity: import('./voice-activity.js').VoiceActivity,
   *           speakers: import('./speakers.js').Speakers }} deps
   */
  constructor({ connection, microphone, activity, speakers }) {
    super();
    this.connection = connection;
    this.microphone = microphone;
    this.activity = activity;
    const talk = loadTalk();
    if (TALK_MODES.includes(talk.mode)) this.talkMode = talk.mode;
    if (RELEASE_DELAYS.includes(talk.releaseDelay)) this.releaseDelay = talk.releaseDelay;
    if (typeof talk.joinMuted === 'boolean') this.joinMuted = talk.joinMuted;
    microphone.bypassGate(this.talkMode === 'push');
    this.#playback.autoplay = true;
    this.#playback.volume = this.volume;
    speakers.attach(this.#playback); // the peer's voice plays on the chosen AUDIO_OUT

    connection.addEventListener('phase', ({ detail }) => {
      if (detail.phase === 'connected' && connection.session !== this.#session) this.#startCall(connection.session);
      if (detail.phase === 'idle' || detail.phase === 'failed') this.#endCall();
    });

    connection.addEventListener('channel-open', ({ detail }) => {
      if (detail.name === 'control') this.#sendState();
    });

    connection.addEventListener('peer-message', ({ detail }) => {
      const { channel, message } = detail;
      if (channel !== 'control' || message.type !== 'state') return;
      if (typeof message.mic !== 'boolean' || typeof message.deaf !== 'boolean') return;
      this.#setRemoteState({ micOn: message.mic, deafened: message.deaf });
    });

    // Device or DSP change mid-call: swap the track on the sender, no renegotiation needed.
    microphone.addEventListener('track', ({ detail }) => {
      const { track } = detail;
      if (track) track.enabled = this.transmitting;
      if (this.#session && track) this.#session.slots.mic.sender.replaceTrack(track);
      this.#watchLocal(track);
    });
  }

  get micOn() {
    return !this.micMuted && !this.deafened;
  }

  /** Whether the mic really sends right now. */
  get transmitting() {
    return this.micOn && (this.talkMode === 'open' || this.#talking);
  }

  setTalkMode(mode) {
    this.talkMode = TALK_MODES.includes(mode) ? mode : 'open';
    this.microphone.bypassGate(this.talkMode === 'push');
    this.#saveTalk();
    this.#gate();
    this.#emit('talk-mode', { mode: this.talkMode });
  }

  setReleaseDelay(ms) {
    this.releaseDelay = RELEASE_DELAYS.includes(ms) ? ms : DEFAULT_RELEASE_DELAY;
    this.#saveTalk();
  }

  /** Counts from the next call on. */
  setJoinMuted(on) {
    this.joinMuted = on;
    this.#saveTalk();
  }

  /** The push-to-talk key went down or up. */
  setTalking(down) {
    clearTimeout(this.#releaseTimer);
    if (down) {
      this.#talking = true;
      this.#gate();
    } else {
      this.#releaseTimer = setTimeout(() => {
        this.#talking = false;
        this.#gate();
      }, this.releaseDelay);
    }
  }

  setVolume(volume) {
    this.volume = clampVolume(volume);
    this.#playback.volume = this.volume;
    saveVolume(VOLUME_KEY, this.volume);
  }

  toggleMic() {
    this.#mutedByJoin = false; // from here on it is the user's choice
    if (this.deafened) {
      this.deafened = false;
      this.micMuted = false;
    } else {
      this.micMuted = !this.micMuted;
    }
    log.info(this.micOn ? 'Microphone live.' : 'Microphone muted.');
    this.#apply();
  }

  toggleDeafen() {
    if (this.deafened) {
      this.deafened = false;
      this.micMuted = this.#mutedBeforeDeafen;
      log.info('Audio output restored.');
    } else {
      this.#mutedBeforeDeafen = this.micMuted;
      this.deafened = true;
      log.info('Deafened: output and microphone muted.');
    }
    this.#apply();
  }

  async #startCall(session) {
    this.#session = session;
    if (this.joinMuted && this.talkMode === 'open' && !this.micMuted) this.#muteForJoin(); // before the mic opens

    const remoteTrack = session.slots.mic.receiver.track;
    this.#playback.srcObject = new MediaStream([remoteTrack]);
    this.#playback.muted = this.deafened;
    this.#playback.play().catch(() => {});
    this.#stopRemoteActivity = this.activity.watch(remoteTrack, (speaking) => {
      this.#emit('speaking', { who: 'remote', speaking: speaking && Boolean(this.remoteState?.micOn) });
    });

    try {
      const track = await this.microphone.acquire(); // fires 'track', which attaches it to the sender
      if (!track) return; // the call ended while the mic was opening
      const label = this.microphone.devices.find((device) => device.id === this.microphone.deviceId)?.label;
      log.ok(`Voice channel open. Mic: ${label ?? track.label}`);
    } catch (error) {
      log.err(`Microphone unavailable: ${describeMicError(error)}. You can still hear your peer (listen-only).`);
    }
  }

  #endCall() {
    if (!this.#session) return;
    this.#session = null;
    this.microphone.release();
    this.#playback.srcObject = null;
    this.#stopRemoteActivity?.();
    this.#stopRemoteActivity = null;
    this.#setRemoteState(null);
    if (this.#mutedByJoin) {
      this.#mutedByJoin = this.micMuted = this.#mutedBeforeDeafen = false; // back to how it was before the call
      this.#apply({ automatic: true });
    }
  }

  #muteForJoin() {
    this.#mutedByJoin = this.micMuted = true;
    if (this.deafened) this.#mutedBeforeDeafen = true;
    log.info('You joined with your mic off. Unmute to speak.');
    this.#apply({ automatic: true });
  }

  #watchLocal(track) {
    this.#stopLocalActivity?.();
    this.#stopLocalActivity = track
      ? this.activity.watch(track, (speaking) => this.#emit('speaking', { who: 'local', speaking }))
      : null;
  }

  #apply({ automatic = false } = {}) {
    this.#gate();
    this.#playback.muted = this.deafened;
    this.#emit('local-state', { micOn: this.micOn, deafened: this.deafened, automatic });
    this.#sendState();
  }

  #gate() {
    if (this.microphone.track) this.microphone.track.enabled = this.transmitting;
    this.#emit('transmitting', { transmitting: this.transmitting });
  }

  #saveTalk() {
    try {
      localStorage.setItem(TALK_KEY, JSON.stringify({ mode: this.talkMode, releaseDelay: this.releaseDelay, joinMuted: this.joinMuted }));
    } catch {
      // per-device convenience only
    }
  }

  #sendState() {
    this.connection.send('control', 'state', { mic: this.micOn, deaf: this.deafened });
  }

  #setRemoteState(state) {
    this.remoteState = state;
    this.#emit('remote-state', state);
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

function loadTalk() {
  try {
    return JSON.parse(localStorage.getItem(TALK_KEY)) ?? {};
  } catch {
    return {};
  }
}
