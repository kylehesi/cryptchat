// Settings → CALLS: how a call starts. (Its other setting, ASK_BEFORE_CLOSING, is in close-guard.js.)

import { log } from '../core/logger.js';

export function mountCallSettings({ voice, joinMutedCheck, joinMutedNote }) {
  joinMutedCheck.checked = voice.joinMuted;
  joinMutedCheck.addEventListener('change', () => {
    voice.setJoinMuted(joinMutedCheck.checked);
    log.info(`JOIN_MUTED: ${voice.joinMuted ? 'ON' : 'OFF'}`);
    render();
  });
  voice.addEventListener('talk-mode', render);
  render();

  function render() {
    joinMutedNote.hidden = !voice.joinMuted || voice.talkMode !== 'push';
  }
}
