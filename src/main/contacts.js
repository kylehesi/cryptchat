'use strict';

// Saved contacts and the keys shared with them (ARCHITECTURE §6.1), encrypted at rest like the
// network settings (safeStorage, DPAPI on Windows). A key enters once, when a contact is added,
// and never leaves this process again: the page can only ask to seal or open a code with it.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { app, ipcMain, safeStorage } = require('electron');

const MAX_CONTACTS = 100;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_CODE_BYTES = 1024;
const NAME = /^[A-Z0-9_.-]{1,16}$/; // the alias rule (chat/chat.js)
const SIDES = ['a', 'b'];
// The author's side is authenticated too, so nobody can hand us our own code back as our contact's.
const context = (side) => Buffer.from(`cryptchat-contact-code-v1 ${side}`);

/** AES-256-GCM: iv | ciphertext | tag. */
function seal(contact, plain) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(contact.key, 'base64'), iv);
  cipher.setAAD(context(contact.side));
  return Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

/** Finds the contact whose key opens `sealed`. `own`: the code was made on this side. */
function open(contacts, sealed) {
  if (sealed.length <= IV_BYTES + TAG_BYTES || sealed.length > MAX_CODE_BYTES) return null;
  for (const contact of contacts) {
    for (const side of SIDES) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(contact.key, 'base64'), sealed.subarray(0, IV_BYTES));
        decipher.setAAD(context(side));
        decipher.setAuthTag(sealed.subarray(-TAG_BYTES));
        const plain = Buffer.concat([decipher.update(sealed.subarray(IV_BYTES, -TAG_BYTES)), decipher.final()]);
        return { contact, own: side === contact.side, plain };
      } catch {
        // not this key
      }
    }
  }
  return null;
}

function isContact(entry) {
  return typeof entry?.id === 'string' && NAME.test(entry.name) && SIDES.includes(entry.side) &&
    typeof entry.key === 'string' && Buffer.from(entry.key, 'base64').length === KEY_BYTES;
}

/** `name`, or `name-2`, `name-3`... if it is taken. */
function freeName(name, taken) {
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) {
    const candidate = `${name.slice(0, 16 - `-${n}`.length)}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

const contactsFile = () => path.join(app.getPath('userData'), 'contacts.bin');

function load() {
  let encrypted;
  try {
    encrypted = fs.readFileSync(contactsFile());
  } catch (error) {
    if (error.code === 'ENOENT') return []; // none saved yet
    throw error; // e.g. locked for a moment: never treat that as an empty list, saving would erase it
  }
  try {
    return JSON.parse(safeStorage.decryptString(encrypted)).contacts.filter(isContact);
  } catch {
    // Damaged, or copied from another Windows user: keep it aside, saving would overwrite it.
    fs.renameSync(contactsFile(), `${contactsFile()}.unreadable`);
    return [];
  }
}

function save(contacts) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('OS encryption is unavailable, so the contact was not saved.');
  const file = contactsFile();
  const temp = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temp, safeStorage.encryptString(JSON.stringify({ v: 1, contacts })));
  fs.renameSync(temp, file); // atomic replace: never a half-written file
}

function registerContacts({ isOwnOrigin }) {
  const publicList = () => load().map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));

  // Every handler: only our own page, and an error becomes { ok: false, error }.
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
    if (!isOwnOrigin(event.senderFrame?.url)) return { ok: false, error: 'Forbidden.' };
    try {
      return { ok: true, ...fn(...args) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  const find = (contacts, id) => {
    const contact = contacts.find((entry) => entry.id === id);
    if (!contact) throw new Error('This contact no longer exists.');
    return contact;
  };

  handle('contacts:list', () => ({ contacts: publicList() }));

  handle('contacts:add', (input) => {
    const contacts = load();
    if (contacts.length >= MAX_CONTACTS) throw new Error(`At most ${MAX_CONTACTS} contacts.`);
    const contact = { id: crypto.randomUUID(), name: input?.name, side: input?.side, key: Buffer.from(input?.key ?? []).toString('base64') };
    if (!isContact(contact)) throw new Error('Invalid contact.');
    contact.name = freeName(contact.name, new Set(contacts.map(({ name }) => name)));
    save([...contacts, contact]);
    return { contact: { id: contact.id, name: contact.name } };
  });

  handle('contacts:rename', (id, name) => {
    const contacts = load();
    const contact = find(contacts, id);
    if (typeof name !== 'string' || !NAME.test(name)) throw new Error('Use 1 to 16 characters: A-Z, 0-9, _ . -');
    if (contacts.some((entry) => entry !== contact && entry.name === name)) throw new Error('Another contact already has this name.');
    contact.name = name;
    save(contacts);
    return {};
  });

  handle('contacts:remove', (id) => {
    const contacts = load();
    const contact = find(contacts, id);
    save(contacts.filter((entry) => entry !== contact));
    return {};
  });

  handle('contacts:seal', (id, bytes) => {
    if (!(bytes instanceof Uint8Array) || bytes.length > MAX_CODE_BYTES) throw new Error('Invalid code.');
    return { sealed: new Uint8Array(seal(find(load(), id), bytes)) };
  });

  handle('contacts:open', (bytes) => {
    const opened = bytes instanceof Uint8Array ? open(load(), Buffer.from(bytes)) : null;
    if (!opened) return { contact: null };
    const { id, name } = opened.contact;
    return { contact: { id, name }, own: opened.own, bytes: new Uint8Array(opened.plain) };
  });
}

module.exports = { registerContacts, seal, open, freeName }; // the last three: exported for unit tests
