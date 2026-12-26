// Settings → VOICE_VIDEO → MICROPHONE: choosing the mic, input volume, voice gate and the mic test.

import { log } from '../core/logger.js';
import { describeMicError } from '../media/device-errors.js';
import { GATE_RANGE } from '../media/microphone.js';
import { fillSelect } from './av-panel.js';
import { setLabel } from './labels.js';

export function mountMicSettings({ microphone, micTest, voice, els }) {
  const { dialog, tabs, sourceSelect, testButton, meter, volumeInput, volumeValue, gateCheck, gateRow, gateInput, gateValue, gateNote, status } = els;
  const [low, high] = GATE_RANGE;
  const toPercent = (db) => Math.min(100, Math.max(0, ((db - low) / (high - low)) * 100));

  // --- device -----------------------------------------------------------------------------

  const fill = () => fillSelect(sourceSelect, microphone.devices, microphone.deviceId);
  microphone.addEventListener('devices', fill);
  microphone.addEventListener('device', fill);
  sourceSelect.addEventListener('change', () => microphone.setDevice(sourceSelect.value).catch((error) => {
    log.err(`Could not switch microphone: ${describeMicError(error)}. Keeping the previous one.`);
  }));

  // --- test -------------------------------------------------------------------------------

  testButton.addEventListener('click', () => {
    if (micTest.state === 'listening') micTest.finish();
    else if (micTest.state === 'playing') micTest.cancel();
    else {
      setStatus('');
      micTest.start().catch(showError);
    }
  });
  micTest.addEventListener('error', ({ detail }) => showError(detail.error));

  micTest.addEventListener('state', ({ detail }) => {
    testButton.classList.toggle('is-live', detail.state !== 'idle');
    if (detail.state === 'listening') {
      setLabel(testButton, 'STOP_AND_PLAY');
      setStatus('Speak now. Then press STOP_AND_PLAY to hear yourself.', 'Speak now. Then press "Stop and play" to hear yourself.');
    } else if (detail.state === 'playing') {
      setLabel(testButton, 'STOP');
      setStatus('This is what your peer hears.', 'This is what your friend hears.');
    } else {
      setLabel(testButton, 'TEST_MIC');
      if (!status.classList.contains('is-err')) setStatus('');
    }
    if (detail.state !== 'listening') drawLevel({ db: low, clipping: false, open: false });
  });

  micTest.addEventListener('result', ({ detail }) => {
    if (!detail.silent) return;
    if (microphone.levelSettings.gateDb !== null) setStatus('Nothing was loud enough for VOICE_GATE. Move it to the left.', 'Nothing was loud enough for the voice gate. Move it to the left.', 'err');
    else setStatus('This microphone was silent. Check its mute switch, INPUT_VOLUME, or pick another one.', 'This microphone was silent. Check its mute switch and the input volume, or pick another one.', 'err');
  });

  micTest.addEventListener('level', ({ detail }) => drawLevel(detail));

  function drawLevel({ db, clipping, open }) {
    meter.style.setProperty('--level', `${toPercent(db)}%`);
    meter.classList.toggle('is-open', open);
    meter.classList.toggle('is-clipping', clipping);
  }

  function showError(error) {
    const text = `Microphone unavailable: ${describeMicError(error)}.`;
    setStatus(text, text, 'err');
    log.err(text);
  }

  // The mic never stays open behind a closed dialog or another tab.
  dialog.addEventListener('close', stop);
  tabs.addEventListener('click', stop);
  tabs.addEventListener('keydown', stop);
  function stop() {
    if (micTest.state !== 'idle') micTest.cancel();
    setStatus('');
  }

  // --- volume and gate --------------------------------------------------------------------

  volumeInput.addEventListener('input', () => {
    microphone.setVolume(Number(volumeInput.value) / 100);
    render();
  });
  gateCheck.addEventListener('change', () => {
    microphone.setGate({ enabled: gateCheck.checked });
    log.info(`VOICE_GATE: ${gateCheck.checked ? `ON (${microphone.gate.db} dB)` : 'OFF'}`);
    render();
  });
  gateInput.addEventListener('input', () => {
    microphone.setGate({ db: Number(gateInput.value) });
    render();
  });
  voice.addEventListener('talk-mode', render);

  function render() {
    const percent = Math.round(microphone.volume * 100);
    volumeInput.value = String(percent);
    volumeInput.style.setProperty('--fill', `${percent / 2}%`);
    volumeValue.textContent = `${percent}%`;

    const { enabled, db } = microphone.gate;
    gateCheck.checked = enabled;
    gateRow.hidden = !enabled;
    gateInput.value = String(db);
    gateInput.style.setProperty('--fill', `${toPercent(db)}%`);
    gateValue.textContent = `${db} dB`;
    meter.classList.toggle('has-gate', microphone.levelSettings.gateDb !== null);
    meter.style.setProperty('--gate', `${toPercent(db)}%`);
    gateNote.hidden = !enabled || voice.talkMode !== 'push';
  }

  function setStatus(text, plain = text, kind) {
    setLabel(status, text, plain);
    status.classList.toggle('is-err', kind === 'err');
  }

  fill();
  render();
}
