import { sanitizeAlias } from '../chat/chat.js';
import { setLabel } from './labels.js';

const CONFIRM_MS = 4000;

/** CONTACTS dialog (call, rename, delete) and the ADD_CONTACT row under the verification code. */
export function mountContactsPanel({ contacts, connection, verification, els }) {
  const { dialog, openButton, listElement, emptyText, status, pairSection, pairText, addButton, declineButton } = els;

  openButton.addEventListener('click', () => { status.textContent = ''; });

  // --- list ----------------------------------------------------------------------------

  function button(label, className, onClick) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = `btn btn-header ${className}`;
    setLabel(element, label);
    element.addEventListener('click', onClick);
    return element;
  }

  function row(contact) {
    const item = document.createElement('li');
    item.className = 'contact';
    const name = document.createElement('span');
    name.className = 'contact-name';
    name.textContent = contact.name;

    const call = button('CALL', 'btn-accent contact-call', () => {
      dialog.close();
      connection.callContact(contact);
    });
    call.disabled = connection.phase !== 'idle';

    const rename = button('RENAME', '', () => {
      const input = document.createElement('input');
      input.className = 'input contact-name';
      input.maxLength = 16;
      input.spellcheck = false;
      input.value = contact.name;
      input.setAttribute('aria-label', 'Contact name');
      let done = false;
      const finish = async (keep) => {
        if (done) return;
        done = true;
        const wanted = sanitizeAlias(input.value);
        if (keep && wanted && wanted !== contact.name) status.textContent = (await contacts.rename(contact.id, wanted)) ?? '';
        else renderList();
      };
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault(); // Esc leaves the field, not the dialog
        finish(event.key === 'Enter');
      });
      input.addEventListener('blur', () => finish(true));
      name.replaceWith(input);
      input.select();
    });

    // Two clicks: a deleted contact can only come back by linking up and verifying again.
    let armed = null;
    const remove = button('DELETE', 'btn-danger', async () => {
      if (armed === null) {
        setLabel(remove, 'SURE?');
        armed = setTimeout(() => { armed = null; setLabel(remove, 'DELETE'); }, CONFIRM_MS);
        return;
      }
      clearTimeout(armed);
      status.textContent = (await contacts.remove(contact.id)) ?? '';
    });

    item.append(name, call, rename, remove);
    return item;
  }

  function renderList() {
    listElement.replaceChildren(...contacts.list.map(row));
    emptyText.hidden = contacts.list.length > 0;
  }

  contacts.addEventListener('list', renderList);
  connection.addEventListener('phase', ({ detail }) => {
    openButton.hidden = detail.phase !== 'idle'; // one call at a time
    for (const call of listElement.querySelectorAll('.contact-call')) call.disabled = detail.phase !== 'idle';
  });

  // --- adding the current peer -----------------------------------------------------------

  addButton.addEventListener('click', () => contacts.add());
  declineButton.addEventListener('click', () => contacts.decline());

  function renderPairing() {
    const { pairing, peerName } = contacts;
    const verified = verification.state?.status === 'verified';
    const incoming = pairing === 'incoming';
    pairSection.hidden = !(incoming || (verified && pairing !== 'none'));
    pairText.hidden = pairing === 'possible';
    declineButton.hidden = !incoming;
    addButton.disabled = !verified || pairing === 'asked' || pairing === 'saving';
    setLabel(addButton, incoming ? 'ACCEPT' : 'ADD_CONTACT');
    if (incoming && !verified) {
      setLabel(pairText, `${peerName} wants to be a contact. Compare the code and press MATCH first.`, `${peerName} wants to be a contact. Compare the code first.`);
    } else if (incoming) {
      setLabel(pairText, `${peerName} wants to be a contact.`);
    } else {
      setLabel(pairText, `Waiting for ${peerName} to accept...`);
    }
  }

  contacts.addEventListener('pairing', renderPairing);
  contacts.chat.addEventListener('remote-alias', renderPairing);
  verification.addEventListener('change', renderPairing);

  renderList();
  renderPairing();
}
