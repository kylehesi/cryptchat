// Contact codes: sealing in the main process. `electron` is not loaded here (plain Node).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { freeName, open, seal } = require('../../src/main/contacts.js');

const pair = (name) => {
  const key = randomBytes(32).toString('base64');
  return [{ id: `${name}-a`, name, side: 'a', key }, { id: `${name}-b`, name, side: 'b', key }];
};

test('only the contact can open a code, and finds out who it is from', () => {
  const [a, b] = pair('NEO');
  const [stranger] = pair('SMITH');
  const plain = Buffer.from('hello');
  const sealed = seal(a, plain);
  const opened = open([stranger, b], sealed);
  assert.equal(opened.contact.id, 'NEO-b');
  assert.equal(opened.own, false);
  assert.deepEqual(opened.plain, plain);
  assert.equal(open([stranger], sealed), null);
  assert.equal(open([], sealed), null);
});

test('our own code is recognized', () => {
  const [a] = pair('NEO');
  assert.equal(open([a], seal(a, Buffer.from('x'))).own, true);
});

test('a changed or cut code does not open', () => {
  const [a, b] = pair('NEO');
  const sealed = seal(a, Buffer.from('some addresses'));
  for (let i = 0; i < sealed.length; i++) {
    const changed = Buffer.from(sealed);
    changed[i] ^= 1;
    assert.equal(open([b], changed), null, `byte ${i}`);
  }
  assert.equal(open([b], sealed.subarray(0, -1)), null);
  assert.equal(open([b], Buffer.alloc(0)), null);
});

test('the same call never gives the same code twice', () => {
  const [a] = pair('NEO');
  assert.notDeepEqual(seal(a, Buffer.from('x')), seal(a, Buffer.from('x')));
});

test('a second contact with the same name gets a number, within 16 characters', () => {
  assert.equal(freeName('NEO', new Set()), 'NEO');
  assert.equal(freeName('NEO', new Set(['NEO', 'NEO-2'])), 'NEO-3');
  assert.equal(freeName('ABCDEFGHIJKLMNOP', new Set(['ABCDEFGHIJKLMNOP'])), 'ABCDEFGHIJKLMN-2');
});
