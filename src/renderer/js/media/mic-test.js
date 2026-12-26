// Mic test: shows the level while you speak, then plays the last seconds back the way the peer would
// hear them (after echo and noise removal, input volume and gate). Playing back afterwards instead of
// live means no howling on speakers. The recording stays in memory and is dropped after playback.
//
// Works without a call (the mic is open only during the test) and during one (on a copy of the
// track, so the call does not notice). Never touches the DOM.
//
// Events (CustomEvent.detail):
//   'state'   { state }                     'idle' | 'listening' | 'playing'
//   'level'   { db, clipping, open }        about 25 times a second while listening
//   'result'  { silent }                    before playback; silent: there was nothing to play

import { MicChain } from './mic-chain.js';

const MAX_LISTEN_MS = 60_000; // forgotten: do not keep the mic open
const SILENT_PEAK = 0.002;

export class MicTest extends EventTarget {
  /** @type {'idle' | 'listening' | 'playing'} */
  state = 'idle';
  /** @type {AudioContext | null} */
  #player = null;
  #playing = null;
  #source = null;
  #chain = null;
  #timer = null;
  #run = 0; // bumped by every start and end: what finishes later is thrown away

  /**
   * @param {{ microphone: import('./microphone.js').Microphone,
   *           speakers: import('./speakers.js').Speakers }} deps
   */
  constructor({ microphone, speakers }) {
    super();
    this.microphone = microphone;
    this.speakers = speakers;
    microphone.addEventListener('level-settings', () => this.#chain?.set(microphone.levelSettings));
    const reopen = () => {
      if (this.state === 'listening') this.start().catch((error) => this.#fail(error));
    };
    microphone.addEventListener('device', reopen);
    microphone.addEventListener('processing', reopen);
  }

  /** Opens the mic. Rejects with the getUserMedia() error if that fails. */
  async start() {
    this.#close();
    const run = this.#run;
    this.#setState('listening');
    try {
      const source = await this.microphone.openCopy();
      if (run !== this.#run) {
        source.stop();
        return;
      }
      this.#source = source;
      const chain = await MicChain.open(source, this.microphone.levelSettings, { onLevel: (level) => this.#emit('level', level) });
      if (run !== this.#run) {
        chain.close();
        return;
      }
      this.#chain = chain;
      this.#timer = setTimeout(() => this.finish(), MAX_LISTEN_MS);
    } catch (error) {
      if (run !== this.#run) return;
      this.cancel();
      throw error;
    }
  }

  /** Closes the mic and plays what it heard. */
  async finish() {
    if (!this.#chain) {
      this.cancel();
      return;
    }
    const run = this.#run;
    const { sampleRate } = this.#chain;
    const samples = await this.#chain.take();
    if (run !== this.#run) return;
    this.#close();

    const silent = !samples.some((sample) => Math.abs(sample) > SILENT_PEAK);
    this.#emit('result', { silent });
    if (silent) {
      this.#setState('idle');
      return;
    }
    if (!this.#player) {
      this.#player = new AudioContext();
      this.speakers.attach(this.#player); // same device as the peer's voice
    }
    const player = this.#player;
    const playRun = this.#run;
    this.#setState('playing');
    await player.resume();
    if (playRun !== this.#run) return;
    const buffer = player.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    this.#playing = player.createBufferSource();
    this.#playing.buffer = buffer;
    this.#playing.connect(player.destination);
    this.#playing.onended = () => {
      if (playRun === this.#run) this.cancel();
    };
    this.#playing.start();
  }

  /** Stops whatever is going on, without playing. */
  cancel() {
    this.#close();
    this.#setState('idle');
  }

  #fail(error) {
    this.#emit('error', { error });
  }

  #close() {
    this.#run += 1;
    clearTimeout(this.#timer);
    this.#chain?.close();
    this.#source?.stop();
    this.#playing?.stop();
    this.#player?.suspend();
    this.#chain = this.#source = this.#playing = null;
  }

  #setState(state) {
    if (state === this.state) return;
    this.state = state;
    this.#emit('state', { state });
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}
