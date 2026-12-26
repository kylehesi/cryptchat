'use strict';

// "Really close?" while a call is running. The page says when to ask (guard-close) and shows the
// question (ui/close-guard.js); this side only holds the window open meanwhile.
//
// The window can always be closed: a second try while the question is open goes through, so a page that
// hangs or crashed never locks the user in. Windows shutting down is not held up either.

const { BrowserWindow, ipcMain } = require('electron');

const DOUBLE_CLICK_MS = 1000; // a double click on X is one try

/** Windows that ask first → when they last asked (0 = no question open). @type {WeakMap<Electron.BrowserWindow, number>} */
const guarded = new WeakMap();

function guardWindow(win) {
  // The page says goodbye to the peer while it closes. If it hangs, Electron would leave the window open.
  const letGo = () => win.once('unresponsive', () => win.destroy());

  win.on('close', (event) => {
    const askedAt = guarded.get(win);
    const now = Date.now();
    if (askedAt === undefined || (askedAt && now - askedAt > DOUBLE_CLICK_MS)) {
      letGo();
      return;
    }
    event.preventDefault();
    if (askedAt) return;
    guarded.set(win, now);
    win.webContents.send('window:close-requested');
  });
  win.on('session-end', () => guarded.delete(win));
  win.webContents.on('render-process-gone', () => guarded.delete(win));
}

function registerCloseGuard({ isOwnOrigin }) {
  const ownWindow = (event) => (isOwnOrigin(event.senderFrame?.url) ? BrowserWindow.fromWebContents(event.sender) : null);

  ipcMain.handle('window:guard-close', (event, on) => {
    const win = ownWindow(event);
    if (!win) return;
    if (on === true) guarded.set(win, 0);
    else guarded.delete(win);
  });

  // Not from inside the handler: the reply would have no page left to go to.
  ipcMain.handle('window:close', (event) => {
    const win = ownWindow(event);
    if (!win) return;
    guarded.delete(win);
    setImmediate(() => {
      if (!win.isDestroyed()) win.close();
    });
  });
}

module.exports = { guardWindow, registerCloseGuard };
