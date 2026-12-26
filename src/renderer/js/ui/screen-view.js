// STAGE theme: where the peer's shared screen goes. The terminal look has a fixed screen area and
// ignores all of this (its CSS never shows the strips).
//
//   here     the picture takes the large area, the chat moves aside   (<html data-screen="here">)
//   window   floating window (PiP); the main window keeps the conversation layout
//   hidden   conversation layout, one line says that the peer is sharing
//
// APPEARANCE settings choose what happens when a share starts; the buttons change it any time.

import { log } from '../core/logger.js';
import { formatKbps } from './screen-panel.js';

export function mountScreenView({ screenShare, chat, theme, panic, els }) {
  const { video, remoteStrip, remoteText, showButton, windowButton, hideButton, localStrip, localText, localStats } = els;

  let sharing = false;
  let mode = 'here';

  screenShare.addEventListener('remote', ({ detail }) => {
    if (detail.active === sharing) return; // same share, e.g. the peer switched windows
    sharing = detail.active;
    // Until the floating window is really open the share counts as hidden: the layout moves once.
    if (sharing) mode = theme.isStage && theme.sharedScreen !== 'here' ? 'hidden' : 'here';
    render();
    if (sharing && theme.isStage && theme.sharedScreen === 'window') openWindow();
  });

  showButton.addEventListener('click', () => {
    setMode('here');
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  });
  hideButton.addEventListener('click', () => setMode('hidden'));
  windowButton.addEventListener('click', openWindow);

  // Also covers [ PIP ] and closing the floating window with its own buttons.
  video.addEventListener('enterpictureinpicture', () => setMode('window'));
  video.addEventListener('leavepictureinpicture', () => {
    if (mode === 'window') setMode(theme.isStage && theme.sharedScreen !== 'here' ? 'hidden' : 'here');
  });

  chat.addEventListener('remote-alias', render);
  theme.addEventListener('change', render);

  screenShare.addEventListener('local', ({ detail }) => {
    localStrip.hidden = !detail;
    localText.textContent = detail ? `You are sharing ${detail.name}` : '';
    localStats.textContent = '';
  });
  screenShare.addEventListener('local-stats', ({ detail }) => {
    localStats.textContent = detail && screenShare.local
      ? `${detail.width}×${detail.height} · ${detail.fps} fps · ${formatKbps(detail.kbps)}`
      : '';
  });

  function setMode(next) {
    mode = next;
    render();
  }

  function render() {
    document.documentElement.dataset.screen = sharing && mode === 'here' ? 'here' : 'none';
    remoteStrip.hidden = !sharing || mode === 'here';
    const name = chat.remoteAlias || 'Your friend';
    remoteText.textContent = mode === 'window' ? `${name}'s screen is open in its own window` : `${name} is sharing their screen`;
    showButton.textContent = mode === 'window' ? 'Bring it back' : 'Show here';
    windowButton.hidden = mode === 'window';
  }

  // A page may open PiP only right after a click. A share starts without one, so the main process
  // makes the call for us (window:open-pip).
  async function openWindow() {
    if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
      await new Promise((resolve) => video.addEventListener('loadedmetadata', resolve, { once: true }));
    }
    if (!sharing || panic.active) return; // ended while we waited, or nothing may show up now
    const opened = await window.cc.window.openPip().catch(() => false);
    if (!opened && sharing) log.warn('Could not open the shared screen in its own window. Use Show here instead.');
  }

  render();
}
