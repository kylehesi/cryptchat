// TOGGLE_CAM, the camera pictures on the two peer cards, and the CAMERA settings.
//
// <html data-camera="on"> while any camera is on: the cards then grow (large while nobody shares a
// screen, thumbnails next to a shared screen; see components.css and stage.css).

import { log } from '../core/logger.js';
import { describeCameraError } from '../media/device-errors.js';
import { fillSelect } from './av-panel.js';
import { setLabel } from './labels.js';
import { formatKbps } from './screen-panel.js';

export function mountCameraPanel({ camera, screenShare, els }) {
  const { button, localCard, remoteCard, fullButton, sourceSelect, qualitySelect } = els;
  const localVideo = localCard.querySelector('.peer-video');
  const remoteVideo = remoteCard.querySelector('.peer-video');
  const localStats = localCard.querySelector('.peer-video-stats');
  const remoteStats = remoteCard.querySelector('.peer-video-stats');

  // --- on / off --------------------------------------------------------------------------

  let opening = false;

  button.addEventListener('click', async () => {
    if (camera.local) {
      await camera.stop();
      return;
    }
    opening = true;
    renderButton();
    try {
      await camera.start();
    } catch (error) {
      log.err(`Camera unavailable: ${describeCameraError(error)}.`);
    } finally {
      opening = false;
      renderButton();
    }
  });

  function renderButton() {
    button.disabled = !camera.available || opening;
    button.classList.toggle('is-live', Boolean(camera.local));
    setLabel(button, 'TOGGLE_CAM', camera.local ? 'Stop camera' : 'Camera');
    button.title = camera.local ? 'Turn your camera off' : 'Turn your camera on';
  }

  camera.addEventListener('available', renderButton);

  // --- pictures --------------------------------------------------------------------------

  camera.addEventListener('local', ({ detail }) => {
    show(localCard, localVideo, detail?.track ?? null);
    renderButton();
  });

  camera.addEventListener('remote', ({ detail }) => {
    show(remoteCard, remoteVideo, detail.active ? detail.videoTrack : null);
    if (!detail.active && document.fullscreenElement === remoteCard) document.exitFullscreen().catch(() => {});
    renderFull();
  });

  function show(card, video, track) {
    video.srcObject = track ? new MediaStream([track]) : null;
    if (track) video.play().catch(() => {});
    video.hidden = !track;
    card.classList.toggle('has-video', Boolean(track));
    document.documentElement.dataset.camera = camera.local || camera.remote.active ? 'on' : 'off';
  }

  camera.addEventListener('local-stats', ({ detail }) => {
    localStats.hidden = !detail;
    if (!detail) return;
    const limit = detail.limit !== 'none' ? ` · LIMIT: ${detail.limit.toUpperCase()}` : '';
    localStats.textContent = `TX ${detail.codec} ${detail.width}×${detail.height}@${detail.fps} · ${formatKbps(detail.kbps)}${limit}`;
  });
  camera.addEventListener('remote-stats', ({ detail }) => {
    remoteStats.hidden = !detail;
    if (!detail) return;
    remoteStats.textContent = `RX ${detail.codec} ${detail.width}×${detail.height}@${detail.fps} · ${formatKbps(detail.kbps)} · LOSS ${detail.lossPct.toFixed(1)}%`;
  });

  // --- [FULL]: the shared screen if there is one (screen-panel.js), else the peer's camera -----

  let peerSharing = false;
  screenShare.addEventListener('remote', ({ detail }) => {
    peerSharing = detail.active;
    renderFull();
  });
  fullButton.addEventListener('click', () => {
    if (!peerSharing) toggleFullscreen();
  });
  remoteVideo.addEventListener('dblclick', toggleFullscreen);

  function renderFull() {
    fullButton.disabled = !peerSharing && !camera.remote.active;
  }

  async function toggleFullscreen() {
    if (!camera.remote.active) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await remoteCard.requestFullscreen();
    } catch (error) {
      log.err(`Fullscreen failed: ${error.message}`);
    }
  }

  // --- settings --------------------------------------------------------------------------

  camera.addEventListener('devices', () => fillSelect(sourceSelect, camera.devices, camera.deviceId));
  sourceSelect.addEventListener('change', () => camera.setDevice(sourceSelect.value).catch((error) => {
    log.err(`Could not switch camera: ${describeCameraError(error)}. Keeping the previous one.`);
  }));

  qualitySelect.value = camera.quality;
  qualitySelect.addEventListener('change', async () => {
    await camera.setQuality(qualitySelect.value);
    log.info(`Camera quality: up to ${camera.quality}.`);
  });

  document.documentElement.dataset.camera = 'off';
  renderButton();
}
