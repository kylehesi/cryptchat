// Closing the window during a call asks first (src/main/close-guard.js holds the window open).
// Not while the panic key is active: whoever hid the window does not want a question to pop up.

import { log } from '../core/logger.js';

const STORAGE_KEY = 'cc.ask-close';
const RUNNING = new Set(['waiting', 'opening', 'active', 'finishing']);

export function mountCloseGuard({ connection, transfers, panic, els }) {
  const { dialog, fileNote, stayButton, leaveButton, check } = els;
  let enabled = load();

  const inCall = () => connection.phase === 'connected' || connection.phase === 'reconnecting';
  const arm = () => window.cc.window.guardClose(enabled && inCall());

  connection.addEventListener('phase', () => {
    if (dialog.open && !inCall()) dialog.close(); // the call ended by itself: nothing left to ask
    else if (!dialog.open) arm();
  });

  window.cc.window.onCloseRequested(async () => {
    if (panic.active || !inCall()) {
      window.cc.window.close();
      return;
    }
    fileNote.hidden = ![...transfers.transfers.values()].some((transfer) => RUNNING.has(transfer.status));
    if (!dialog.open) dialog.showModal();
    stayButton.focus();
    await window.cc.window.show(); // closed from the taskbar while minimized
  });

  stayButton.addEventListener('click', () => dialog.close());
  leaveButton.addEventListener('click', () => window.cc.window.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', arm); // also Esc: ask again next time

  check.checked = enabled;
  check.addEventListener('change', () => {
    enabled = check.checked;
    try {
      localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // per-device convenience only
    }
    log.info(`ASK_BEFORE_CLOSING: ${enabled ? 'ON' : 'OFF'}`);
    arm();
  });
  arm();
}

function load() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}
