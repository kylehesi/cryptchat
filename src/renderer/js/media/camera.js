// Camera: device list, capture, and sending it on the pre-made 'camera' slot with replaceTrack().
// Never touches the DOM.
//
// The camera only opens when the user turns it on, and closes with it or with the call: it is
// never open "just in case", and being on is never remembered.
//
// It is captured at 1080p if it can do that. CAMERA_QUALITY only limits what is sent, so a change
// applies at once and the camera is not reopened.
//
// Events (CustomEvent.detail):
//   'devices'       { devices: [{ id, label }] }      camera list changed
//   'available'     { available }                     can it be turned on now (link up, peer has cameras too)
//   'local'         { track, label } | null           what we are sending
//   'remote'        { active, videoTrack }            what the peer is sending
//   'local-stats'   { codec, impl, width, height, fps, kbps, limit } | null
//   'remote-stats'  { codec, width, height, fps, kbps, lossPct } | null

import { log } from '../core/logger.js';
import { CAMERA_CODEC_ORDER } from '../net/peer-session.js';
import { Budget, BUDGET_CHECK_MS } from './budget.js';
import { park, VideoEncoder, VideoReceiverStats } from './video-link.js';

const STORAGE_KEY = 'cc.camera';
const STATS_INTERVAL_MS = 2000;
const CAPTURE = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } };

/** Best picture for each size (ARCHITECTURE §9); a slower link lowers it from here in steps. */
export const CAMERA_QUALITIES = {
  '1080p': { height: 1080, maxBitrate: 3_500_000 },
  '720p': { height: 720, maxBitrate: 2_000_000 },
  '480p': { height: 480, maxBitrate: 800_000 },
};
const DEFAULT_QUALITY = '1080p';


export class Camera extends EventTarget {
  /** @type {{ id: string, label: string }[]} */
  devices = [];
  quality = DEFAULT_QUALITY;
  /** @type {{ track: MediaStreamTrack, label: string } | null} */
  local = null;
  remote = { active: false, videoTrack: null };
  available = false;

  #preferredId = null; // kept while that camera is unplugged
  #session = null;
  #encoder = new VideoEncoder({ slot: 'camera', label: 'Camera', codecOrder: CAMERA_CODEC_ORDER });
  #inbound = new VideoReceiverStats();
  #statsTimer = null;
  #budgetTimer = null;
  #budget = new Budget();
  #generation = 0; // bumped by every start/stop/switch; captures that finish later are discarded

  /** @param {{ connection: import('../net/connection.js').Connection }} deps */
  constructor({ connection }) {
    super();
    this.connection = connection;
    const saved = loadPrefs();
    if (typeof saved.deviceId === 'string') this.#preferredId = saved.deviceId;
    if (Object.hasOwn(CAMERA_QUALITIES, saved.quality)) this.quality = saved.quality;

    navigator.mediaDevices.addEventListener('devicechange', () => this.refreshDevices().catch(() => {}));

    connection.addEventListener('phase', ({ detail }) => {
      if (detail.phase === 'connected' && connection.session !== this.#session) this.#attach(connection.session);
      if (detail.phase === 'idle' || detail.phase === 'failed') this.#detach();
    });
    connection.addEventListener('channel-open', ({ detail }) => {
      if (detail.name === 'control') this.#sendState();
    });
    connection.addEventListener('peer-message', ({ detail }) => {
      const { channel, message } = detail;
      if (channel !== 'control' || message.type !== 'camera' || typeof message.active !== 'boolean') return;
      this.#setRemote(message.active);
    });
  }

  /** The camera that would be used now: the chosen one, or the first if that is not plugged in. */
  get deviceId() {
    const chosen = this.devices.find((device) => device.id === this.#preferredId) ?? this.devices[0];
    return chosen?.id ?? null;
  }

  async refreshDevices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    this.devices = all
      .filter((device) => device.kind === 'videoinput')
      .map((device) => ({ id: device.deviceId, label: device.label || 'Camera' }));
    this.#emit('devices', { devices: this.devices });
  }

  /** Turns the camera on. Throws if it cannot be opened. */
  async start() {
    if (this.local || !this.available) return;
    await this.#open();
  }

  async stop({ quiet = false } = {}) {
    this.#generation += 1; // also cancels a camera that is still opening
    if (!this.local) return;
    this.local.track.stop(); // first: the camera light goes out whatever happens next
    this.local = null;
    this.#encoder.reset();
    clearInterval(this.#budgetTimer);
    this.#emit('local', null);
    this.#emit('local-stats', null);
    this.#sendState();
    if (!quiet) log.info('Camera off.');
    const sender = this.#session?.slots.camera?.sender;
    await sender?.replaceTrack(null);
    if (sender && !this.local) await park(sender); // unless it has been turned on again meanwhile
  }

  /** While the camera is on, the new one replaces it in place. If it cannot be opened, the old one stays. */
  async setDevice(deviceId) {
    const previous = this.#preferredId;
    this.#preferredId = deviceId;
    try {
      if (this.local) await this.#open();
    } catch (error) {
      this.#preferredId = previous;
      this.#emit('devices', { devices: this.devices });
      throw error;
    }
    this.#save();
  }

  async setQuality(quality) {
    if (!Object.hasOwn(CAMERA_QUALITIES, quality)) return;
    this.quality = quality;
    this.#save();
    if (this.local) await this.#configure();
  }

  async #open() {
    const session = this.#session;
    const generation = ++this.#generation;
    const video = { ...CAPTURE };
    if (this.deviceId) video.deviceId = { exact: this.deviceId };
    const stream = await navigator.mediaDevices.getUserMedia({ video });
    const track = stream.getVideoTracks()[0];
    if (generation !== this.#generation) {
      track.stop(); // turned off, or the call ended, while it was opening
      return;
    }

    // New camera first, old one after: the peer sees a cut, not a gap.
    const previous = this.local?.track;
    this.local = { track, label: track.label || 'Camera' };
    this.#encoder.reset();
    this.#budget = new Budget();
    await session.slots.camera.sender.replaceTrack(track);
    previous?.stop();
    if (generation !== this.#generation) return; // turned off meanwhile: stop() has cleaned up
    await this.#configure();
    if (generation !== this.#generation) return;

    track.addEventListener('ended', () => {
      if (this.local?.track !== track) return;
      log.warn('Camera stopped (unplugged, or taken over by another app).');
      this.stop({ quiet: true });
    });
    clearInterval(this.#budgetTimer);
    this.#budgetTimer = setInterval(() => this.#checkBudget(), BUDGET_CHECK_MS);
    this.#emit('local', this.local);
    this.#sendState();
    const { width, height, frameRate } = track.getSettings();
    log.ok(`Camera on: ${this.local.label} (${width}×${height}@${Math.round(frameRate ?? 0)}, sending up to ${this.quality})`);
  }

  #configure() {
    const { height, maxBitrate } = CAMERA_QUALITIES[this.quality];
    // The shorter side counts, so a camera in portrait is not cut down further than others.
    const settings = this.local.track.getSettings();
    const captured = Math.min(settings.width ?? height, settings.height ?? height);
    return this.#encoder.configure({
      maxBitrate,
      fps: 30,
      degradation: 'maintain-framerate', // a face should move smoothly; sharpness gives way first
      priority: 'low', // on a tight link the shared screen gets the larger part
      scaleDownBy: Math.max(1, captured / Math.min(height, this.#budget.maxHeight)),
    });
  }

  async #checkBudget() {
    const { local } = this;
    const bitrate = await this.#encoder.targetBitrate().catch(() => null);
    if (bitrate === null || !local || local !== this.local) return;
    if (this.#budget.check(bitrate)) await this.#configure();
  }

  async #tick() {
    const session = this.#session;
    if (this.local) {
      const detail = await this.#encoder.sample().catch(() => null);
      if (detail && this.local && session === this.#session) this.#emit('local-stats', detail);
    }
    if (this.remote.active && session === this.#session) {
      const detail = await this.#inbound.sample(session.slots.camera.receiver).catch(() => null);
      if (detail && this.remote.active && session === this.#session) this.#emit('remote-stats', detail);
    }
  }

  #attach(session) {
    this.#session = session;
    this.#encoder.attach(session);
    this.remote.videoTrack = session.slots.camera?.receiver.track ?? null;
    if (session.slots.camera) park(session.slots.camera.sender);
    this.#setAvailable(session.supports('camera'));
    if (!this.available) log.info('Your peer has an older version without camera support.');
    clearInterval(this.#statsTimer);
    this.#statsTimer = setInterval(() => this.#tick(), STATS_INTERVAL_MS);
  }

  #detach() {
    if (!this.#session) return;
    clearInterval(this.#statsTimer);
    this.#statsTimer = null;
    this.#session = null;
    this.stop({ quiet: true });
    this.#encoder.detach();
    this.#setRemote(false);
    this.remote.videoTrack = null;
    this.#setAvailable(false);
  }

  #setAvailable(available) {
    this.available = available;
    this.#emit('available', { available });
  }

  #sendState() {
    this.connection.send('control', 'camera', { active: Boolean(this.local) });
  }

  #setRemote(active) {
    const changed = active !== this.remote.active;
    this.remote.active = active;
    if (!active) {
      this.#inbound.reset();
      this.#emit('remote-stats', null);
    }
    if (!changed) return;
    log.info(active ? 'Peer turned their camera on.' : 'Peer turned their camera off.');
    this.#emit('remote', { ...this.remote });
  }

  #save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ deviceId: this.#preferredId, quality: this.quality }));
    } catch {
      // per-device convenience only
    }
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}
