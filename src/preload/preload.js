'use strict';

// The only bridge between the page and Electron. Keep this API small and explicit:
// never expose ipcRenderer, require, or anything Node-shaped to the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cc', {
  dev: process.argv.includes('--cc-dev'),
  /** App version from package.json (passed in by the main process). */
  version: process.argv.find((arg) => arg.startsWith('--cc-version='))?.slice('--cc-version='.length) ?? '?',
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  clipboard: {
    /** @returns {Promise<boolean>} */
    writeText: (text) => ipcRenderer.invoke('clipboard:write', text),
  },
  settings: {
    /** @returns {Promise<{ config: object, defaults: object }>} */
    getNetwork: () => ipcRenderer.invoke('settings:get-network'),
    /** Validated and encrypted by the main process. @returns {Promise<{ ok: boolean, config?: object, errors: string[] }>} */
    setNetwork: (config) => ipcRenderer.invoke('settings:set-network', config),
  },
  contacts: {
    // All return { ok, error?, ... }. The shared keys stay in the main process: add() is the only
    // way in, and nothing returns one.
    list: () => ipcRenderer.invoke('contacts:list'),
    add: (contact) => ipcRenderer.invoke('contacts:add', contact),
    rename: (id, name) => ipcRenderer.invoke('contacts:rename', id, name),
    remove: (id) => ipcRenderer.invoke('contacts:remove', id),
    seal: (id, bytes) => ipcRenderer.invoke('contacts:seal', id, bytes),
    open: (bytes) => ipcRenderer.invoke('contacts:open', bytes),
  },
  turn: {
    /** Short-lived Cloudflare TURN credentials. @returns {Promise<{ ok: boolean, iceServers?: RTCIceServer[], error?: string }>} */
    cloudflare: (keyId, apiToken) => ipcRenderer.invoke('turn:cloudflare', keyId, apiToken),
  },
  hotkeys: {
    /** Reports these keys (virtual-key codes, nothing else) even while another program is in front.
     *  @returns {Promise<boolean>} false: not possible here, use the window's own key events */
    watch: (keys) => ipcRenderer.invoke('hotkeys:watch', keys),
    /** @param {(change: { vk: number, down: boolean }) => void} callback */
    onKey: (callback) => {
      ipcRenderer.on('hotkeys:key', (event, { vk, down }) => callback({ vk, down }));
    },
  },
  window: {
    /** Hides the window, taskbar button included (unless keepInTaskbar). */
    hide: ({ keepInTaskbar = false } = {}) => ipcRenderer.invoke('window:hide', keepInTaskbar === true),
    show: () => ipcRenderer.invoke('window:show'),
    /** While on, closing the window calls onCloseRequested() instead. Calling it again re-arms it. */
    guardClose: (on) => ipcRenderer.invoke('window:guard-close', on === true),
    /** @param {() => void} callback */
    onCloseRequested: (callback) => {
      ipcRenderer.on('window:close-requested', () => callback());
    },
    /** Closes the window without asking. */
    close: () => ipcRenderer.invoke('window:close'),
    /** Flashes the taskbar button until the window is focused (no-op if it already is). */
    flash: () => ipcRenderer.invoke('window:flash'),
    /** Opens the peer's shared screen as a floating window without a click. @returns {Promise<boolean>} */
    openPip: () => ipcRenderer.invoke('window:open-pip'),
  },
  files: {
    // Receiving side: the main process owns the disk. All return { ok, error? , ... }.
    open: (id, name, size) => ipcRenderer.invoke('file:open', id, name, size),
    write: (id, chunk) => ipcRenderer.invoke('file:write', id, chunk),
    close: (id) => ipcRenderer.invoke('file:close', id),
    abort: (id) => ipcRenderer.invoke('file:abort', id),
    reveal: (id) => ipcRenderer.invoke('file:reveal', id),
  },
  capture: {
    /** @returns {Promise<{ id: string, name: string, kind: 'screen' | 'window', thumbnail: string | null }[]>} */
    listSources: () => ipcRenderer.invoke('capture:list-sources'),
    /** Arms the next getDisplayMedia() call with this source. @returns {Promise<boolean>} */
    select: (id, withAudio) => ipcRenderer.invoke('capture:select', id, withAudio),
  },
});
