// Screen share: puts a captured screen/window (+ optional system audio) on the pre-made
// 'screen' / 'screenAudio' slots with replaceTrack(): no renegotiation, no dummy track.
// Never touches the DOM.
//
// Encoder choice, CPU fallback (AV1 → VP9 → VP8) and statistics: see video-link.js.
//
// Events (CustomEvent.detail):
//   'local'         { sourceId, name, withAudio, preset } | null   what we are broadcasting
//   'remote'        { active, audio, videoTrack }          what the peer is broadcasting
//   'local-stats'   { codec, impl, width, height, fps, kbps, limit } | null
//   'remote-stats'  { codec, width, height, fps, kbps, lossPct } | null

import { log, secret } from '../core/logger.js';
import { SCREEN_CODEC_ORDER } from '../net/peer-session.js';
import { park, tune, VideoEncoder, VideoReceiverStats } from './video-link.js';
import { clampVolume, loadVolume, saveVolume } from './volume.js';

const VOLUME_KEY = 'cc.volume.system';

export const PRESETS = {
  detail: { label: 'TEXT/CODE', fps: 30, maxBitrate: 4_000_000, degradation: 'maintain-resolution', hint: 'detail' },
  motion: { label: 'MOTION/GAMES', fps: 60, maxBitrate: 8_000_000, degradation: 'maintain-framerate', hint: 'motion' },
};

/** Settings choices: 'auto' or a codec name as used in "video/<name>". */
export const CODEC_CHOICES = ['auto', 'AV1', 'VP9', 'VP8', 'H264'];

const SYSTEM_AUDIO_BITRATE = 128_000;
const STATS_INTERVAL_MS = 2000;
const STORAGE_KEY = 'cc.video';

export class ScreenShare extends EventTarget {
  /** @type {{ sourceId: string, name: string, withAudio: boolean, preset: string } | null} */
  local = null;
  remote = { active: false, audio: false, videoTrack: null };
  /** Volume of the peer's shared system audio, 0–1. Remembered on this PC. */
  audioVolume = loadVolume(VOLUME_KEY);

  #session = null;
  #tracks = [];
  #remoteAudio = new Audio();
  #statsTimer = null;
  #encoder = new VideoEncoder({ slot: 'screen', label: 'Screen', codecOrder: SCREEN_CODEC_ORDER });
  #inbound = new VideoReceiverStats();

  /**
   * @param {{ connection: import('../net/connection.js').Connection,
   *           voice: import('./voice.js').Voice,
   *           speakers: import('./speakers.js').Speakers }} deps
   */
  constructor({ connection, voice, speakers }) {
    super();
    this.connection = connection;
    this.#encoder.codecChoice = loadCodecChoice();
    this.#remoteAudio.autoplay = true;
    this.#remoteAudio.volume = this.audioVolume;
    speakers.attach(this.#remoteAudio); // the peer's system audio follows AUDIO_OUT too

    connection.addEventListener('phase', ({ detail }) => {
      if (detail.phase === 'connected' && connection.session !== this.#session) this.#attach(connection.session);
      if (detail.phase === 'idle' || detail.phase === 'failed') this.#detach();
    });

    connection.addEventListener('channel-open', ({ detail }) => {
      if (detail.name === 'control') this.#sendState();
    });

    connection.addEventListener('peer-message', ({ detail }) => {
      const { channel, message } = detail;
      if (channel !== 'control' || message.type !== 'share') return;
      if (typeof message.active !== 'boolean' || typeof message.audio !== 'boolean') return;
      this.#setRemote(message.active, message.active && message.audio);
    });

    // Deafen silences the peer's system audio too.
    voice.addEventListener('local-state', ({ detail }) => {
      this.#remoteAudio.muted = detail.deafened;
    });
  }

  get codecChoice() {
    return this.#encoder.codecChoice;
  }

  listSources() {
    return window.cc.capture.listSources();
  }

  /**
   * Starts the broadcast, or switches a running one to another source / audio / preset without
   * stopping it: the viewer's feed changes in place. Throws with a user-facing message on failure
   * (a running broadcast then keeps going unchanged).
   */
  async start({ source, withAudio, preset }) {
    if (!this.#session) throw new Error('No active link.');
    const settings = PRESETS[preset] ?? PRESETS.detail;
    const switching = Boolean(this.local);

    if (!(await window.cc.capture.select(source.id, withAudio))) {
      throw new Error('Source is no longer available. Refresh the list.');
    }

    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: settings.fps, max: settings.fps } },
      audio: withAudio
        ? {
            restrictOwnAudio: true, // never capture our own playback (the peer's voice)
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 2,
          }
        : false,
    });

    const video = stream.getVideoTracks()[0];
    const audio = stream.getAudioTracks()[0] ?? null;
    video.contentHint = settings.hint;

    // New capture first, old one after: the sender is never left with an ended track, so a
    // switch shows up on the viewer as a cut to the new source, not as "broadcast stopped".
    const previous = this.#tracks;
    this.#tracks = [video, audio].filter(Boolean);

    const { screen, screenAudio } = this.#session.slots;
    await screen.sender.replaceTrack(video);
    await screenAudio.sender.replaceTrack(audio);
    for (const track of previous) track.stop();
    this.#encoder.reset();
    // On a tight link the shared screen gets twice the camera's part: text has to stay readable.
    await this.#encoder.configure({ ...settings, priority: 'medium' });
    if (audio) await tune(screenAudio.sender, { active: true, maxBitrate: SYSTEM_AUDIO_BITRATE });
    else await park(screenAudio.sender);

    // The user closed the shared window, or Windows revoked the capture.
    video.addEventListener('ended', () => {
      if (this.#tracks.includes(video)) {
        log.warn('Shared source closed. Broadcast stopped.');
        this.stop({ quiet: true });
      }
    });

    this.local = { sourceId: source.id, name: source.name, withAudio: Boolean(audio), preset };
    this.#emit('local', this.local);
    this.#sendState();
    log.ok(`${switching ? 'Switched to' : 'Broadcasting'}: ${secret(source.name)} [${settings.label}]${audio ? ' + system audio' : ''}`);
  }

  async stop({ quiet = false } = {}) {
    if (!this.local) return;
    this.#stopTracks();
    if (this.#session) {
      const { screen, screenAudio } = this.#session.slots;
      await screen.sender.replaceTrack(null);
      await screenAudio.sender.replaceTrack(null);
      if (!this.#tracks.length) await this.#park(screen, screenAudio); // unless a new share has started meanwhile
    }
    this.local = null;
    this.#encoder.reset();
    this.#emit('local', null);
    this.#emit('local-stats', null);
    this.#sendState();
    if (!quiet) log.info('Broadcast stopped.');
  }

  setAudioVolume(volume) {
    this.audioVolume = clampVolume(volume);
    this.#remoteAudio.volume = this.audioVolume;
    saveVolume(VOLUME_KEY, this.audioVolume);
  }

  /** 'auto' or a codec name. Applies immediately if a broadcast is running. */
  async setCodecChoice(choice) {
    if (!CODEC_CHOICES.includes(choice)) return;
    saveCodecChoice(choice);
    await this.#encoder.setCodecChoice(choice);
  }

  async #tick() {
    const session = this.#session;
    if (this.local) {
      const detail = await this.#encoder.sample().catch(() => null);
      if (detail && this.local && session === this.#session) this.#emit('local-stats', detail);
    }
    if (this.remote.active && session === this.#session) {
      const detail = await this.#inbound.sample(session.slots.screen.receiver).catch(() => null);
      if (detail && this.remote.active && session === this.#session) this.#emit('remote-stats', detail);
    }
  }

  // --- session lifecycle -----------------------------------------------------------------

  #attach(session) {
    this.#session = session;
    this.#encoder.attach(session);
    this.#park(session.slots.screen, session.slots.screenAudio);
    this.remote.videoTrack = session.slots.screen.receiver.track;
    this.#remoteAudio.srcObject = new MediaStream([session.slots.screenAudio.receiver.track]);
    this.#remoteAudio.play().catch(() => {});
    clearInterval(this.#statsTimer);
    this.#statsTimer = setInterval(() => this.#tick(), STATS_INTERVAL_MS);
  }

  #detach() {
    if (!this.#session) return;
    clearInterval(this.#statsTimer);
    this.#statsTimer = null;
    this.#stopTracks();
    this.#session = null;
    this.#encoder.detach();
    this.#remoteAudio.srcObject = null;
    if (this.local) {
      this.local = null;
      this.#emit('local', null);
      this.#emit('local-stats', null);
    }
    this.remote.videoTrack = null;
    this.#setRemote(false, false);
  }

  async #park(...slots) {
    for (const { sender } of slots) await park(sender);
  }

  #stopTracks() {
    for (const track of this.#tracks) track.stop();
    this.#tracks = [];
  }

  #sendState() {
    this.connection.send('control', 'share', { active: Boolean(this.local), audio: Boolean(this.local?.withAudio) });
  }

  #setRemote(active, audio) {
    const changed = active !== this.remote.active;
    this.remote.active = active;
    this.remote.audio = audio;
    if (!active) {
      this.#inbound.reset();
      this.#emit('remote-stats', null);
    }
    if (changed) log.info(active ? `Peer started broadcasting${audio ? ' (with system audio)' : ''}.` : 'Peer stopped broadcasting.');
    this.#emit('remote', { ...this.remote });
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

function loadCodecChoice() {
  try {
    const choice = JSON.parse(localStorage.getItem(STORAGE_KEY))?.codec;
    return CODEC_CHOICES.includes(choice) ? choice : 'auto';
  } catch {
    return 'auto';
  }
}

function saveCodecChoice(codec) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ codec }));
  } catch {
    // per-device convenience only
  }
}
