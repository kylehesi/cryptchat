// Wording per theme. The HTML and the code are written in the terminal wording; STAGE shows the
// plain one from the tables below, and switching the theme rewrites what is on screen.
//
//   static text:   <button data-label>SHARE_SCR</button>, <input data-label-placeholder placeholder="...">
//   from code:     setLabel(element, 'SHARE_SCR')            plain text looked up in the tables
//                  setLabel(element, `LINK: ${x}`, plain)    or given, for texts with values in them
//   log lines:     plainNames(text)                          button names, so the hints match the screen
//
// A text without a plain version stays as it is.

/** Names of controls and panels. Also replaced inside log lines, so only unmistakable names go here. */
const NAMES = {
  CONNECTION_MATRIX: 'Connection',
  ENCRYPTED_CHAT: 'Chat',
  'A.V._INTERFACE': 'Call',
  KERNEL_LOG: 'Activity',
  SYSTEM_CONFIG: 'Settings',
  HOW_TO_USE: 'How to use',
  SELECT_SOURCE: 'Share your screen',
  GENERATE_PAYLOAD: 'Create code',
  TERMINATE_LINK: 'Hang up',
  EXECUTE_CONNECT: 'Connect',
  NAT_CHECK: 'Check network',
  REMOTE_PAYLOAD: "Paste your friend's code",
  VERIFY_CODE: 'Verification code',
  ADD_CONTACT: 'Add as contact',
  CONTACTS: 'Contacts',
  MIC_SRC: 'Microphone',
  AUDIO_OUT: 'Speakers',
  TOGGLE_MIC: 'Mute',
  TOGGLE_CAM: 'Camera',
  CAMERA_SRC: 'Camera',
  CAMERA_QUALITY: 'Quality',
  SHARE_SCR: 'Share screen',
  PUSH_TO_TALK: 'Push to talk',
  TEST_MIC: 'Test microphone',
  STOP_AND_PLAY: 'Stop and play',
  INPUT_VOLUME: 'Input volume',
  VOICE_GATE: 'Voice gate',
  PANIC_KEY: 'Panic key',
  JOIN_MUTED: 'Join muted',
  ASK_BEFORE_CLOSING: 'Ask before closing',
  TALK_MODE: 'Talking',
  OPEN_MIC: 'Open microphone',
  RELEASE_DELAY: 'Release delay',
  VOICE_VIDEO: 'Voice and video',
  SYS_VOL: 'System sound',
  COPY_LOG: 'Copy log',
  START_BROADCAST: 'Start sharing',
  SWITCH_SOURCE: 'Switch',
  SHARE_SYSTEM_AUDIO: 'Share system sound',
  OPEN_FOLDER: 'Open folder',
  AUDIO_DSP: 'Sound processing',
  ECHO_CANCELLATION: 'Echo cancellation',
  NOISE_SUPPRESSION: 'Noise suppression',
  AUTO_GAIN_CONTROL: 'Automatic gain',
  SCREEN_CODEC: 'Video codec',
  HIDE_IP_AND_PAYLOAD: 'Hide IP addresses and codes',
  FX_VOLUME: 'Volume',
  RELAY_ONLY: 'Relay only',
  HOLD_OPEN: 'Stay reachable',
  TEST_TURN: 'Test TURN',
};

/** Everything else, by its exact terminal text. */
const TEXTS = {
  '1. LOCAL_PAYLOAD (OFFER/ANSWER):': 'Your code',
  '2. REMOTE_PAYLOAD (INJECT):': "Paste your friend's code",
  '3. VERIFY_CODE (read aloud, must match):': 'Read this aloud, it must match',
  '3. VERIFIED (saved contact):': 'Verified, saved contact',
  CALL: 'Call',
  RENAME: 'Rename',
  DELETE: 'Delete',
  'SURE?': 'Sure?',
  '[ WAITING FOR GENERATION ]': 'Not created yet',
  '[ INJECT REMOTE HASH HERE ]': 'Paste the code here',
  '[ ? ]': '?',
  '[×]': '×',
  MATCH: 'It matches',
  MISMATCH: "Doesn't match",
  VERIFIED: 'Verified',
  '[ VERIFIED ]': 'Verified',
  '[ UNVERIFIED ]': 'Not verified',

  '> SET ALIAS...': 'Your name',
  '> TYPE MESSAGE...': 'Type a message',
  '> LINK OFFLINE': 'Connect first to chat',
  '--- SECURE CHANNEL OPEN ---': 'Secure channel open',
  '--- CHANNEL CLOSED ---': 'Channel closed',
  '[ + ]': '+',
  SEND: 'Send',
  ACCEPT: 'Accept',
  DECLINE: 'Decline',
  CANCEL: 'Cancel',

  LOCAL_USR: 'You',
  '[FULL]': 'Full screen',
  DEAFEN: 'Deafen',
  SWITCH: 'Switch',
  STOP: 'Stop',
  '[ PIP ]': 'Open in window',
  '[ NO INCOMING FEED ]': 'Nobody is sharing a screen',
  '[ NO DEVICES ]': 'No devices',

  '[ REFRESH ]': 'Refresh',
  '[ SCANNING SOURCES... ]': 'Looking for screens and windows...',
  '[ NO SOURCES FOUND ]': 'Nothing to share was found',
  '[SCR] ': 'Screen: ',
  '[WIN] ': 'Window: ',
  '● LIVE ': '● Live ',
  'TEXT/CODE': 'Sharp text',
  'MOTION/GAMES': 'Smooth motion',

  'APPEARANCE:': 'Appearance',
  APPEARANCE: 'Appearance',
  'THEME:': 'Theme',
  'TERMINAL (default)': 'Terminal (default)',
  STAGE: 'Stage',
  'CAMERA:': 'Camera',
  HOTKEYS: 'Hotkeys',
  CALLS: 'Calls',
  'CALLS:': 'Calls',
  'JOIN_MUTED (every call starts with your mic off)': 'Join muted (every call starts with your microphone off)',
  'ASK_BEFORE_CLOSING (while you are in a call)': 'Ask before closing the window during a call',
  'END_CALL?': 'End the call?',
  STAY: 'Stay',
  HANG_UP_AND_CLOSE: 'Hang up and close',
  'MICROPHONE:': 'Microphone',
  'INPUT_VOLUME (how loud your peer hears you):': 'Input volume (how loud your friend hears you)',
  'VOICE_GATE (send only what is louder than this level)': 'Voice gate (send only what is louder than this level)',
  'NOT SET': 'Not set',
  'OPEN_MIC (always on, unless muted)': 'Always on, unless muted',
  'PUSH_TO_TALK (only while you hold the key)': 'Push to talk (only while you hold the key)',
  'RELEASE_DELAY (the mic stays open this long after you let go):': 'How long the microphone stays open after you let go',
  'CAMERA_QUALITY (the most it sends; a slow link lowers it by itself):': 'Quality (the most it sends; a slow connection lowers it by itself)',
  'VIDEO:': 'Screen sharing',
  'AUTO (AV1 → VP9 → VP8, steps down if the CPU cannot keep up)': 'Automatic (AV1 → VP9 → VP8, steps down if the CPU cannot keep up)',
  'PRIVACY:': 'Privacy',
  PRIVACY: 'Privacy',
  'HIDE_IP_AND_PAYLOAD (for streaming; click a payload to copy it)': 'Hide IP addresses and codes (for streaming; click a code to copy it)',
  'NOTIFICATIONS:': 'Notifications',
  NOTIFICATIONS: 'Notifications',
  'EVENT_SOUNDS (messages, link down, system alerts)': 'Event sounds (messages, link down, system alerts)',
  'UI_SOUNDS (buttons, mic/deafen, screen share)': 'Button sounds (also mic, deafen, screen share)',
  'FLASH_TASKBAR (while in the background)': 'Flash the taskbar while in the background',
  TEST_MSG: 'Message',
  TEST_DOWN: 'Link down',
  TEST_SYS: 'Alert',
  TEST_UI: 'Button',
  'NETWORK:': 'Network',
  NETWORK: 'Network',
  'STUN_SERVERS (one per line):': 'STUN servers (one per line)',
  'CLOUDFLARE_TURN (optional, credentials minted per link):': 'Cloudflare TURN (optional, new credentials for every link)',
  '> TURN_KEY_ID': 'TURN key ID',
  '> API_TOKEN': 'API token',
  'CUSTOM_TURN_URLS (one per line, optional):': 'Custom TURN servers (one per line, optional)',
  '> TURN_USER': 'TURN username',
  '> TURN_PASS': 'TURN password',
  'RELAY_ONLY (hide my IP, needs TURN)': 'Relay only (hide my IP, needs TURN)',
  'HOLD_OPEN (after you answer, stay reachable while the peer pastes it):': 'Stay reachable after you answer, while your friend pastes the code',
  OFF: 'Off',
  DEFAULTS: 'Defaults',
  SAVE: 'Save',
  CLOSE: 'Close',

  '01 // CONNECT': 'Connect',
  '02 // VERIFY': 'Verify',
  '03 // TALK & CHAT': 'Talk and chat',
  '04 // SHARE SCREEN': 'Share your screen',
  '05 // SEND FILES': 'Send files',
  '06 // NOTIFICATIONS': 'Notifications',
  '07 // APPEARANCE': 'Appearance',
  '08 // TROUBLESHOOT': 'Troubleshoot',
  'LINK: …': 'Direct, Local network or Relay',
  '[ ⚙ ]': '⚙',
};

const NAME_PATTERN = new RegExp(
  Object.keys(NAMES).sort((a, b) => b.length - a.length).map((name) => name.replaceAll('.', '\\.')).join('|'),
  'g',
);

let plain = false;
/** element → { text?: [terminal, plain], placeholder?: [terminal, plain] } */
const known = new WeakMap();

/** The plain wording for a terminal text (itself if there is none). */
export function toPlain(text) {
  if (text in TEXTS) return TEXTS[text];
  return NAMES[text.replace(/^\[ (.*) \]$/, '$1').replace(/:$/, '')] ?? text;
}

/** Log lines stay technical, but the controls they mention are called what the screen calls them. */
export function plainNames(text) {
  return plain ? text.replace(NAME_PATTERN, (name) => NAMES[name]) : text;
}

/** Sets an element's text in the current wording, and keeps it right when the theme changes. */
export function setLabel(element, terminalText, plainText = toPlain(terminalText)) {
  element.dataset.label = '';
  known.set(element, { ...known.get(element), text: [terminalText, plainText] });
  element.textContent = plain ? plainText : terminalText;
}

export function setPlaceholder(element, terminalText) {
  element.dataset.labelPlaceholder = '';
  known.set(element, { ...known.get(element), placeholder: [terminalText, toPlain(terminalText)] });
  element.placeholder = plain ? toPlain(terminalText) : terminalText;
}

/** Switches the wording of everything on screen (ui/theme.js calls this). */
export function usePlainLabels(on) {
  plain = on;
  for (const element of document.querySelectorAll('[data-label]')) {
    const [terminalText, plainText] = known.get(element)?.text ?? [element.textContent.trim()];
    setLabel(element, terminalText, plainText);
  }
  for (const element of document.querySelectorAll('[data-label-placeholder]')) {
    setPlaceholder(element, known.get(element)?.placeholder[0] ?? element.placeholder);
  }
}
