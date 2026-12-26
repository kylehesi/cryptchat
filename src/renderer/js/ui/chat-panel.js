import { log, secret } from '../core/logger.js';
import { setLabel, setPlaceholder } from './labels.js';
import { appendToLog, keepPinned } from './scroll-log.js';

export const CHAT_MAX_LINES = 500;

const timeFormat = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

/** Wires ENCRYPTED_CHAT and the peer card names to a Chat. All peer text goes through textContent. */
export function mountChatPanel({ chat, hotkeys, aliasInput, chatLog, form, messageInput, sendButton, localCard, remoteCard }) {
  aliasInput.value = chat.alias;

  aliasInput.addEventListener('change', () => {
    const alias = chat.setAlias(aliasInput.value);
    aliasInput.value = alias;
    log.info(alias ? `Alias set: ${secret(alias)}` : 'Alias cleared.');
  });
  aliasInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') aliasInput.blur(); // blur fires 'change'
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (chat.send(messageInput.value)) messageInput.value = '';
  });

  chat.addEventListener('message', ({ detail }) => appendMessage(detail));

  chat.addEventListener('ready', ({ detail }) => {
    appendSystem(detail.ready ? '--- SECURE CHANNEL OPEN ---' : '--- CHANNEL CLOSED ---');
    render(detail.ready);
    nameRemote();
    if (!detail.ready) return;
    // With a letter as push-to-talk, holding it must talk, not write "vvv": only a click starts typing then.
    if (!hotkeys.writesText) messageInput.focus();
    else if (document.activeElement?.tagName === 'TEXTAREA') document.activeElement.blur(); // the code fields
  });

  chat.addEventListener('local-alias', nameLocal);
  chat.addEventListener('remote-alias', nameRemote);

  function nameLocal() {
    nameCard(localCard, chat.alias, { name: 'LOCAL_USR', letter: 'L', plain: 'You', plainLetter: 'Y' });
  }

  function nameRemote() {
    const plain = chat.ready ? 'Your friend' : 'Waiting for your friend';
    nameCard(remoteCard, chat.remoteAlias, { name: 'REMOTE_USR', letter: 'R', plain, plainLetter: '?' });
  }

  /** The terminal avatar is always L / R; the plain one is the first letter of the name. */
  function nameCard(card, alias, unnamed) {
    setLabel(card.querySelector('.peer-name'), alias || unnamed.name, alias || unnamed.plain);
    setLabel(card.querySelector('.avatar'), unnamed.letter, alias ? alias[0].toUpperCase() : unnamed.plainLetter);
  }

  function render(ready) {
    messageInput.disabled = !ready;
    sendButton.disabled = !ready;
    setPlaceholder(messageInput, ready ? '> TYPE MESSAGE...' : '> LINK OFFLINE');
  }

  function appendMessage({ from, alias, text, time }) {
    const line = document.createElement('div');
    line.className = from === 'local' ? 'chat-line is-local' : 'chat-line';
    line.title = timeFormat.format(time);

    const body = document.createElement('span');
    body.className = 'chat-text';
    body.textContent = text;

    line.append(...aliasPrefix(alias, from === 'local'), body);
    append(line);
  }

  function appendSystem(text) {
    const line = document.createElement('div');
    line.className = 'chat-line chat-system';
    setLabel(line, text);
    append(line);
  }

  function append(line) {
    appendToLog(chatLog, line, CHAT_MAX_LINES);
  }

  keepPinned(chatLog);
  render(chat.ready);
  nameLocal();
  nameRemote();
}

/** "[ NEO ] > " in front of a chat line. The brackets and the arrow are terminal decoration. */
export function aliasPrefix(alias, isLocal) {
  const name = document.createElement('span');
  name.className = isLocal ? 'chat-alias is-local' : 'chat-alias is-remote';
  name.append(deco('[ '), alias, deco(' ]'));
  return [name, deco(' > ')];
}

function deco(text) {
  const element = document.createElement('span');
  element.className = 'deco';
  element.textContent = text;
  return element;
}
