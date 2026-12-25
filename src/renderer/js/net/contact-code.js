// One-line codes for saved contacts (ARCHITECTURE §6.1).
//
//   CC2.<base64url( iv | AES-GCM( packed description ) | tag )>
//
// The code carries only what changes from call to call: the certificate's fingerprint, the ICE
// credentials and the addresses. Everything else in the SDP is the same every time, because this
// first offer/answer opens just the DataChannels; voice and video are negotiated inside the
// tunnel right after (PeerSession, dataFirst). Sealing and opening happen in the main process.
//
// Packed: kind (0 offer, 1 answer) | answer only: 4-byte tag of the offer | fingerprint (32)
//         | ufrag + pwd (28 ICE characters = 21 bytes) | addresses: head (1), address (4 or 16), port (2)

import { PayloadError } from './payload.js';

const PREFIX = 'CC2.';
const MAX_CHARS = 1400;
const MAX_ADDRESSES = 8;
const TAG_BYTES = 4;
const FINGERPRINT_BYTES = 32;
const ICE_BYTES = 21;
const UFRAG_CHARS = 4;

const TYPES = ['relay', 'srflx', 'host']; // packed in this order: the ones that matter most first
const TYPE_PREFERENCE = { host: 126, srflx: 100, relay: 2 };
const V4 = 0;
const V6 = 1;
const MDNS = 2; // "<uuid>.local", Chromium's stand-in for a local address
const MDNS_NAME = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.local$/i;

const BASE64URL = { alphabet: 'base64url' };
const hex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export const isContactCode = (text) => String(text).trimStart().startsWith(PREFIX);

/** Ties an answer to the offer it belongs to. */
export async function codeTag(code) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return new Uint8Array(hash).slice(0, TAG_BYTES);
}

export const toCode = (sealed) => PREFIX + sealed.toBase64({ ...BASE64URL, omitPadding: true });

/** The sealed bytes of a pasted code. Chat apps like to wrap long strings: whitespace is dropped. */
export function fromCode(text) {
  const clean = String(text).replace(/\s+/g, '');
  if (clean.length > MAX_CHARS) throw new PayloadError('This contact code is too long. Copy it again.');
  try {
    return { code: clean, sealed: Uint8Array.fromBase64(clean.slice(PREFIX.length), BASE64URL) };
  } catch {
    throw new PayloadError('This contact code is damaged (invalid characters). Copy it again.');
  }
}

/** @param {{ type: string, sdp: string }} description  @param {Uint8Array} [offerTag]  answers only */
export function pack(description, offerTag) {
  const { sdp } = description;
  const fingerprint = /^a=fingerprint:sha-256 (\S+)/m.exec(sdp)?.[1].split(':').map((pair) => parseInt(pair, 16));
  const ufrag = /^a=ice-ufrag:(\S+)/m.exec(sdp)?.[1] ?? '';
  const pwd = /^a=ice-pwd:(\S+)/m.exec(sdp)?.[1] ?? '';
  if (fingerprint?.length !== FINGERPRINT_BYTES || ufrag.length !== UFRAG_CHARS || (ufrag + pwd).length !== (ICE_BYTES / 3) * 4) {
    throw new Error('unexpected SDP from Chromium.');
  }
  return new Uint8Array([
    ...(description.type === 'answer' ? [1, ...offerTag] : [0]),
    ...fingerprint,
    ...Uint8Array.fromBase64(ufrag + pwd),
    ...addresses(sdp).flatMap(({ type, kind, bytes, port }) => [TYPES.indexOf(type) | (kind << 2), ...bytes, port >> 8, port & 255]),
  ]);
}

/** @returns {{ type: 'offer' | 'answer', sdp: string, offerTag: Uint8Array | null }} */
export function unpack(bytes) {
  let at = 0;
  const take = (count) => {
    if (at + count > bytes.length) throw new PayloadError('This contact code is damaged. Copy it again.');
    return bytes.slice(at, (at += count));
  };

  const [kind] = take(1);
  if (kind > 1) throw new PayloadError('This contact code comes from a newer CryptChat. Update this side.');
  const type = kind ? 'answer' : 'offer';
  const offerTag = kind ? take(TAG_BYTES) : null;
  const fingerprint = hex(take(FINGERPRINT_BYTES)).toUpperCase().match(/../g).join(':');
  const ice = take(ICE_BYTES).toBase64();

  const candidates = [];
  while (at < bytes.length) {
    const [head] = take(1);
    const addressType = TYPES[head & 3];
    const addressKind = head >> 2;
    if (!addressType || addressKind > MDNS) throw new PayloadError('This contact code is damaged. Copy it again.');
    const address = formatAddress(addressKind, take(addressKind === V4 ? 4 : 16));
    const [high, low] = take(2);
    const n = candidates.length + 1;
    const priority = TYPE_PREFERENCE[addressType] * 2 ** 24 + (65535 - n) * 2 ** 8 + 255;
    const related = addressType === 'host' ? '' : ' raddr 0.0.0.0 rport 0';
    candidates.push(`a=candidate:${n} 1 udp ${priority} ${address} ${high * 256 + low} typ ${addressType}${related}`);
  }

  const sdp = [
    'v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    ...candidates,
    `a=ice-ufrag:${ice.slice(0, UFRAG_CHARS)}`, `a=ice-pwd:${ice.slice(UFRAG_CHARS)}`, 'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${fingerprint}`, `a=setup:${kind ? 'active' : 'actpass'}`,
    'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', '',
  ].join('\r\n');
  return { type, sdp, offerTag };
}

/** UDP addresses from the SDP, most useful first, no duplicates. */
function addresses(sdp) {
  const found = new Map();
  for (const [, address, port, type] of sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (\S+)/gim)) {
    const parsed = TYPES.includes(type) && parseAddress(address);
    if (parsed) found.set(`${address} ${port}`, { type, ...parsed, port: Number(port) });
  }
  return [...found.values()].sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type)).slice(0, MAX_ADDRESSES);
}

function parseAddress(address) {
  const mdns = MDNS_NAME.exec(address);
  if (mdns) return { kind: MDNS, bytes: Uint8Array.fromHex(mdns[1].replaceAll('-', '')) };
  if (/^\d+(\.\d+){3}$/.test(address)) return { kind: V4, bytes: address.split('.').map(Number) };
  if (!/^[0-9a-f:]+$/i.test(address)) return null;

  const [head, tail] = address.split('::').map((half) => (half ? half.split(':') : []));
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head;
  return { kind: V6, bytes: groups.flatMap((group) => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255]) };
}

function formatAddress(kind, bytes) {
  if (kind === V4) return bytes.join('.');
  const text = hex(bytes);
  if (kind === MDNS) return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}.local`;
  return text.match(/..../g).map((group) => group.replace(/^0+(?=.)/, '')).join(':');
}
