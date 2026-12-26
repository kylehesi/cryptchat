// Hotkeys: which keys are set, where their presses come from, and what they mean.
//
// With global hotkeys the main process reports the keys (src/main/hotkeys.js) and they work in any
// window. Without them (koffi missing or blocked) this window's own key events are used instead.
//
// Events (CustomEvent.detail):
//   'press'    { id }   a hotkey went down
//   'release'  { id }   and up again (push-to-talk)
//   'change'            the keys, or where they work, changed

import { HotkeyMatcher } from './hotkey-matcher.js';
import { describeKeys, isTypingCombo, MOUSE_KEYS, sortKeys } from './keys.js';

const STORAGE_KEY = 'cc.hotkeys';
export const HOTKEY_IDS = ['talk', 'mic', 'deafen', 'camera', 'panic'];

export class Hotkeys extends EventTarget {
  /** @type {Record<string, { keys: number[], name: string } | null>} nothing is set until the user does */
  keys = Object.fromEntries(HOTKEY_IDS.map((id) => [id, null]));
  /** Do they work while another program is in front? null = not known yet. @type {boolean | null} */
  global = null;

  #matcher = new HotkeyMatcher();
  #paused = false;

  constructor() {
    super();
    const saved = load();
    for (const id of HOTKEY_IDS) {
      if (isValid(saved[id])) this.keys[id] = { keys: sortKeys(saved[id].keys), name: saved[id].name };
    }
    window.cc.hotkeys.onKey(({ vk, down }) => {
      if (this.global) this.#key(vk, down);
    });
    this.#listenInWindow();
    this.#apply();
  }

  /** "Ctrl + Shift + M", or '' when not set. */
  describe(id) {
    const hotkey = this.keys[id];
    return hotkey ? describeKeys(hotkey.keys, hotkey.name) : '';
  }

  /** The action that already uses exactly these keys, if any. */
  usedBy(keys) {
    return HOTKEY_IDS.find((id) => this.keys[id] && String(this.keys[id].keys) === String(sortKeys(keys))) ?? null;
  }

  /** @param {{ keys: number[], name: string } | null} hotkey null = none */
  set(id, hotkey) {
    this.keys[id] = hotkey && { keys: sortKeys(hotkey.keys), name: hotkey.name };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.keys));
    } catch {
      // per-device convenience only
    }
    return this.#apply();
  }

  /** Is one of them a key that also writes text (V, Shift + M)? It cannot work in a text field. */
  get writesText() {
    return HOTKEY_IDS.some((id) => this.keys[id] && isTypingCombo(this.keys[id].keys));
  }

  /** While the user is choosing a new key, pressing one must not trigger anything. */
  pause(paused) {
    this.#paused = paused;
    if (paused) this.#emit(this.#matcher.releaseAll());
  }

  async #apply() {
    const active = HOTKEY_IDS.filter((id) => this.keys[id]).map((id) => ({ id, keys: this.keys[id].keys }));
    this.#emit(this.#matcher.set(active));
    this.global = await window.cc.hotkeys.watch([...new Set(active.flatMap((hotkey) => hotkey.keys))]).catch(() => false);
    this.dispatchEvent(new CustomEvent('change'));
  }

  #key(vk, down) {
    if (!this.#paused) this.#emit(this.#matcher.key(vk, down));
  }

  #emit(changes) {
    for (const { id, down } of changes) {
      // Writing a message with the letter that is also your hotkey: the letter wins.
      if (down && isTyping() && isTypingCombo(this.keys[id].keys)) continue;
      this.dispatchEvent(new CustomEvent(down ? 'press' : 'release', { detail: { id } }));
    }
  }

  #listenInWindow() {
    const onKey = (vk, down, event) => {
      if (this.#paused) return;
      // A hotkey must not also press the focused button or scroll the page.
      const ours = HOTKEY_IDS.some((id) => this.keys[id]?.keys.at(-1) === vk && this.keys[id].keys.every((key) => key === vk || isModifierDown(event, key)));
      if (ours && !isTyping()) event.preventDefault();
      if (this.global === false && !event.repeat) this.#key(vk, down);
    };
    window.addEventListener('keydown', (event) => onKey(event.keyCode, true, event), { capture: true });
    window.addEventListener('keyup', (event) => onKey(event.keyCode, false, event), { capture: true });
    for (const [type, down] of [['mousedown', true], ['mouseup', false]]) {
      window.addEventListener(type, (event) => {
        if (event.button in MOUSE_KEYS) onKey(MOUSE_KEYS[event.button], down, event);
      }, { capture: true });
    }
    // Without global hotkeys a release outside the window is never seen: let go of everything.
    window.addEventListener('blur', () => {
      if (this.global === false) this.#emit(this.#matcher.releaseAll());
    });
  }
}

const isModifierDown = (event, vk) => ({ 16: event.shiftKey, 17: event.ctrlKey, 18: event.altKey })[vk] ?? false;

function isTyping() {
  if (!document.hasFocus()) return false;
  const element = document.activeElement;
  if (element?.readOnly) return false; // our own code, selected for copying
  return element?.tagName === 'TEXTAREA' || (element?.tagName === 'INPUT' && ['text', 'password'].includes(element.type));
}

function isValid(hotkey) {
  return Array.isArray(hotkey?.keys) && hotkey.keys.length > 0 && hotkey.keys.length <= 4
    && hotkey.keys.every((vk) => Number.isInteger(vk) && vk > 2 && vk < 0xff)
    && typeof hotkey.name === 'string' && hotkey.name.length <= 20;
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}
