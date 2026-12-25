import { setLabel } from './labels.js';

/** VERIFY_CODE box (replaces the remote-payload section while linked) and the chat header tag. */
export function mountVerifyPanel({ verification, els }) {
  const { remoteSection, verifySection, label, code, okButton, badButton, tag } = els;

  okButton.addEventListener('click', () => verification.markVerified());
  badButton.addEventListener('click', () => verification.reportMismatch());

  verification.addEventListener('change', ({ detail }) => render(detail));

  function render(state) {
    remoteSection.hidden = Boolean(state);
    verifySection.hidden = !state;
    tag.hidden = !state;
    if (!state) return;

    const verified = state.status === 'verified';
    setLabel(label, state.contact ? '3. VERIFIED (saved contact):' : '3. VERIFY_CODE (read aloud, must match):');
    code.textContent = state.code;
    code.classList.toggle('is-verified', verified);
    okButton.disabled = verified;
    setLabel(okButton, verified ? 'VERIFIED' : 'MATCH');

    setLabel(tag, verified ? '[ VERIFIED ]' : '[ UNVERIFIED ]');
    tag.classList.toggle('is-verified', verified);
    tag.classList.toggle('is-pending', !verified);
  }

  render(verification.state);
}
