// A mic track in, the same track with input volume and voice gate applied out (mic-processor.js).
// Built only when one of the two is in use, or for the mic test: otherwise the captured track goes
// to the peer untouched, with no added delay.

const WORKLET = new URL('./mic-processor.js', import.meta.url).href;

/** One context for all chains; it sleeps while there are none. @type {AudioContext | null} */
let context = null;
let ready = null;
let users = 0;

export class MicChain {
  /**
   * @param {MediaStreamTrack} source stays the caller's: close() does not stop it
   * @param {{ volume: number, gateDb: number | null }} settings
   * @param {{ onLevel?: (level: { db: number, clipping: boolean, open: boolean }) => void }} [options]
   *   onLevel also turns on the recording that take() returns
   */
  static async open(source, settings, { onLevel = null } = {}) {
    context ??= new AudioContext({ latencyHint: 'interactive' });
    users += 1;
    try {
      ready ??= context.audioWorklet.addModule(WORKLET);
      await ready;
      await context.resume();
      return new MicChain(source, settings, onLevel);
    } catch (error) {
      ready = null; // try again next time
      release();
      throw error;
    }
  }

  #input;
  #node;
  #output;
  #closed = false;
  #onRecording = null;

  constructor(source, settings, onLevel) {
    this.#input = context.createMediaStreamSource(new MediaStream([source]));
    this.#node = new AudioWorkletNode(context, 'mic-processor', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
      channelCount: 1, channelCountMode: 'explicit',
      processorOptions: { settings, monitor: Boolean(onLevel) },
    });
    this.#output = new MediaStreamAudioDestinationNode(context, { channelCount: 1 });
    this.#input.connect(this.#node).connect(this.#output);
    this.#node.port.onmessage = ({ data }) => {
      if (this.#closed) return;
      if (data.type === 'level') onLevel?.(data);
      if (data.type === 'recording') this.#onRecording?.(data.samples);
    };
    /** @type {MediaStreamTrack} */
    this.track = this.#output.stream.getAudioTracks()[0];
    this.track.contentHint = 'speech';
  }

  get sampleRate() {
    return context.sampleRate;
  }

  set(settings) {
    this.#node.port.postMessage({ type: 'set', ...settings });
  }

  /** The last seconds of what came out, and starts recording afresh. @returns {Promise<Float32Array>} */
  take() {
    return new Promise((resolve) => {
      this.#onRecording = resolve;
      this.#node.port.postMessage({ type: 'take' });
    });
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#node.port.postMessage({ type: 'end' });
    this.#input.disconnect();
    this.#node.disconnect();
    this.#node.port.close();
    this.track.stop();
    release();
  }
}

function release() {
  users -= 1;
  if (users === 0) context.suspend();
}
