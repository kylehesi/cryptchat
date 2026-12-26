// Settings → HOTKEYS: choosing the keys, push-to-talk, and what each hotkey does.

import { log } from '../core/logger.js';
import { HOTKEY_IDS } from '../input/hotkeys.js';
import { ALT, CTRL, isModifier, keyName, MOUSE_KEYS, SHIFT } from '../input/keys.js';
import { setLabel, toPlain } from './labels.js';

/** Terminal names; labels.js has the plain ones. */
const ACTIONS = { talk: 'PUSH_TO_TALK', mic: 'TOGGLE_MIC', deafen: 'DEAFEN', camera: 'TOGGLE_CAM', panic: 'PANIC_KEY' };
const ESCAPE = 27;
const WINDOWS_KEYS = [91, 92];

export function mountHotkeys({ hotkeys, voice, panic, els }) {
  const { container, modeSelect, delayRow, delaySelect, status, cameraButton, dialog } = els;

  // --- what they do ----------------------------------------------------------------------

  hotkeys.addEventListener('press', ({ detail }) => {
    switch (detail.id) {
      case 'talk': voice.setTalking(true); break;
      case 'mic': voice.toggleMic(); break;
      case 'deafen': voice.toggleDeafen(); break;
      case 'camera': cameraButton.click(); break; // does nothing while there is no call, like the button
      case 'panic': panic.toggle(); break;
    }
  });
  hotkeys.addEventListener('release', ({ detail }) => {
    if (detail.id === 'talk') voice.setTalking(false);
  });

  // --- choosing a key --------------------------------------------------------------------

  const rows = {};
  for (const id of HOTKEY_IDS) {
    const row = container.querySelector(`[data-hotkey="${id}"]`);
    rows[id] = { key: row.querySelector('.hotkey-key'), clear: row.querySelector('.hotkey-clear') };
    rows[id].key.addEventListener('click', () => choose(id));
    rows[id].clear.addEventListener('click', () => {
      if (id === 'talk' && voice.talkMode === 'push') {
        // Never open the mic behind the user's back: open mode, but muted.
        voice.setTalkMode('open');
        if (voice.micOn) voice.toggleMic();
        setStatus('PUSH_TO_TALK is off, so your mic is muted. TOGGLE_MIC turns it on.', 'Push to talk is off, so your microphone is muted. Unmute turns it on.');
      } else {
        setStatus('');
      }
      hotkeys.set(id, null);
      log.info(`HOTKEY ${ACTIONS[id]}: OFF`);
    });
  }

  let stopRecording = null;

  /** Waits for a key and sets it. @returns {Promise<boolean>} whether `id` has a new key */
  async function choose(id) {
    stopRecording?.();
    setStatus('');
    const { key } = rows[id];
    key.classList.add('is-recording');
    setLabel(key, 'PRESS A KEY... (ESC)', 'Press a key... (Esc)');
    const result = await record((text) => setLabel(key, `${text.toUpperCase()} + ...`, `${text} + ...`));
    key.classList.remove('is-recording');

    const user = result?.keys && hotkeys.usedBy(result.keys);
    if (result?.error) {
      setStatus(...result.error);
    } else if (user && user !== id) {
      setStatus(`Already used for ${ACTIONS[user]}. Choose another one.`, `Already used for "${toPlain(ACTIONS[user])}". Choose another one.`);
    } else if (result) {
      await hotkeys.set(id, result);
      log.info(`HOTKEY ${ACTIONS[id]}: ${hotkeys.describe(id).toUpperCase()}`);
      if (id === 'talk' && voice.talkMode === 'open' && modeSelect.value === 'open') {
        setStatus('Key set. Choose PUSH_TO_TALK in TALK_MODE to use it.', 'Key set. Choose "Push to talk" above to use it.');
      }
      return true;
    }
    render();
    return false;
  }

  /** Resolves with { keys, name }, { error } or null (Esc, a click elsewhere, the window lost focus). */
  function record(onPartial) {
    return new Promise((resolve) => {
      const listeners = new AbortController();
      const options = { capture: true, signal: listeners.signal };
      hotkeys.pause(true);

      const finish = (result) => {
        listeners.abort();
        stopRecording = null;
        hotkeys.pause(false);
        resolve(result);
      };
      stopRecording = () => finish(null);

      const modifiers = (event) => [event.ctrlKey && CTRL, event.altKey && ALT, event.shiftKey && SHIFT].filter(Boolean);
      let last = []; // modifiers held a moment ago: letting go of them alone makes them the hotkey

      window.addEventListener('keydown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const vk = event.keyCode;
        if (event.repeat || !vk || vk === 229) return; // 229: an input method is composing
        // Still down when we finish: its release must not press the button we came from.
        if (!isModifier(vk)) window.addEventListener('keyup', (up) => up.preventDefault(), { capture: true, once: true });
        if (vk === ESCAPE) finish(null);
        else if (event.metaKey || WINDOWS_KEYS.includes(vk)) finish({ error: ['Windows keeps combinations with the Windows key for itself. Choose another one.'] });
        else if (isModifier(vk)) onPartial(modifierText(last = modifiers(event)));
        else finish({ keys: [...modifiers(event), vk], name: keyName(vk, event.key) });
      }, options);

      window.addEventListener('keyup', (event) => {
        event.preventDefault();
        if (isModifier(event.keyCode) && last.length) finish({ keys: last, name: '' });
      }, options);

      window.addEventListener('mousedown', (event) => {
        if (event.button in MOUSE_KEYS) {
          event.preventDefault();
          const vk = MOUSE_KEYS[event.button];
          finish({ keys: [...modifiers(event), vk], name: keyName(vk) });
        } else {
          finish(null);
        }
      }, options);

      window.addEventListener('blur', () => finish(null), options);
    });
  }

  const modifierText = (keys) => keys.map((vk) => ({ [CTRL]: 'Ctrl', [ALT]: 'Alt', [SHIFT]: 'Shift' })[vk]).join(' + ');

  dialog.addEventListener('close', () => {
    stopRecording?.();
    setStatus('');
  });

  // --- push-to-talk ------------------------------------------------------------------------

  modeSelect.addEventListener('change', async () => {
    // Push-to-talk without a key would be a mic that never opens: ask for the key right away.
    const wanted = modeSelect.value;
    if (wanted === 'push' && !hotkeys.keys.talk && !(await choose('talk'))) {
      render();
      return;
    }
    voice.setTalkMode(wanted);
    log.info(`TALK_MODE: ${wanted === 'push' ? `PUSH_TO_TALK (${hotkeys.describe('talk').toUpperCase()})` : 'OPEN_MIC'}`);
    render();
  });
  delaySelect.addEventListener('change', () => voice.setReleaseDelay(Number(delaySelect.value)));

  // --- drawing -----------------------------------------------------------------------------

  function setStatus(text, plain) {
    if (plain) setLabel(status, text, plain);
    else setLabel(status, text);
  }

  function render() {
    for (const id of HOTKEY_IDS) {
      const { key, clear } = rows[id];
      if (key.classList.contains('is-recording')) continue;
      const text = hotkeys.describe(id);
      if (text) setLabel(key, text.toUpperCase(), text);
      else setLabel(key, 'NOT SET');
      key.classList.toggle('is-empty', !text);
      clear.disabled = !text;
    }
    modeSelect.value = voice.talkMode;
    delaySelect.value = String(voice.releaseDelay);
    delayRow.hidden = voice.talkMode !== 'push';
    els.globalNote.hidden = hotkeys.global === false;
    els.localNote.hidden = hotkeys.global !== false;
  }

  // Damaged settings (push-to-talk, but no key): safe side, open mode and muted.
  if (voice.talkMode === 'push' && !hotkeys.keys.talk) {
    voice.setTalkMode('open');
    if (voice.micOn) voice.toggleMic();
  }

  hotkeys.addEventListener('change', render);
  voice.addEventListener('talk-mode', render);
  render();
}
