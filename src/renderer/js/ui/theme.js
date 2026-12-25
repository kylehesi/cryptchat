// APPEARANCE settings: the theme, and what STAGE does when the peer starts sharing a screen.
//
// A theme is data-theme on <html> (styles/stage.css) plus the wording (ui/labels.js).
// TERMINAL is the default; theme-boot.js applies the saved one before the first paint.

import { log } from '../core/logger.js';
import { usePlainLabels } from './labels.js';

const STORAGE_KEY = 'cc.appearance';
const THEMES = ['terminal', 'stage'];
/** here = in the window, window = floating window (PiP), hidden = only a line that says so. */
const SHARED_SCREEN_MODES = ['here', 'window', 'hidden'];

export class Theme extends EventTarget {
  constructor() {
    super();
    const stored = load();
    this.name = pick(THEMES, stored.theme);
    this.sharedScreen = pick(SHARED_SCREEN_MODES, stored.sharedScreen);
    this.#apply();
  }

  get isStage() {
    return this.name === 'stage';
  }

  set(name) {
    this.name = pick(THEMES, name);
    this.#apply();
    this.#save();
    this.dispatchEvent(new CustomEvent('change', { detail: { name: this.name } }));
  }

  setSharedScreen(mode) {
    this.sharedScreen = pick(SHARED_SCREEN_MODES, mode);
    this.#save();
  }

  #apply() {
    document.documentElement.dataset.theme = this.name;
    usePlainLabels(this.isStage);
  }

  #save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: this.name, sharedScreen: this.sharedScreen }));
    } catch {
      // per-device convenience only
    }
  }
}

/** APPEARANCE group of the settings dialog. The shared-screen choice exists only in STAGE. */
export function mountAppearanceSettings({ theme, themeSelect, sharedScreenRow, sharedScreenSelect }) {
  const render = () => {
    themeSelect.value = theme.name;
    sharedScreenSelect.value = theme.sharedScreen;
    sharedScreenRow.hidden = !theme.isStage;
  };
  themeSelect.addEventListener('change', () => {
    theme.set(themeSelect.value);
    render();
    log.info(`THEME: ${theme.name.toUpperCase()}`);
  });
  sharedScreenSelect.addEventListener('change', () => theme.setSharedScreen(sharedScreenSelect.value));
  render();
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

function pick(allowed, value) {
  return allowed.includes(value) ? value : allowed[0];
}
