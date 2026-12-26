import { Chat } from './chat/chat.js';
import { log } from './core/logger.js';
import { Hotkeys } from './input/hotkeys.js';
import { Camera } from './media/camera.js';
import { MicTest } from './media/mic-test.js';
import { Microphone } from './media/microphone.js';
import { SoundBoard } from './media/sounds.js';
import { Speakers } from './media/speakers.js';
import { ScreenShare } from './media/screen.js';
import { Voice } from './media/voice.js';
import { VoiceActivity } from './media/voice-activity.js';
import { Connection } from './net/connection.js';
import { NetworkSettings } from './net/network-settings.js';
import { Contacts } from './security/contacts.js';
import { Verification } from './security/verification.js';
import { FileTransfers } from './transfer/file-transfer.js';
import { mountAudioSettings } from './ui/audio-settings.js';
import { mountAvPanel } from './ui/av-panel.js';
import { mountCameraPanel } from './ui/camera-panel.js';
import { mountCallSettings } from './ui/call-settings.js';
import { mountChatPanel } from './ui/chat-panel.js';
import { mountCloseGuard } from './ui/close-guard.js';
import { mountConnectionPanel } from './ui/connection-panel.js';
import { mountContactsPanel } from './ui/contacts-panel.js';
import { mountCopyLog } from './ui/copy-log-button.js';
import { mountHotkeys } from './ui/hotkeys-panel.js';
import { mountLinkStatus } from './ui/link-status.js';
import { mountLogPanel } from './ui/log-panel.js';
import { mountMicSettings } from './ui/mic-settings.js';
import { Panic } from './ui/panic.js';
import { Privacy } from './ui/privacy.js';
import { mountNatCheck } from './ui/nat-check-button.js';
import { mountNetworkSettings } from './ui/network-settings-panel.js';
import { mountScreenPanel } from './ui/screen-panel.js';
import { mountScreenView } from './ui/screen-view.js';
import { mountSettingsTabs } from './ui/settings-tabs.js';
import { mountAppearanceSettings, Theme } from './ui/theme.js';
import { mountTransferPanel } from './ui/transfer-panel.js';
import { Attention } from './ui/attention.js';
import { mountNotifications } from './ui/notifications.js';
import { mountVerifyPanel } from './ui/verify-panel.js';
import { mountDialog } from './ui/dialog.js';

const $ = (id) => document.getElementById(id);

const theme = new Theme();
const privacy = new Privacy();
mountLogPanel($('kernel-log'), privacy, theme);
mountAppearanceSettings({
  theme,
  themeSelect: $('theme-select'),
  sharedScreenRow: $('shared-screen-row'),
  sharedScreenSelect: $('shared-screen'),
});
mountCopyLog({ button: $('btn-copy-log') });

const hideSensitive = $('hide-sensitive');
hideSensitive.checked = privacy.hidden;
hideSensitive.addEventListener('change', () => {
  privacy.set(hideSensitive.checked);
  log.info(`HIDE_IP_AND_PAYLOAD: ${privacy.hidden ? 'ON' : 'OFF'}`);
});

mountDialog({
  dialog: $('settings-dialog'),
  openButton: $('btn-settings'),
  closeButton: $('btn-settings-close'),
});
mountSettingsTabs({ list: $('settings-tabs'), body: $('settings-body') });

mountDialog({
  dialog: $('help-dialog'),
  openButton: $('btn-help'),
  closeButton: $('btn-help-close'),
});

const networkSettings = new NetworkSettings();
const connection = new Connection(networkSettings);
const microphone = new Microphone();
const speakers = new Speakers();
const sounds = new SoundBoard(speakers);
const attention = new Attention();
const voice = new Voice({ connection, microphone, speakers, activity: new VoiceActivity() });
const micTest = new MicTest({ microphone, speakers });
const screenShare = new ScreenShare({ connection, voice, speakers });
const camera = new Camera({ connection });
const verification = new Verification(connection);
const transfers = new FileTransfers(connection);
const chat = new Chat(connection);
const contacts = new Contacts({ connection, verification, chat });
const hotkeys = new Hotkeys();
const panic = new Panic({ hotkeys, voice, micTest, camera, screenShare, sounds, attention });

mountDialog({
  dialog: $('contacts-dialog'),
  openButton: $('btn-contacts'),
  closeButton: $('btn-contacts-close'),
});

mountConnectionPanel({
  connection,
  privacy,
  localPayload: $('local-payload'),
  remotePayload: $('remote-payload'),
  remoteClear: $('btn-remote-clear'),
  primaryButton: $('btn-generate'),
  connectButton: $('btn-connect'),
  remoteCard: $('peer-remote'),
});

mountLinkStatus({ connection, element: $('link-status') });

mountVerifyPanel({
  verification,
  els: {
    remoteSection: $('remote-section'),
    verifySection: $('verify-section'),
    label: $('verify-label'),
    code: $('verify-code'),
    okButton: $('btn-verify-ok'),
    badButton: $('btn-verify-bad'),
    tag: $('verify-tag'),
  },
});

mountContactsPanel({
  contacts,
  connection,
  verification,
  els: {
    dialog: $('contacts-dialog'),
    openButton: $('btn-contacts'),
    listElement: $('contact-list'),
    emptyText: $('contacts-empty'),
    status: $('contacts-status'),
    pairSection: $('contact-section'),
    pairText: $('contact-text'),
    addButton: $('btn-contact-add'),
    declineButton: $('btn-contact-decline'),
  },
});

mountChatPanel({
  chat,
  hotkeys,
  aliasInput: $('chat-alias'),
  chatLog: $('chat-log'),
  form: $('chat-form'),
  messageInput: $('chat-input'),
  sendButton: $('btn-send'),
  localCard: $('peer-local'),
  remoteCard: $('peer-remote'),
});

mountTransferPanel({
  transfers,
  chat,
  connection,
  els: {
    chatPanel: document.querySelector('.panel-chat'),
    chatLog: $('chat-log'),
    fileButton: $('btn-file'),
    fileInput: $('file-input'),
  },
});

mountAvPanel({
  voice,
  microphone,
  speakers,
  micSelect: $('mic-src'),
  outSelect: $('audio-out'),
  voiceVolume: $('vol-voice'),
  connection,
  micButton: $('btn-mic'),
  deafenButton: $('btn-deafen'),
  localCard: $('peer-local'),
  remoteCard: $('peer-remote'),
});

mountAudioSettings({ microphone, container: $('audio-settings') });

mountMicSettings({
  microphone,
  micTest,
  voice,
  els: {
    dialog: $('settings-dialog'),
    tabs: $('settings-tabs'),
    sourceSelect: $('mic-src-settings'),
    testButton: $('btn-mic-test'),
    meter: $('mic-meter'),
    volumeInput: $('mic-volume'),
    volumeValue: $('mic-volume-value'),
    gateCheck: $('voice-gate'),
    gateRow: $('gate-row'),
    gateInput: $('gate-level'),
    gateValue: $('gate-level-value'),
    gateNote: $('gate-note'),
    status: $('mic-test-status'),
  },
});

mountCallSettings({ voice, joinMutedCheck: $('join-muted'), joinMutedNote: $('join-muted-note') });

mountCloseGuard({
  connection,
  transfers,
  panic,
  els: {
    dialog: $('close-dialog'),
    fileNote: $('close-files'),
    stayButton: $('btn-close-stay'),
    leaveButton: $('btn-close-leave'),
    check: $('ask-close'),
  },
});

mountHotkeys({
  hotkeys,
  voice,
  panic,
  els: {
    dialog: $('settings-dialog'),
    container: $('hotkey-settings'),
    modeSelect: $('talk-mode'),
    delayRow: $('release-delay-row'),
    delaySelect: $('release-delay'),
    globalNote: $('hotkeys-global'),
    localNote: $('hotkeys-local'),
    status: $('hotkeys-status'),
    cameraButton: $('btn-camera'),
  },
});

mountNatCheck({ networkSettings, button: $('btn-nat-check') });

mountNetworkSettings({
  networkSettings,
  privacy,
  els: {
    stun: $('net-stun'),
    cfKey: $('net-cf-key'),
    cfToken: $('net-cf-token'),
    turnUrls: $('net-turn-urls'),
    turnUser: $('net-turn-user'),
    turnPass: $('net-turn-pass'),
    relayOnly: $('net-relay-only'),
    holdOpen: $('net-hold-open'),
    testButton: $('btn-net-test'),
    defaultsButton: $('btn-net-defaults'),
    saveButton: $('btn-net-save'),
    status: $('net-status'),
  },
});

mountScreenPanel({
  screenShare,
  connection,
  els: {
    shareButton: $('btn-share'),
    switchButton: $('btn-switch'),
    dialog: $('source-dialog'),
    grid: $('source-grid'),
    refreshButton: $('btn-source-refresh'),
    audioCheck: $('share-audio'),
    startButton: $('btn-source-start'),
    cancelButton: $('btn-source-cancel'),
    screen: $('screen'),
    video: $('remote-video'),
    placeholder: $('screen-placeholder'),
    badge: $('screen-badge'),
    rxStats: $('screen-rx'),
    codecSelect: $('video-codec'),
    systemVolumeBox: $('screen-volume'),
    systemVolume: $('vol-system'),
    systemVolumeValue: $('vol-system-value'),
    fullButton: $('btn-fullscreen'),
    pipButton: $('btn-pip'),
  },
});

// After the screen panel: both decide about [FULL], the camera only when no screen is shared.
mountCameraPanel({
  camera,
  screenShare,
  els: {
    button: $('btn-camera'),
    localCard: $('peer-local'),
    remoteCard: $('peer-remote'),
    fullButton: $('btn-fullscreen'),
    sourceSelect: $('camera-src'),
    qualitySelect: $('camera-quality'),
  },
});

mountScreenView({
  screenShare,
  chat,
  theme,
  panic,
  els: {
    video: $('remote-video'),
    remoteStrip: $('remote-strip'),
    remoteText: $('remote-strip-text'),
    showButton: $('btn-screen-show'),
    windowButton: $('btn-screen-window'),
    hideButton: $('btn-screen-hide'),
    localStrip: $('local-strip'),
    localText: $('local-strip-text'),
    localStats: $('local-strip-stats'),
  },
});

// Mounted last: it highlights lines the panels above have just appended.
mountNotifications({
  sounds,
  attention,
  connection,
  chat,
  transfers,
  voice,
  screenShare,
  camera,
  els: {
    chatPanel: document.querySelector('.panel-chat'),
    chatLog: $('chat-log'),
    logPanel: document.querySelector('.panel-log'),
    logList: $('kernel-log'),
    remoteCard: $('peer-remote'),
    linkStatus: $('link-status'),
    settings: $('notify-settings'),
    volumeInput: $('fx-volume'),
    volumeValue: $('fx-volume-value'),
  },
});

// Closing the window: let the peer know immediately instead of waiting for an ICE timeout.
window.addEventListener('beforeunload', () => connection.terminate());

// Development only (never in a packaged build): poke at the live objects from DevTools (F12).
if (window.cc.dev) window.__cc = { connection, microphone, micTest, voice, screenShare, camera, networkSettings, verification, contacts, transfers, speakers, sounds, attention, privacy, theme, hotkeys, panic };

const { electron, chrome } = window.cc.versions;
log.info(`--- SYSTEM BOOT --- CryptChat v${window.cc.version}`);
$('app-version').textContent = `CryptChat v${window.cc.version}`;
log.info(`Runtime: Electron ${electron} / Chromium ${chrome}`);

networkSettings
  .load()
  .then((config) => {
    const turnParts = [];
    if (config.cloudflare?.keyId) turnParts.push('Cloudflare TURN');
    if (config.turn.urls.length) turnParts.push(`${config.turn.urls.length} custom TURN`);
    const turn = turnParts.length ? turnParts.join(' + ') : 'no TURN';
    log.info(`Network: ${config.stunUrls.length} STUN, ${turn}${config.relayOnly ? ', RELAY_ONLY' : ''}.`);
  })
  .catch((error) => log.err(`Could not load network settings: ${error.message}`));

contacts.refresh().catch((error) => log.err(`Could not load contacts: ${error.message}`));

// Lists devices without opening the mic (it only opens during a call). Should the system hide the
// device names anyway, the first call's capture reveals them: refresh both lists then.
microphone
  .init()
  .then(() => speakers.refreshDevices())
  .then(() => log.info(`Audio subsystem: ${microphone.devices.length} input / ${speakers.devices.length} output device(s) found.`))
  .catch((error) => log.err(`Could not list audio devices (${error.name}).`));
camera.refreshDevices().catch((error) => log.err(`Could not list cameras (${error.name}).`)); // names only, nothing opens
microphone.addEventListener('track', ({ detail }) => {
  if (detail.track && microphone.labelsHidden) microphone.refreshDevices().then(() => speakers.refreshDevices());
});
