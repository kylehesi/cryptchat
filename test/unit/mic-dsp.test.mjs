import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limit, MicDsp, SILENCE_DB, toDb } from '../../src/renderer/js/media/mic-dsp.js';

const RATE = 48000;
const BLOCK = 128;

/** `seconds` of a 440 Hz tone at `db` (level of the whole tone, not of its peaks). */
function tone(seconds, db) {
  const peak = 10 ** (db / 20) * Math.SQRT2;
  return Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => peak * Math.sin((2 * Math.PI * 440 * i) / RATE));
}
const join = (...parts) => Float32Array.from(parts.flatMap((part) => [...part]));
const level = (samples) => toDb(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
const part = (samples, from, to) => samples.subarray(Math.round(from * RATE), Math.round(to * RATE));

function run(dsp, input) {
  const output = new Float32Array(input.length);
  for (let at = 0; at + BLOCK <= input.length; at += BLOCK) dsp.process(input.subarray(at, at + BLOCK), output.subarray(at, at + BLOCK));
  return output;
}
function make(settings) {
  const dsp = new MicDsp(RATE);
  dsp.set({ volume: 1, gateDb: null, ...settings });
  return dsp;
}

test('100% and no gate: the sound comes out as it went in, 10 ms later', () => {
  const input = tone(0.3, -20);
  const output = run(make(), input);
  for (let i = 5000; i < 5100; i++) assert.ok(Math.abs(output[i] - input[i - 480]) < 1e-4);
});

test('volume: 200% is 6 dB louder, 50% is 6 dB quieter, 0% is silence', () => {
  assert.ok(Math.abs(level(part(run(make({ volume: 2 }), tone(0.5, -30)), 0.1, 0.4)) + 24) < 0.2);
  assert.ok(Math.abs(level(part(run(make({ volume: 0.5 }), tone(0.5, -30)), 0.1, 0.4)) + 36) < 0.2);
  assert.ok(level(part(run(make({ volume: 0 }), tone(0.5, -30)), 0.1, 0.4)) < -90);
});

test('the limiter never goes over full scale and leaves normal levels alone', () => {
  assert.equal(limit(0.5), 0.5);
  assert.equal(limit(-0.8), -0.8);
  assert.ok(limit(2) <= 1 && limit(-2) >= -1);
  assert.ok(limit(0.9) > 0.8 && limit(0.95) > limit(0.9), 'still rising, no flat top');
  assert.ok(run(make({ volume: 2 }), tone(0.3, -4)).every((sample) => Math.abs(sample) <= 1));
});

test('gate: noise below the level is silent, speech above it passes', () => {
  const output = run(make({ gateDb: -50 }), join(tone(1, -60), tone(0.5, -30), tone(1.5, -60)));
  assert.ok(level(part(output, 0.7, 0.95)) < -90, 'noise before');
  assert.ok(Math.abs(level(part(output, 1.05, 1.45)) + 30) < 0.3, 'speech at its own level');
  assert.ok(level(part(output, 2.4, 2.9)) < -90, 'noise after');
});

test('gate: the beginning of a word is not cut off', () => {
  const output = run(make({ gateDb: -50 }), join(tone(1, -70), tone(0.5, -25)));
  const start = 1 + 0.01; // the word comes out one delay later
  assert.ok(level(part(output, start, start + 0.01)) > -27, 'its first 10 ms are at full level');
});

test('gate: short pauses between words do not close it', () => {
  const dsp = make({ gateDb: -50 });
  run(dsp, tone(0.3, -30));
  run(dsp, tone(0.2, -70));
  assert.ok(dsp.open, 'after 0.2 s');
  run(dsp, tone(0.4, -70));
  assert.ok(!dsp.open, 'after 0.6 s');
});

test('level for the meter: loudest since the last reading, before the gate', () => {
  const dsp = make({ gateDb: -20 });
  run(dsp, tone(0.3, -40));
  const { db, clipping } = dsp.readLevel();
  assert.ok(Math.abs(db + 40) < 2.5, `about -40, got ${db}`);
  assert.equal(clipping, false);
  run(dsp, tone(0.1, 0));
  assert.equal(dsp.readLevel().clipping, true);
  dsp.process(undefined, new Float32Array(BLOCK)); // a track that delivers nothing
  assert.equal(toDb(0), SILENCE_DB);
});
