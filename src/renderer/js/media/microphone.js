// Microphone: device list, selection, DSP options, input volume, voice gate, and the live track.
// Never touches the DOM.
//
// The mic is only open while a call is running (acquire/release) or during the mic test
// (openCopy); idle means no capture, not even at startup: device names are readable without capturing, because the main process grants
// our own page the media permission (see hardenSession in main.js).
//
// Events (CustomEvent.detail):
//   'devices'  { devices: [{ id, label }] }  input device list changed
//   'device'   { deviceId }                  selected device changed
//   'track'    { track }                     the live track was replaced (or null)
//   'processing'                             echo/noise/gain options changed
//   'level-settings'                         input volume or gate changed
//
// `track` is what the peer gets: the captured track itself, or, once input volume or the gate is in
// use, that track after mic-chain.js.

import { log } from '../core/logger.js';
import { MicChain } from './mic-chain.js';

const STORAGE_KEY = 'cc.audio';
const DEFAULT_PROCESSING = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
export const MAX_VOLUME = 2;
/** Voice gate, dB below full scale. */
export const GATE_RANGE = [-80, -10];
const DEFAULT_GATE = { enabled: false, db: -50 };

export class Microphone extends EventTarget {
  /** @type {{ id: string, label: string }[]} */
  devices = [];
  deviceId = 'default';
  labelsHidden = false; // true if the system hid device names (then the first call fills them in)
  processing = { ...DEFAULT_PROCESSING };
  /** Input volume, 0–2 (1 = as captured). */
  volume = 1;
  gate = { ...DEFAULT_GATE };
  /** @type {MediaStreamTrack | null} */
  track = null;
  /** The captured track behind `track`. @type {MediaStreamTrack | null} */
  #raw = null;
  /** @type {MicChain | null} */
  #chain = null;
  #chaining = false;
  #gateBypassed = false;
  #generation = 0; // bumped by release(); captures that finish later are discarded

  constructor() {
    super();
    const saved = loadPrefs();
    if (typeof saved.deviceId === 'string') this.deviceId = saved.deviceId;
    for (const key of Object.keys(DEFAULT_PROCESSING)) {
      if (typeof saved.processing?.[key] === 'boolean') this.processing[key] = saved.processing[key];
    }
    if (typeof saved.volume === 'number') this.volume = clamp(saved.volume, 0, MAX_VOLUME, 1);
    if (typeof saved.gate?.enabled === 'boolean') this.gate.enabled = saved.gate.enabled;
    if (typeof saved.gate?.db === 'number') this.gate.db = clamp(saved.gate.db, ...GATE_RANGE, DEFAULT_GATE.db);
    navigator.mediaDevices.addEventListener('devicechange', () => this.refreshDevices());
  }

  async init() {
    await this.refreshDevices();
  }

  async refreshDevices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    const inputs = all.filter((device) => device.kind === 'audioinput');
    this.labelsHidden = inputs.some((device) => !device.label);
    this.devices = inputs.map((device) => ({ id: device.deviceId, label: device.label || 'Microphone' }));

    if (this.devices.length && !this.devices.some((device) => device.id === this.deviceId)) {
      const fallback = this.devices.find((device) => device.id === 'default') ?? this.devices[0];
      log.warn(`Selected microphone is gone. Falling back to: ${fallback.label}`);
      await this.setDevice(fallback.id);
    }
    this.#emit('devices', { devices: this.devices });
  }

  /** Opens the mic (if not already open) and returns its track. */
  async acquire() {
    if (this.track) return this.track;
    const generation = this.#generation;
    const raw = await this.#capture();
    const chain = await this.#openChain(raw);
    if (generation !== this.#generation) {
      chain?.close();
      raw.stop(); // released while getUserMedia was pending: never leave the mic open
      return null;
    }
    this.#replace(raw, chain);
    return this.track;
  }

  release() {
    this.#generation += 1; // any capture still in flight is now stale
    this.#replace(null, null);
  }

  /** A separate capture for the mic test: a copy of the running one, or the mic opened anew. */
  async openCopy() {
    if (!this.#raw) return this.#capture();
    const copy = this.#raw.clone();
    copy.enabled = true; // the original may be muted
    return copy;
  }

  /** What mic-chain.js needs to know. @returns {{ volume: number, gateDb: number | null }} */
  get levelSettings() {
    return { volume: this.volume, gateDb: this.gate.enabled && !this.#gateBypassed ? this.gate.db : null };
  }

  setVolume(volume) {
    this.volume = clamp(volume, 0, MAX_VOLUME, 1);
    return this.#applyLevels();
  }

  /** @param {{ enabled?: boolean, db?: number }} changes */
  setGate({ enabled = this.gate.enabled, db = this.gate.db }) {
    this.gate = { enabled, db: clamp(db, ...GATE_RANGE, DEFAULT_GATE.db) };
    return this.#applyLevels();
  }

  /** Push-to-talk: holding the key is the gate, a quiet word must get through. */
  bypassGate(bypassed) {
    this.#gateBypassed = bypassed;
    return this.#applyLevels();
  }

  async setDevice(deviceId) {
    this.deviceId = deviceId;
    this.#save();
    this.#emit('device', { deviceId });
    if (this.track) await this.#recapture();
  }

  async setProcessing(changes) {
    Object.assign(this.processing, changes);
    this.#save();
    this.#emit('processing', {});
    if (this.track) await this.#recapture();
  }

  async #applyLevels() {
    this.#save();
    this.#emit('level-settings', {});
    if (this.#chain) this.#chain.set(this.levelSettings); // stays in place even at 100% without a gate: no gap
    if (!this.#raw || this.#chain || this.#chaining) return;

    // Mid-call, first change: put the chain in without opening the mic again.
    const raw = this.#raw;
    this.#chaining = true;
    try {
      const chain = await this.#openChain(raw);
      if (!chain) return;
      if (this.#raw !== raw) {
        chain.close(); // the call ended or the device changed: that capture brought its own
        return;
      }
      chain.set(this.levelSettings); // the slider may have moved on
      chain.track.enabled = this.track.enabled;
      raw.enabled = true; // from now on muting happens on the chain's track
      this.#chain = chain;
      this.#setTrack(chain.track);
    } finally {
      this.#chaining = false;
    }
  }

  /** null when the captured track can go out as it is. */
  async #openChain(raw) {
    const { volume, gateDb } = this.levelSettings;
    if (volume === 1 && gateDb === null) return null;
    try {
      return await MicChain.open(raw, this.levelSettings);
    } catch (error) {
      log.err(`INPUT_VOLUME and VOICE_GATE could not start (${error.name}). Your mic is sent as it is.`);
      return null;
    }
  }

  /** Swaps in a new capture, then closes the old one. */
  #replace(raw, chain) {
    const [oldRaw, oldChain] = [this.#raw, this.#chain];
    this.#raw = raw;
    this.#chain = chain;
    this.#setTrack(chain?.track ?? raw);
    oldChain?.close();
    oldRaw?.stop();
  }

  // Chromium cannot switch device or DSP on a live track reliably, so capture a new one.
  async #recapture() {
    const generation = this.#generation;
    const old = this.#raw;
    const next = await this.#capture();
    const chain = await this.#openChain(next);
    if (generation !== this.#generation || this.#raw !== old) {
      chain?.close();
      next.stop(); // the call ended (or another change won) meanwhile
      return;
    }
    (chain?.track ?? next).enabled = this.track?.enabled ?? true;
    this.#replace(next, chain);
  }

  async #capture() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: { exact: this.deviceId }, channelCount: 1, ...this.processing },
    });
    const track = stream.getAudioTracks()[0];
    track.addEventListener('ended', () => {
      if (track === this.#raw) log.warn('Microphone stopped (unplugged, or taken over by another app). Pick a mic in MIC_SRC to continue.');
    });
    return track;
  }

  #setTrack(track) {
    this.track = track;
    this.#emit('track', { track });
  }

  #save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ deviceId: this.deviceId, processing: this.processing, volume: this.volume, gate: this.gate }));
    } catch {
      // per-device convenience only
    }
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

function clamp(value, low, high, fallback) {
  return Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;
}

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}
