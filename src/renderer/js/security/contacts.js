// Saved contacts: the list, and adding the person on the other end of a verified link
// (ARCHITECTURE §6.1). Never touches the DOM.
//
// Adding needs a yes on both sides. Each side contributes a random nonce inside the tunnel; the
// shared key is derived from both, plus the two DTLS fingerprints of this link:
//   contact-ready          "this version knows contacts" (sent when the link opens)
//   contact-ask  { nonce } one side pressed ADD_CONTACT
//   contact-yes  { nonce } the other side accepted; the asker saves the contact and says so
//   contact-saved          now the accepting side saves it too, so neither is left alone with it
//   contact-no
//
// Events:
//   'list'     the saved contacts changed
//   'pairing'  { state, name }   see `pairing`

import { log, secret } from '../core/logger.js';
import { extractFingerprint } from './verification.js';

const NONCE_BYTES = 32;
const KEY_CONTEXT = 'cryptchat-contact-v1';
const FALLBACK_NAME = 'FRIEND';

export class Contacts extends EventTarget {
  /** @type {{ id: string, name: string }[]} */
  list = [];
  /**
   * 'none'      no link, the peer's version has no contacts, or they are saved already
   * 'possible'  ADD_CONTACT can be pressed
   * 'asked'     we asked, waiting for the peer
   * 'incoming'  the peer asks us
   * 'saving'    we accepted, waiting for the peer to save
   */
  pairing = 'none';
  #ownNonce = null;
  #peerNonce = null;
  #saving = false;

  /**
   * @param {{ connection: import('../net/connection.js').Connection,
   *           verification: import('./verification.js').Verification,
   *           chat: import('../chat/chat.js').Chat }} deps
   */
  constructor({ connection, verification, chat }) {
    super();
    this.connection = connection;
    this.verification = verification;
    this.chat = chat;

    connection.addEventListener('channel-open', ({ detail }) => {
      if (detail.name === 'control') connection.send('control', 'contact-ready');
    });
    connection.addEventListener('phase', ({ detail }) => {
      if (detail.phase === 'idle' || detail.phase === 'failed') this.#setPairing('none');
    });
    connection.addEventListener('peer-message', ({ detail }) => {
      if (detail.channel !== 'control' || !detail.message.type.startsWith('contact-')) return;
      this.#onMessage(detail.message).catch((error) => {
        log.err(`Could not add the contact: ${error.message}`);
        this.#setPairing('possible');
      });
    });
  }

  /** The other person, as they call themselves. */
  get peerName() {
    return this.chat.remoteAlias ?? FALLBACK_NAME;
  }

  async refresh() {
    const result = await window.cc.contacts.list();
    if (!result.ok) throw new Error(result.error);
    this.list = result.contacts;
    this.dispatchEvent(new CustomEvent('list'));
  }

  /** ADD_CONTACT, or ACCEPT when the peer asked first. Only on a link this side has verified. */
  async add() {
    if (this.verification.state?.status !== 'verified') return;
    if (this.pairing === 'possible') {
      this.#ownNonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
      this.connection.send('control', 'contact-ask', { nonce: this.#ownNonce.toBase64() });
      this.#setPairing('asked');
      log.info(`Asked ${secret(this.peerName)} to add each other as contacts.`);
    } else if (this.pairing === 'incoming') {
      this.#ownNonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
      this.connection.send('control', 'contact-yes', { nonce: this.#ownNonce.toBase64() });
      this.#setPairing('saving');
    }
  }

  decline() {
    if (this.pairing !== 'incoming') return;
    this.connection.send('control', 'contact-no');
    this.#setPairing('possible');
  }

  /** @returns {Promise<string | null>} an error message, or null */
  async rename(id, name) {
    return this.#change(window.cc.contacts.rename(id, name));
  }

  async remove(id) {
    return this.#change(window.cc.contacts.remove(id));
  }

  async #change(request) {
    const result = await request;
    await this.refresh();
    return result.ok ? null : result.error;
  }

  async #onMessage({ type, nonce }) {
    switch (type) {
      case 'contact-ready':
        // Called with a contact's code: they are saved already.
        if (this.pairing === 'none' && !this.connection.contact) this.#setPairing('possible');
        break;
      case 'contact-ask':
        if (!['possible', 'asked'].includes(this.pairing) || !this.#takeNonce(nonce)) return;
        if (this.pairing === 'asked') {
          await this.#save(); // both pressed ADD_CONTACT at the same time: that is a yes from both
        } else {
          this.#setPairing('incoming');
          log.warn(`${secret(this.peerName)} wants to add you as a contact.`);
        }
        break;
      case 'contact-yes':
        if (this.pairing !== 'asked' || !this.#takeNonce(nonce)) return;
        await this.#save();
        this.connection.send('control', 'contact-saved');
        break;
      case 'contact-saved':
        if (this.pairing === 'saving') await this.#save();
        break;
      case 'contact-no':
        if (this.pairing !== 'asked') return;
        log.warn(`${secret(this.peerName)} declined to add you as a contact.`);
        this.#setPairing('possible');
        break;
      default:
        break;
    }
  }

  #takeNonce(text) {
    try {
      this.#peerNonce = Uint8Array.fromBase64(text);
    } catch {
      return false;
    }
    return this.#peerNonce.length === NONCE_BYTES;
  }

  async #save() {
    if (this.#saving) return;
    this.#saving = true;
    try {
      await this.#deriveAndSave();
    } finally {
      this.#saving = false;
    }
  }

  async #deriveAndSave() {
    const { pc } = this.connection.session;
    const name = this.peerName;
    const { key, side } = await deriveContactKey(this.#ownNonce, this.#peerNonce, [
      extractFingerprint(pc.currentLocalDescription?.sdp),
      extractFingerprint(pc.currentRemoteDescription?.sdp),
    ]);
    const result = await window.cc.contacts.add({ name, side, key });
    key.fill(0);
    if (!result.ok) throw new Error(result.error);
    this.#setPairing('none');
    log.ok(`${secret(result.contact.name)} is now a contact. Next time, call them from CONTACTS.`);
    await this.refresh();
  }

  #setPairing(state) {
    if (state === 'none' || state === 'possible') this.#ownNonce = this.#peerNonce = null;
    if (this.pairing === state) return;
    this.pairing = state;
    this.dispatchEvent(new CustomEvent('pairing', { detail: { state } }));
  }
}

/** Same key on both sides; `side` tells them apart (whose nonce sorts first). */
export async function deriveContactKey(ownNonce, peerNonce, fingerprints) {
  const own = ownNonce.toHex();
  const peer = peerNonce.toHex();
  if (own === peer) throw new Error('the peer sent back our own nonce.');
  if (fingerprints.includes(null)) throw new Error('DTLS fingerprint missing from SDP.');
  const text = (value) => new TextEncoder().encode(value);
  const material = await crypto.subtle.importKey('raw', text([own, peer].sort().join('\n')), 'HKDF', false, ['deriveBits']);
  const info = text([KEY_CONTEXT, ...[...fingerprints].sort()].join('\n'));
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, material, 256);
  return { key: new Uint8Array(bits), side: own < peer ? 'a' : 'b' };
}
