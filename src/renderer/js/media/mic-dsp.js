// Input volume and voice gate, sample by sample. Pure arithmetic: runs inside the AudioWorklet
// (mic-processor.js) and in the unit tests.
//
//   in → volume → [level measured here] → 10 ms delay → gate → limiter → out
//
// The delay lets the gate open before the sound that opened it, so the first consonant of a word is
// not cut off. The gate closes slowly, and only after a pause, so it does not chop between words.

const LOOKAHEAD_S = 0.01;
const LEVEL_S = 0.008; // how quickly the level follows the sound
const ATTACK_S = 0.002;
const RELEASE_S = 0.05;
const HOLD_S = 0.3;
const HYSTERESIS_DB = 3; // once open, it takes a bit less to stay open
const LIMIT_FROM = 0.8;

export const SILENCE_DB = -100;

const toPower = (db) => 10 ** (db / 10);
const perSample = (seconds, rate) => 1 - Math.exp(-1 / (seconds * rate));

export function toDb(power) {
  return power > 0 ? Math.max(SILENCE_DB, 10 * Math.log10(power)) : SILENCE_DB;
}

/** Leaves normal levels alone and bends peaks smoothly, so a high volume never crackles. */
export function limit(sample) {
  const size = Math.abs(sample);
  if (size <= LIMIT_FROM) return sample;
  const room = 1 - LIMIT_FROM;
  return Math.sign(sample) * (LIMIT_FROM + room * Math.tanh((size - LIMIT_FROM) / room));
}

export class MicDsp {
  /** The gate lets sound through (always true while it is off). */
  open = true;

  #delay;
  #position = 0;
  #volume = 1;
  #currentVolume = 1;
  #openAt = 0; // power that opens the gate
  #stayAt = 0; // power that keeps it open
  #gated = false;
  #gate = 1;
  #power = 0;
  #hold = 0;
  #loudest = 0;
  #peak = 0;

  constructor(sampleRate) {
    this.#delay = new Float32Array(Math.round(LOOKAHEAD_S * sampleRate));
    this.levelStep = perSample(LEVEL_S, sampleRate);
    this.attackStep = perSample(ATTACK_S, sampleRate);
    this.releaseStep = perSample(RELEASE_S, sampleRate);
    this.holdSamples = Math.round(HOLD_S * sampleRate);
  }

  /** @param {{ volume: number, gateDb: number | null }} settings gateDb null = no gate */
  set({ volume, gateDb }) {
    this.#volume = volume;
    this.#gated = gateDb !== null;
    if (this.#gated) {
      this.#openAt = toPower(gateDb);
      this.#stayAt = toPower(gateDb - HYSTERESIS_DB);
    }
  }

  /** @param {Float32Array | undefined} input undefined = the track delivers nothing right now */
  process(input, output) {
    for (let i = 0; i < output.length; i++) {
      this.#currentVolume += (this.#volume - this.#currentVolume) * this.attackStep;
      const sample = (input ? input[i] : 0) * this.#currentVolume;

      this.#power += (sample * sample - this.#power) * this.levelStep;
      if (this.#power > this.#loudest) this.#loudest = this.#power;
      if (Math.abs(sample) > this.#peak) this.#peak = Math.abs(sample);

      if (!this.#gated) this.open = true;
      else if (this.#power >= (this.open ? this.#stayAt : this.#openAt)) {
        this.open = true;
        this.#hold = this.holdSamples;
      } else if (this.#hold > 0) this.#hold -= 1;
      else this.open = false;
      this.#gate += ((this.open ? 1 : 0) - this.#gate) * (this.open ? this.attackStep : this.releaseStep);

      const delayed = this.#delay[this.#position];
      this.#delay[this.#position] = sample;
      this.#position = (this.#position + 1) % this.#delay.length;
      output[i] = limit(delayed * this.#gate);
    }
  }

  /** The loudest level since the last call. clipping: the sound hits the ceiling. */
  readLevel() {
    const level = { db: toDb(this.#loudest), clipping: this.#peak > 0.99 };
    this.#loudest = this.#power;
    this.#peak = 0;
    return level;
  }
}
