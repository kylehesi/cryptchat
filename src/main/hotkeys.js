'use strict';

// Hotkeys that also work while another program (a game, usually) is in front. ARCHITECTURE §13.1.
//
// Electron's globalShortcut is not enough: it reports presses but not releases, which push-to-talk
// needs, and it takes the key away from every other program. So we ask Windows whether a key is down
// (GetAsyncKeyState), many times a second, and only for the keys the user has set as hotkeys. No
// other key is ever looked at, nothing is stored, and with no hotkeys set nothing runs at all.
//
// This side only says "key N is down / up"; which keys make a hotkey is decided in the page
// (input/hotkey-matcher.js).

const { ipcMain } = require('electron');

const POLL_MS = 15;
const MAX_KEYS = 24;
const DOWN = 0x8000;
const FIRST = [0x11, 0x12, 0x10]; // Ctrl, Alt, Shift: reported before the key they modify

/** @type {((vk: number) => boolean) | null | undefined} undefined: not loaded yet, null: unavailable */
let isKeyDown;

function loadKeyReader() {
  if (process.platform !== 'win32') return null;
  try {
    const koffi = require('koffi');
    const getAsyncKeyState = koffi.load('user32.dll').func('short __stdcall GetAsyncKeyState(int vKey)');
    getAsyncKeyState(FIRST[0]);
    return (vk) => (getAsyncKeyState(vk) & DOWN) !== 0;
  } catch (error) {
    // Not installed, or blocked by Smart App Control: hotkeys then work in our own window only.
    console.warn(`Global hotkeys unavailable: ${error.message}`);
    return null;
  }
}

/** Tests replace the keyboard with a pretend one, so they never press a real key. */
function setKeyReader(reader) {
  isKeyDown = reader;
}

/** Watches a set of keys and reports their changes. A key that is already down counts once it is pressed again. */
class KeyWatcher {
  #keys;
  #down;

  constructor(keys, emit) {
    this.#keys = [...FIRST.filter((vk) => keys.includes(vk)), ...keys.filter((vk) => !FIRST.includes(vk))];
    this.#down = new Set(this.#keys.filter((vk) => isKeyDown(vk)));
    this.emit = emit;
  }

  poll() {
    for (const vk of this.#keys) {
      const down = isKeyDown(vk);
      if (down === this.#down.has(vk)) continue;
      if (down) this.#down.add(vk);
      else this.#down.delete(vk);
      this.emit({ vk, down });
    }
  }
}

function isValidKeyList(keys) {
  // 1 and 2 are the left and right mouse buttons: never a hotkey.
  return Array.isArray(keys) && keys.length <= MAX_KEYS && keys.every((vk) => Number.isInteger(vk) && vk > 2 && vk < 0xff);
}

function registerHotkeys({ isOwnOrigin }) {
  /** @type {Map<Electron.WebContents, KeyWatcher>} */
  const watchers = new Map();
  let timer = null;

  function update() {
    if (watchers.size && !timer) {
      timer = setInterval(() => {
        for (const watcher of watchers.values()) watcher.poll();
      }, POLL_MS);
    } else if (!watchers.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  // Replaces the watched keys. Returns whether hotkeys work outside our window.
  ipcMain.handle('hotkeys:watch', (event, keys) => {
    if (!isOwnOrigin(event.senderFrame?.url) || !isValidKeyList(keys)) return false;
    const contents = event.sender;
    if (isKeyDown === undefined) isKeyDown = loadKeyReader();

    const known = watchers.delete(contents);
    if (keys.length && isKeyDown) {
      watchers.set(contents, new KeyWatcher([...new Set(keys)], (change) => {
        if (!contents.isDestroyed()) contents.send('hotkeys:key', change);
      }));
      if (!known) {
        contents.once('destroyed', () => {
          watchers.delete(contents);
          update();
        });
      }
    }
    update();
    return Boolean(isKeyDown);
  });
}

module.exports = { registerHotkeys, setKeyReader };
