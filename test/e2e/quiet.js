'use strict';

// Keeps the tests out of the way of whoever is using this PC: windows open outside the screen,
// never take the focus, stay out of the taskbar and make no sound, and the clipboard is a private
// one. Without this, every test file would pop up in front of what you are typing in.
//
// Tests that need the real thing (focus, floating windows, screen capture) are marked
// { visible: true }: they are skipped unless run with --visible (CI always runs them).

const { app, BrowserWindow, clipboard, screen } = require('electron');

function keepQuiet() {
  // Chromium pauses windows nobody can see: these must keep running.
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

  BrowserWindow.prototype.show = function show() {
    const right = Math.max(...screen.getAllDisplays().map(({ bounds }) => bounds.x + bounds.width));
    this.setPosition(right + 200, 0);
    this.showInactive();
  };
  BrowserWindow.prototype.restore = BrowserWindow.prototype.showInactive; // un-minimizes, without the focus
  BrowserWindow.prototype.focus = () => {};
  BrowserWindow.prototype.moveTop = () => {};
  BrowserWindow.prototype.flashFrame = () => {};
  app.on('browser-window-created', (event, win) => {
    win.setSkipTaskbar(true);
    win.webContents.setAudioMuted(true);
  });

  let copied = '';
  clipboard.writeText = async (text) => { copied = String(text); };
  clipboard.readText = async () => copied;
}

module.exports = { keepQuiet };
