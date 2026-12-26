// Key names and key sets. Keys are Windows virtual-key codes: KeyboardEvent.keyCode in Chromium on
// Windows, and what the main process asks Windows about. Mouse buttons have codes too.
// Pure functions: no DOM, no state.

export const CTRL = 17;
export const ALT = 18;
export const SHIFT = 16;
const MODIFIERS = [CTRL, ALT, SHIFT]; // in the order they are written
const MODIFIER_NAMES = { [CTRL]: 'Ctrl', [ALT]: 'Alt', [SHIFT]: 'Shift' };

/** MouseEvent.button → key code. The left and right buttons are not usable as hotkeys. */
export const MOUSE_KEYS = { 1: 4, 3: 5, 4: 6 };

const NAMES = {
  4: 'Mouse 3', 5: 'Mouse 4', 6: 'Mouse 5',
  8: 'Backspace', 9: 'Tab', 13: 'Enter', 19: 'Pause', 20: 'Caps Lock', 32: 'Space',
  33: 'Page Up', 34: 'Page Down', 35: 'End', 36: 'Home', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down',
  45: 'Insert', 46: 'Delete', 93: 'Menu', 106: 'Num *', 107: 'Num +', 109: 'Num -', 110: 'Num .', 111: 'Num /',
  144: 'Num Lock', 145: 'Scroll Lock',
  173: 'Volume Mute', 174: 'Volume Down', 175: 'Volume Up', 176: 'Next Track', 177: 'Previous Track', 178: 'Stop', 179: 'Play/Pause',
};

const between = (vk, first, last) => vk >= first && vk <= last;

export const isModifier = (vk) => MODIFIERS.includes(vk);

/**
 * Name of a key. Letters, digits and named keys come from the code; the rest (Ğ, Ş, -, ...) depend on
 * the keyboard layout, so `typed` is what the key wrote.
 */
export function keyName(vk, typed = '') {
  if (between(vk, 48, 57) || between(vk, 65, 90)) return String.fromCharCode(vk);
  if (between(vk, 96, 105)) return `Num ${vk - 96}`;
  if (between(vk, 112, 135)) return `F${vk - 111}`;
  if (vk in NAMES) return NAMES[vk];
  if (typed === 'i') return 'İ'; // Turkish layout: the other i key, next to I
  return typed.length === 1 ? typed.toUpperCase() : `Key ${vk}`;
}

/** Modifiers first, in a fixed order, then the main key: equal combinations are equal arrays. */
export function sortKeys(keys) {
  return [...MODIFIERS.filter((vk) => keys.includes(vk)), ...keys.filter((vk) => !isModifier(vk))];
}

/** "Ctrl + Shift + M". `name` is the main key's name. */
export function describeKeys(keys, name) {
  return [...keys.filter(isModifier).map((vk) => MODIFIER_NAMES[vk]), ...(keys.every(isModifier) ? [] : [name])].join(' + ');
}

/** Whether pressing it in a text field would write or edit something. Such hotkeys wait while you type. */
export function isTypingCombo(keys) {
  const main = keys.find((vk) => !isModifier(vk));
  if (main === undefined) return false; // Ctrl, Alt or Shift alone
  if (between(main, 112, 135) || between(main, 4, 6) || between(main, 166, 183) || [19, 144, 145].includes(main)) return false;
  return keys.includes(CTRL) === keys.includes(ALT); // neither, or both: AltGr types too
}
