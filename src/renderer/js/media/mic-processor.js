// AudioWorklet around MicDsp: runs on the audio thread, so a busy or hidden window never makes the
// voice stutter. Loaded by mic-chain.js, not imported by the app.
//
// Messages in:   { type: 'set', volume, gateDb }   { type: 'take' }   { type: 'end' }
// Messages out:  { type: 'level', db, clipping, open }        only with processorOptions.monitor
//                { type: 'recording', samples }               answer to 'take': the last RECORD_S seconds

import { MicDsp } from './mic-dsp.js';

const LEVEL_EVERY_S = 0.04;
const RECORD_S = 10;

class MicProcessor extends AudioWorkletProcessor {
  #dsp = new MicDsp(sampleRate);
  #monitor;
  #sinceLevel = 0;
  #recording = null; // ring buffer: only the newest seconds are kept
  #written = 0;
  #ended = false;

  constructor({ processorOptions }) {
    super();
    this.#dsp.set(processorOptions.settings);
    this.#monitor = processorOptions.monitor;
    if (this.#monitor) this.#recording = new Float32Array(RECORD_S * sampleRate);
    this.port.onmessage = ({ data }) => {
      if (data.type === 'set') this.#dsp.set(data);
      if (data.type === 'take') this.#take();
      if (data.type === 'end') this.#ended = true;
    };
  }

  process([input], [output]) {
    const out = output[0];
    this.#dsp.process(input[0], out);
    if (this.#monitor) {
      this.#record(out);
      this.#sinceLevel += out.length;
      if (this.#sinceLevel >= LEVEL_EVERY_S * sampleRate) {
        this.#sinceLevel = 0;
        this.port.postMessage({ type: 'level', ...this.#dsp.readLevel(), open: this.#dsp.open });
      }
    }
    return !this.#ended; // false lets the browser drop this processor
  }

  #record(samples) {
    const ring = this.#recording;
    for (const sample of samples) ring[this.#written++ % ring.length] = sample;
  }

  #take() {
    const ring = this.#recording;
    const length = Math.min(this.#written, ring.length);
    const samples = new Float32Array(length);
    for (let i = 0; i < length; i++) samples[i] = ring[(this.#written - length + i) % ring.length];
    this.#written = 0;
    this.port.postMessage({ type: 'recording', samples }, [samples.buffer]);
  }
}

registerProcessor('mic-processor', MicProcessor);
