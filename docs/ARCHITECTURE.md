# CryptChat — Architecture

> Status: **working, v0.2.12.** Voice and video calls, screen sharing with system audio, file transfer,
> chat, the verification code, NAT_CHECK / HOLD_OPEN and privacy mode are implemented and
> covered by tests. The first public release is being prepared.

## 1. Goals

- Two people (later 3–4) talk, see each other, chat and share screens **directly, peer-to-peer**.
- **No backend we operate.** No accounts, no database, no signaling server of our own.
  The only third-party infrastructure is STUN (public) and TURN (user-provided, optional).
- Small, auditable codebase: Electron + WebRTC + vanilla JS (ES modules). No UI framework.
- Terminal aesthetic: black background, `#00ff00`, monospace, English "system" vocabulary.
- Windows only for v1.
- License: MIT (GPL-3.0 up to v0.2.3).

### Non-goals (v1)

- Group calls, other OSes, localisation. (Planned for later; see the Issues.)

## 2. Honest security model

What we promise, and what we do **not** promise. This goes into the README verbatim.

| Property | Status |
|---|---|
| Media + chat encrypted in transit | **Yes.** WebRTC mandates DTLS-SRTP (media) and DTLS-SCTP (DataChannel). No plaintext mode exists. |
| No server reads your content | **Yes.** STUN only sees your IP. TURN relays already-encrypted packets and cannot decrypt them. |
| Protection against man-in-the-middle | **Only if the payload exchange is trusted, or you verify the SAS code.** The payload contains the DTLS fingerprint. If an attacker swaps it in transit, they can sit in the middle. The **verification code** (section 6) detects this. |
| Hides your IP from the peer | **No by default.** Your *public* IP is in the payload (`srflx` candidate). Your LAN IP is hidden behind a random `.local` mDNS name by Chromium. **Relay-only mode** hides both: the peer only sees the TURN server's IP. |
| Anonymous / untraceable | **No.** We do not claim this. STUN/TURN operators see IPs, and the way you exchange payloads (WhatsApp, etc.) has its own metadata. |

## 3. Process layout (Electron)

```
┌──────────────────────── main process (Node) ────────────────────────┐
│ main.js            window creation, secure webPreferences, CSP       │
│ capture.js         setDisplayMediaRequestHandler → screen/window list│
│ secure-store.js    safeStorage-encrypted settings (TURN credentials) │
│ contacts.js        safeStorage-encrypted contact keys, code sealing  │
│ cloudflare-turn.js Cloudflare TURN key → short-lived ICE credentials │
│ file-receive.js    incoming files streamed to Downloads\CryptChat    │
│  │  ├─ close-guard.js      holds the window open while the page asks "end the call?"
│ hotkeys.js         state of the hotkeys' keys, also in other programs│
│ window-state.js    window size/position, remembered per profile      │
└──────────────▲───────────────────────────────────────────────────────┘
               │ IPC (ipcMain.handle / ipcRenderer.invoke)
┌──────────────┴──────── preload.js (contextBridge) ──────────────────┐
│ exposes a tiny, explicit API: window.cc.{clipboard, settings, turn,  │
│ files, capture, window}  — no raw ipcRenderer, no Node in the page   │
└──────────────▲───────────────────────────────────────────────────────┘
               │
┌──────────────┴──────────── renderer (Chromium) ─────────────────────┐
│ all WebRTC, audio, UI. Plain ES modules, no bundler.                 │
└──────────────────────────────────────────────────────────────────────┘
```

Security defaults: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`,
strict CSP (`default-src 'self'`), no remote URLs loaded, navigation and `window.open` blocked.
The renderer is served from a privileged custom scheme `app://cryptchat` (not `file://`). This
gives it a secure origin and clean ES-module loading, and lets permission handlers grant `media`
only to our own origin. Every other permission is denied.

One instance per profile (`app.requestSingleInstanceLock()`, which is tied to the userData
folder): a second launch quits at once and brings the running window to the front, so two
processes never write the same settings and storage. `--profile=x` uses its own userData, so
it still runs side by side (that is how two copies connect on one PC during development).

## 4. Directory layout

```
cryptchat/
├─ package.json                 version, scripts (start, test, dist), devDependencies
├─ electron-builder.yml         installer (NSIS) settings
├─ start.cmd                    npm install on the first run, then starts the app
├─ LICENSE                      MIT
├─ README.md
├─ CHANGELOG.md                 release notes
├─ assets/                      README images + logo.svg, the source of the icons
├─ build/                       installer icons (icon.ico, icon.png)
├─ docs/
│  ├─ ARCHITECTURE.md           (this file)
│  ├─ RELEASING.md              building and publishing the installer
│  └─ TURN.md                   when a relay is needed, and how to set one up
├─ src/
│  ├─ main/                     main process (Node)
│  │  ├─ main.js                window, app:// scheme, CSP, permissions, single-instance lock, IPC
│  │  ├─ capture.js             screen/window list and single-use pick for getDisplayMedia()
│  │  ├─ cloudflare-turn.js     Cloudflare TURN key → short-lived ICE credentials
│  │  ├─ file-receive.js        writes incoming files (.part, safe names, MOTW, friendlyFsError)
│  │  ├─ contacts.js            saved contacts: encrypted keys, sealing and opening codes
│  │  ├─ hotkeys.js             "key N is down / up" for the hotkeys, via koffi (13.1)
│  │  ├─ secure-store.js        network settings: validation + safeStorage (DPAPI) encryption
│  │  └─ window-state.js        window size/position, remembered per profile
│  ├─ preload/
│  │  └─ preload.js             the only bridge into the page: window.cc
│  └─ renderer/
│     ├─ index.html             the 4-panel UI, settings and help dialogs
│     ├─ styles/
│     │  ├─ theme.css           color tokens, fonts
│     │  ├─ layout.css          the 4-panel grid (left column 352px)
│     │  ├─ components.css      buttons, inputs, dialogs, log lines
│     │  └─ stage.css           STAGE theme: everything under data-theme="stage"
│     └─ js/
│        ├─ theme-boot.js       classic script in <head>: saved theme before the first paint
│        ├─ app.js              bootstrap: creates the modules and wires them together
│        ├─ core/
│        │  ├─ logger.js        central log (KERNEL_LOG + console), secret() marking
│        │  └─ log-report.js    COPY_LOG text: IP/host/payload masking, size cap
│        ├─ net/
│        │  ├─ peer-session.js  one RTCPeerConnection + slots and channels; perfect negotiation, HOLD_OPEN
│        │  ├─ connection.js    copy-paste signaling state machine (offer → answer → connected)
│        │  ├─ contact-code.js  one-line codes for contacts (CC2.)
│        │  ├─ payload.js       SDP ⇄ copy-paste string (CC1.)
│        │  ├─ sdp.js           small SDP edits (Opus stereo, withGeneration)
│        │  ├─ protocol.js      DataChannel message envelope { v, type, ... }
│        │  ├─ ice-config.js    RTCConfiguration (iceServers, iceTransportPolicy) from settings
│        │  ├─ network-settings.js  renderer-side cache of the network settings
│        │  ├─ nat-check.js     NAT_CHECK: direct link possible, or TURN needed
│        │  ├─ turn-test.js     TEST_TURN: asks the TURN server for a relay candidate
│        │  └─ stats.js         getStats → route, RTT, bitrate, loss
│        ├─ media/
│        │  ├─ microphone.js    device list, DSP options, input volume, gate, the live track
│        │  ├─ mic-chain.js     mic track in, track with volume and gate applied out
│        │  ├─ mic-processor.js AudioWorklet around mic-dsp.js: level, recording for the test
│        │  ├─ mic-dsp.js       the arithmetic: volume, gate, limiter
│        │  ├─ mic-test.js      TEST_MIC: level while speaking, then playback
│        │  ├─ voice.js         voice call: mic slot, the peer's voice, mute/deafen
│        │  ├─ speakers.js      output device choice, routing via setSinkId
│        │  ├─ volume.js        peer voice and system audio levels (0–100%)
│        │  ├─ voice-activity.js  AnalyserNode → "speaking" indicator
│        │  ├─ screen.js        start/switch/stop share, presets, system audio
│        │  ├─ camera.js        camera on/off, device, quality
│        │  ├─ video-link.js    shared by both: encoder choice, CPU safety net, statistics
│        │  ├─ budget.js        camera: quick step down when the link collapses
│        │  ├─ sounds.js        notification sounds synthesized with Web Audio
│        │  └─ device-errors.js mic/speaker/capture errors as readable text
│        ├─ input/
│        │  ├─ hotkeys.js       the hotkeys that are set, press / release events
│        │  ├─ hotkey-matcher.js  key events → hotkey events (pure logic)
│        │  └─ keys.js          key names and key sets
│        ├─ chat/
│        │  └─ chat.js          alias, message protocol, sanitizing
│        ├─ transfer/
│        │  └─ file-transfer.js file offer/accept, streaming, backpressure, acks
│        ├─ security/
│        │  ├─ contacts.js      adding contacts on a verified link
│        │  ├─ verification.js  SAS verification code from DTLS fingerprints
│        │  └─ words.js         frozen 256-word list
│        └─ ui/                 (the only layer that touches the DOM)
│           ├─ connection-panel.js   CONNECTION_MATRIX buttons and phase-driven state
│           ├─ nat-check-button.js   NAT_CHECK button and its verdict
│           ├─ verify-panel.js       VERIFY_CODE box, [ VERIFIED ] tag
│           ├─ av-panel.js           MIC_SRC / AUDIO_OUT, TOGGLE_MIC / DEAFEN, speaking light
│           ├─ screen-panel.js       SHARE_SCR / SWITCH / STOP, source picker, [FULL], [ PIP ]
│           ├─ camera-panel.js       TOGGLE_CAM, pictures on the peer cards, Settings → CAMERA
│           ├─ screen-view.js        STAGE: shared screen here / in its own window / hidden
│           ├─ theme.js              Settings → APPEARANCE, the current theme
│           ├─ labels.js             terminal wording ⇄ plain wording
│           ├─ contacts-panel.js     CONTACTS dialog, ADD_CONTACT
│           ├─ call-settings.js      JOIN_MUTED
│           ├─ chat-panel.js         ENCRYPTED_CHAT (everything via textContent)
│           ├─ close-guard.js        the question before closing during a call
│           ├─ transfer-panel.js     file lines in the chat, progress, ACCEPT / DECLINE
│           ├─ log-panel.js          KERNEL_LOG panel
│           ├─ scroll-log.js         line-capped, scrolling log helper
│           ├─ link-status.js        "LINK: SRFLX · 23 ms · …" header line
│           ├─ copy-log-button.js    [ COPY_LOG ]
│           ├─ privacy.js            HIDE_IP_AND_PAYLOAD (privacy mode)
│           ├─ notifications.js      which event plays which sound, what lights up
│           ├─ attention.js          "look here" glow, taskbar flash
│           ├─ network-settings-panel.js  Settings → NETWORK
│           ├─ settings-tabs.js      tabs of the settings dialog
│           ├─ hotkeys-panel.js      Settings → HOTKEYS, what each hotkey does
│           ├─ panic.js              PANIC_KEY: hide the window, everything off
│           ├─ audio-settings.js     Settings → AUDIO_DSP checkboxes
│           └─ dialog.js             <dialog> open/close helper
├─ test/
│  ├─ run.js                    test runner (unit + e2e; *.local.test.js skipped in CI)
│  ├─ unit/                     plain Node tests (*.test.mjs): protocol, SDP, SAS, NAT verdicts…
│  ├─ e2e/                      two-window end-to-end tests (harness.js, quiet.js + *.test.js)
│  └─ fixtures/
│     └─ pattern-window.js      harmless pattern window for screen-share tests
└─ tools/
   └─ icon/                     build-icons.js (logo.svg → icons + banner), banner.html, make-ico.js (PNG → .ico)
```

**Rule:** `net/`, `media/`, `chat/`, `transfer/` and `security/` never touch the DOM. `ui/` never
touches `RTCPeerConnection`. There is no separate event bus: each model class (`PeerSession`,
`Connection`, `Voice`, `Chat`…) extends `EventTarget` and dispatches events, `app.js` creates
them, and the `ui/` modules draw the screen from those events. Each part can then be understood
and tested on its own.

## 5. Connection design

### 5.1 One `PeerSession` per remote peer

Everything about one remote peer (its `RTCPeerConnection`, channels, transceivers, stats) lives in
one `PeerSession` object. Today `Connection` (`net/connection.js`) holds a single `session`;
for groups it becomes a `Map<peerId, PeerSession>`.

Groups (3–4 people, full mesh) later just mean more `PeerSession`s, so the core does not need a
rewrite. This costs almost nothing now.

### 5.2 Everything is created before the first offer

So the first SDP already describes every slot, and adding media later never needs a new copy-paste
(calls to a saved contact create the media slots right after the first connection instead, see 6.1):

| Item | How | Purpose |
|---|---|---|
| audio transceiver | `addTransceiver('audio', sendrecv)` | microphone |
| video transceiver | `addTransceiver('video', sendrecv)` | screen share (empty until used) |
| audio transceiver #2 | `addTransceiver('audio', sendrecv)` | screen/system audio (empty until used) |
| video transceiver #2 | `addTransceiver('video', sendrecv)` | camera (empty until used; optional, §9) |
| `control` DataChannel | `negotiated: true, id: 0`, reliable, ordered | signaling, state sync, pings |
| `chat` DataChannel | `negotiated: true, id: 1`, reliable, ordered | chat messages |

Starting a screen share is then just `videoSender.replaceTrack(screenTrack)`. No renegotiation, no
crash, and **no dummy black canvas track**. Stopping is `replaceTrack(null)`.

### 5.3 Signaling: bootstrap once, then go in-band

1. **Bootstrap (manual, v1):** offer → copy/paste → answer → copy/paste. We use
   non-trickle ICE: we wait for `iceGatheringState === 'complete'` (with a 4 s timeout)
   so each payload is self-contained.
   The **answerer holds back the offer's candidates** until its own gathering finishes, and
   only then adds them with `addIceCandidate`. Without this, a fast path (e.g. same PC or LAN)
   connects within milliseconds, Chromium stops gathering, and the answer ships without its
   public `srflx` candidate.
   The UI state machine lives in `net/connection.js`: `idle → gathering → awaiting-answer |
   awaiting-peer → connecting → connected | failed`. TERMINATE_LINK sends `bye` on the control
   channel, so the other side drops immediately instead of waiting for an ICE timeout. The app
   goes idle at once, but the transport is only closed after `bye` has left the send buffer
   (max 2 s). Otherwise a busy link (a file transfer) would drop it.
2. **After connect:** any further negotiation (ICE restart after a network change, codec changes,
   future media) uses the **"perfect negotiation" pattern over the `control` channel**. The
   user never copies anything again for that session. The answerer is the *polite* peer: on an
   offer collision it rolls back and accepts the other side's offer. Incoming `sdp`/`ice`
   messages are processed strictly in order.
3. **Recovery:** `disconnected` → wait 4 s (most blips heal by themselves) → `restartIce()`.
   `failed` → restart immediately. If the link is not back within 30 s, the session closes with
   "Link lost". **Limit:** the restart offer travels through the same tunnel. If the only path
   is gone for good, nothing can deliver it without a signaling server, so new payloads are
   needed.

Signaling sits behind a small interface (`send(msg)`, `onMessage`), so a "room code" transport can
be added later without touching `PeerSession`.

### 5.4 Payload format

```
CC1.<base64url( deflate-raw( JSON{ t: "offer"|"answer", sdp: "...", v: 1 } ) )>
```

- `CC1.` prefix: version, and it lets us reject garbage pasted by mistake with a clear error.
- `CompressionStream('deflate-raw')` is built into Chromium, so no dependency is needed.
  Measured: about 2.9k characters per payload (4 media slots + data). That is fine for chat
  apps. If needed, we can strip unused SDP lines later.
- Whitespace is stripped before decoding, because chat apps often wrap long strings.
  Decompression is capped at 256 KB (decompression-bomb guard).
- The payload is auto-copied through the main process (`cc.clipboard.writeText` → IPC).
  `navigator.clipboard` would fail, because gathering takes longer than the click's
  user-activation window.
- Optional QR rendering later.

### 5.5 ICE configuration

- STUN: 2 servers by default (one Google, one Cloudflare), editable. More only slows down gathering.
- TURN: **user-provided** (BYOS) through the settings modal. No credentials are shipped in source code.
  Two kinds can be combined:
  - **Cloudflare TURN:** the user stores a TURN key ID + API token. Before each link,
    `src/main/cloudflare-turn.js` calls `POST rtc.live.cloudflare.com/v1/turn/keys/<id>/credentials/generate-ice-servers`
    (`ttl` 24 h, cached and reused until less than 1 h is left) and passes back only TURN URLs
    with credentials. **Port 53 URLs are dropped**: browsers block that port, and with
    non-trickle gathering a dead URL would only add a timeout. This is the app's only outbound
    HTTP request, and it runs in the main process (the renderer's CSP allows none).
  - **Custom TURN** (e.g. coturn): static URL + username + password.
- **Storage:** `src/main/secure-store.js` validates the settings (URL schemes, lengths, "RELAY_ONLY
  needs TURN", HOLD_OPEN time) and writes them encrypted with Electron `safeStorage` (Windows DPAPI) to
  `userData/network.bin`, using an atomic write. The renderer only talks to it over IPC.
  New settings apply to the **next** link.
- **Relay-only mode** → `iceTransportPolicy: 'relay'`: our payload contains only relay candidates,
  so the peer sees the TURN server's IP, never ours. If no relay candidate can be gathered, no
  payload is produced (it could never connect) and the user is pointed to TEST_TURN.
- **TEST_TURN** gathers with `iceTransportPolicy: 'relay'` and reports success with timing, or
  the server's error (e.g. `401 Unauthorized`) from `icecandidateerror`.
- Live link stats in the KERNEL_LOG header: route, RTT, up/down bitrate, packet loss.
- Guide for running your own `coturn`: [TURN.md](TURN.md).

### 5.6 NAT_CHECK and HOLD_OPEN (direct links through NATs)

- **NAT_CHECK** (`net/nat-check.js`) asks the STUN servers from one socket. Chromium reports one
  srflx candidate per distinct mapping, so two candidates for the same base mean a symmetric
  NAT (TURN needed). One mapping only counts as "cone" if each server also answered when asked
  on its own (checked in parallel). Verified against a raw STUN client and RFC 5780 tests, and
  in `test/e2e/nat-check.test.js` with fake STUN servers that play cone, symmetric and blocked.
- **Why HOLD_OPEN exists:** most home NATs map ports independently of the destination but
  *filter* by address and port: a packet only gets in from an address we sent to recently.
  With copy-paste signaling the answerer starts its checks the moment it makes the answer, but
  the offerer only starts once its user pastes that answer, often a minute later. Chromium
  stops checking after ~15 s without replies, the answerer's NAT closes the hole, and the
  offerer's checks then bounce off it: "ICE failed" between two NATs that could link directly.
  Same-machine tests never show it, because there is no NAT in between.
- **HOLD_OPEN** (`PeerSession.holdOpen()`, driven by `Connection` every 5 s while the answerer
  waits): when no candidate pair is being checked any more, the offer's candidates are added
  again with a higher `generation` (and no `ufrag`, so Chromium fills in the current one).
  Chromium keeps one connection per remote address and only replaces it for a newer
  generation, so this restarts the checks, and with them the hole. It stops once the link is
  up or after the configured time (Settings → NETWORK, OFF / 30 s – 5 min, default 2 min).
  While it runs, an early ICE "failed" does not end the attempt; a DTLS failure still does.
- **Side effect handled:** after that, an ICE restart's candidates would be older than the
  connections HOLD_OPEN left behind, and Chromium would keep the stale ones (no working pair
  with the new credentials: measured). So once HOLD_OPEN has run, every later remote
  candidate, in-band or in a new remote description, is re-generationed above them as well.

## 6. Verification code (SAS)

Each side takes both DTLS fingerprints from the SDP (`a=fingerprint`), sorts them, and hashes
`"cryptchat-sas-v1\n" + fp1 + "\n" + fp2` with SHA-256. Bytes 0–3 pick 4 words from a frozen
256-word list (`security/words.js`), and byte 4 mod 100 gives 2 digits. Example:
`GALAXY-ACID-TYPHOON-NEPTUNE-23`.

- **Why it works:** DTLS only completes if each certificate matches the fingerprint the *other*
  side received. A man-in-the-middle has to use his own certificates, so A hashes (A, M1) and B
  hashes (M2, B), and the codes differ.
- **Why 4 words + 2 digits (~38 bits) and not 3 words:** the attacker commits to M2 before he
  sees B's fingerprint, then has to grind M1 until the codes collide. 30 bits would be hours of
  work, 38 bits is not feasible while the users wait.
- **UI:** once linked, the REMOTE_PAYLOAD section turns into `3. VERIFY_CODE` with **MATCH**
  and **MISMATCH**. The chat header shows `[ UNVERIFIED ]` / `[ VERIFIED ]`. MISMATCH terminates
  the link on both sides.
- If payloads are altered so that a fingerprint no longer matches the real certificate, DTLS
  fails. The log says so explicitly ("SECURE HANDSHAKE (DTLS) FAILED … possible tampering")
  instead of the generic ICE error.

### 6.1 Contacts: verify once, then one-line codes

There is no server that could bring two people together, so every call still needs one code each way
through a messenger: addresses change, and somebody has to deliver the new ones. For a saved contact
the code shrinks from ~2.9k to about 132 characters, and there is nothing to read aloud.

**Adding** (`security/contacts.js`) is offered on a link this side has verified, and needs a yes on both
sides (`contact-ask` / `contact-yes` / `contact-saved`, or `contact-no`). Each side sends a random 32-byte
nonce through the tunnel. The shared key is HKDF-SHA-256 over both nonces, bound to the two DTLS
fingerprints of that link. `contact-ready` tells the peer that this version knows contacts.

**The key** goes to the main process (`src/main/contacts.js`), which stores it encrypted (safeStorage,
DPAPI) and never gives it back: the page can only ask to seal or open a code. Malware running as the
same Windows user could still get it. Then delete the contact and add each other again.

**The code** (`net/contact-code.js`):

```
CC2.<base64url( iv | AES-256-GCM( kind, [offer tag], fingerprint, ufrag + pwd, addresses ) | tag )>
```

- It carries only what changes per call. The rest of the SDP is constant, because this first
  offer/answer opens just the DataChannels. The media slots are negotiated in-band right after
  (`PeerSession`, `dataFirst`), and `connected` is reported once they are there.
- Up to 8 UDP addresses, relay and public ones first. RELAY_ONLY works as before: only relay
  addresses are gathered, so only those are sent.
- **Why it counts as verified:** only the contact has the key, and the sealed code contains the
  certificate's fingerprint. Whoever carries the code can neither read it nor swap the fingerprint.
- Which contact a code is from is found by trying the saved keys: nothing in it identifies anyone.
- The author's side (`a` / `b`) is authenticated too, so our own code cannot be handed back to us. An
  answer carries a 4-byte tag of its offer, so a reply to an older call is recognized.
- Both sides need v0.2.8 or newer. Without that, ADD_CONTACT does not appear.

## 7. Audio design

### Microphone

- `getUserMedia({ audio: { deviceId, echoCancellation, noiseSuppression, autoGainControl } })`.
  Each processing option can be toggled in settings (AUDIO_DSP). The mic is sent mono and
  voice-tuned; stereo and a higher bitrate apply only to system audio (see below).
- Toggle mic = `track.enabled = false`. The track keeps running, so unmuting is instant.
- **JOIN_MUTED** mutes before the mic opens, so not one packet of voice goes out. It is undone after the
  call unless the user touched the mic button.
- Push-to-talk (`Voice.talkMode = 'push'`) is a second gate behind mute: `transmitting` = not muted and
  the key is held, plus RELEASE_DELAY so the last syllable is not cut off. The `state` message carries
  mute only, so the peer does not see the mic icon flicker with every press.
- **INPUT_VOLUME and VOICE_GATE** (`mic-chain.js`) sit between the captured track and the sender, after
  Chromium's echo and noise removal, in an AudioWorklet so a busy window cannot make the voice stutter.
  The chain exists only once one of them is used; otherwise the captured track goes out untouched.
  Mid-call it is put in with `replaceTrack`, without opening the mic again. It adds 10 ms of its own, so the
  gate opens before the sound that opened it. The gate closes after 0.3 s below its level (3 dB
  hysteresis). Push-to-talk bypasses it: holding the key is the gate.
- **TEST_MIC** (`mic-test.js`) uses its own capture, or a clone of the running one during a call, so the
  peer never hears it. Playback comes after recording, not live: live would howl on speakers. The last
  10 s are kept in memory only. Closing Settings, changing the tab or the panic key closes the mic.
- Device hot-swap via `devicechange` + `replaceTrack`.
- Captured only during a call, never at startup. Chromium normally hides device names until
  capture is allowed, but our permission check handler already grants `media` to our own
  origin, so `enumerateDevices()` returns the names without opening the mic. If a system hides
  them anyway (`Microphone.labelsHidden`), the lists refresh once the first call captures.

### System audio (replaces the VB-Cable setup)

- Electron's display-media handler can return `audio: 'loopback'` on Windows, which captures
  everything the PC plays, without any virtual cable driver.
- **Echo problem, solved:** full-system loopback would also capture *our own playback* (the
  peer's voice) and send it back to them. The `restrictOwnAudio: true` constraint on
  `getDisplayMedia()` excludes our process's audio. Measured in the phase 6 spike (Electron 44):

  | Capture | Our own tone (1 kHz) | Another app's tone (2.5 kHz) |
  |---|---|---|
  | plain loopback | −45 dB (captured → echo) | −33 dB |
  | `restrictOwnAudio: true` | −126 dB (gone) | −32 dB (kept) |

  No native module and no virtual cable needed.
- System audio goes on its **own** transceiver (5.2), separate from the mic, with DSP off
  (no echo cancellation / noise suppression / AGC, which would ruin music).
- **Hi-fi:** the system-audio sender is capped at 128 kbps, and Opus is stereo. Stereo is
  enabled by adding `stereo=1; sprop-stereo=1; maxaveragebitrate=128000` to that m-line's Opus
  `fmtp` in every **remote** description before `setRemoteDescription()` (`net/sdp.js`). Remote
  SDP is our own input, so this is not the local-SDP munging that Chromium restricts.
  The mic stays mono, voice-tuned.

### Remote side

- One `<audio>` element per remote audio track. Deafen = mute all remote playback **and** mute
  your own mic (Discord semantics). The state is sent to the peer over `control`.
- **Output device** (`media/speakers.js`): every playback element registers with `Speakers`,
  which applies the AUDIO_OUT choice via `setSinkId()` (now and on every change). It falls
  back to `default` when the device disappears.
- **Volumes** (`media/volume.js`): the peer's voice and their system audio each have their own
  0–100% level on the media element, remembered per PC. There is no boost above 100%: that would
  need Web Audio playback, which weakens Chromium's echo cancellation for speaker users.
- Speaking indicator: `AnalyserNode` RMS with a threshold, used for both local and remote cards.

## 8. Screen share

- The main process lists sources via `desktopCapturer.getSources` and the renderer shows a
  **terminal-styled source picker** (screens + windows with thumbnails).
- The pick is passed back through `setDisplayMediaRequestHandler`, and the renderer simply calls
  `navigator.mediaDevices.getDisplayMedia()`. This is the modern API. A selection is
  **single-use and expires after 10 s**, so `getDisplayMedia()` can never capture something the
  user did not just pick. Our own windows are excluded from the list.
- Quality presets (`media/screen.js`):

  | Preset | `contentHint` | fps | max bitrate | degradation |
  |---|---|---|---|---|
  | TEXT/CODE | `detail` | 30 | 4 Mbps | maintain-resolution |
  | MOTION/GAMES | `motion` | 60 | 8 Mbps | maintain-framerate |

- **Codec.** The screen transceiver negotiates codecs in the order **AV1 → VP9 → VP8 → H.264**
  (`setCodecPreferences` on both sides). The encoder is then picked per share with
  `RTCRtpEncodingParameters.codec`, which switches codecs **without renegotiation**. Settings →
  VIDEO → SCREEN_CODEC: `AUTO` (default) or a fixed codec. Measured on a 1080p text +
  60 fps motion test window, sending side i5-13500H / Intel Xe:

  | Codec (encoder) | 1 Mbps, TEXT/CODE | 3 Mbps, TEXT/CODE | 3 Mbps, MOTION |
  |---|---|---|---|
  | VP8 (software) | 14 fps, text PSNR 37.0 dB | 29 fps, 41.7 dB | downscaled to 1428 px, 26.2 dB |
  | VP9 (Intel hardware) | 30 fps, 37.7 dB | 30 fps, 47.5 dB | full res, 44.7 dB |
  | **AV1** (software, libaom) | **30 fps, 42.9 dB** | **30 fps, 48.8 dB** | **full res, 46.8 dB** |
  | H.264 (Intel hardware) | 30 fps, 27.8 dB | 29 fps, 43.3 dB | downscaled, 20.8 dB |

  AV1 costs ~13 ms of CPU per 1080p frame here. `contentHint = 'text'` made no measurable
  difference over `'detail'`.
- **CPU safety net (AUTO).** Every 2 s the sender reads `qualityLimitationReason`. After about
  6 s of `cpu`, it steps down to the next negotiated codec (AV1 → VP9 → VP8) and remembers that
  for the rest of the session. Verified with WebRTC's simulated-overuse field trial.
- **Live stats** over the feed: `TX AV1 (software) 1904×1012@30 · 0.98 Mbps · LIMIT: BANDWIDTH`
  on the sender, and `RX … · LOSS x%` on the viewer. A bad picture can then be traced to bandwidth,
  CPU or packet loss.
- The peer is told `{ type: 'share', active, audio }` over `control`, which shows or hides the
  feed. A frozen receiver track alone is not a reliable signal.
- If the shared window closes, the capture track ends and the broadcast stops by itself.
- **Switching source** (SWITCH) calls the same `start()` on a running broadcast. The new capture
  is put on the senders with `replaceTrack()` **before** the old one is stopped, so the sender
  never holds an ended track and the viewer sees a cut, not a stop. The `share` state is resent,
  so turning audio off during a switch hides the viewer's SYS_VOL.
- `[FULL]` → Fullscreen API on the screen box (double-clicking the video does the same).
- `[ PIP ]` → native `video.requestPictureInPicture()`. It works in Electron and floats
  always-on-top, so no custom window is needed.

## 9. Camera

- `media/camera.js`, on its own `camera` slot. The camera opens only when the user presses
  TOGGLE_CAM and closes with it or with the call. Being on is never remembered.
- Captured at up to 1080p30. CAMERA_QUALITY (1080p / 720p / 480p) limits what is *sent*
  (`scaleResolutionDownBy`), so a change applies at once and does not reopen the camera.
  Max bitrate 3.5 / 2 / 0.8 Mbps, `maintain-framerate`: sharpness gives way before motion.
- The mic and the camera carry the same stream id, so the receiver keeps lips and voice in sync.
- The sender sees itself mirrored; the peer gets the picture as it is.
- **Codec: VP9 → H.264 → VP8.** Not the screen-share order: measured on camera-like content (photo
  texture, motion, sensor noise) at 1080p30, i5-13500H, PSNR against the clean picture:

  | Codec (encoder) | 0.4 Mbps | 1.2 Mbps | 4 Mbps | full resolution after |
  |---|---|---|---|---|
  | **VP9** (Intel hardware) | **1080p, 41.2 dB** | 1080p, 41.6 dB | 1080p, 41.0 dB | < 2 s |
  | H.264 (hardware) | 720p, 38.4 dB | **1080p, 42.6 dB** | **1080p, 42.7 dB** | < 2 s |
  | AV1 (software) | 540p, 35.8 dB | 720p, 38.7 dB | 1080p, 40.2 dB | > 10 s |
  | VP8 (software) | 270p, 33.1 dB | 360p, 34.6 dB | 540p, 36.2 dB | not reached |

- **Shared engine** (`media/video-link.js`): encoder choice, the CPU fallback and the statistics are
  the same code for the screen and the camera.
- **Slow links.** WebRTC lowers the resolution in small steps and climbs back. Two things needed help,
  both found by sending a call through a rate-limited UDP proxy:
  - *Idle slots are switched off* (`encoding.active = false`, `park()`). An unused audio sender still
    has its bitrate reserved: the empty system-audio slot kept ~200 kbps away from the video, which
    on a slow link left the camera at its 30 kbps minimum for good. Screen share gains from this too.
  - *Sudden collapse* (`media/budget.js`). From 3 Mbps to 250 kbps, WebRTC alone froze the picture and
    broke up the voice for 6–12 s. The camera now checks its bitrate budget twice a second and
    drops to 540p or 360p at once, then goes up one step at a time: about 3 s of trouble.
- With a screen share running, the screen has priority `medium` and the camera `low`: WebRTC gives the
  screen twice the camera's part of a tight link.
- The slot is optional. With a peer on v0.2.6 or older the call works and TOGGLE_CAM stays disabled.
- Tests use Chromium's fake cameras, never a real one.

## 10. Message protocol (DataChannels)

All messages are JSON with a version and a type:

```json
{ "v": 1, "type": "chat",    "id": "uuid", "alias": "NEO", "text": "hello" }
{ "v": 1, "type": "profile", "alias": "NEO" }
{ "v": 1, "type": "bye" }
{ "v": 1, "type": "state",   "mic": true, "deaf": false }
{ "v": 1, "type": "share",   "active": true, "audio": true }
{ "v": 1, "type": "camera",  "active": true }
{ "v": 1, "type": "contact-ask", "nonce": "base64" }   // also -ready, -yes, -saved, -no (6.1)
{ "v": 1, "type": "sdp",   "description": { "type": "offer", "sdp": "..." } }
{ "v": 1, "type": "ice",   "candidate": { ... } }
```

- Unknown `type` or `v` → ignore and log. Size limits are enforced, and over-long messages are
  dropped.
- Chat text is always rendered with `textContent`, **never** `innerHTML`. This prevents XSS from
  the peer.
- Aliases are sanitized (length, charset) on both sides: `A–Z 0–9 _ . -`, max 16 characters.
- Chat text: control characters and bidi overrides (e.g. U+202E) are stripped, max 2000 chars.
  Messages are timestamped with the **local receive time**, because the peer's clock is not
  trusted.

## 11. File transfer

```
sender                                   receiver
  │ control: file-offer {id,name,size} ──▶ │  chat line: ACCEPT / DECLINE
  │                                        │  ACCEPT → main: create Downloads\CryptChat\<name>.part
  │ ◀── control: file-accept {id} ──────── │
  │ opens DataChannel "file:<id>"          │
  │ ── 64 KB binary chunks ──────────────▶ │  main: append to .part (strictly in order)
  │ ◀── {type:'ack', bytes} every 1 MB ──  │  (bytes actually written to disk)
  │ ── {type:'end', bytes} ──────────────▶ │  main: size check → rename → Mark-of-the-Web
  │ ◀── {type:'done'} ──────────────────── │
```

- **One DataChannel per transfer** (opened in-band over the existing SCTP link, so no
  renegotiation). Transfers run in parallel and never block chat or control messages.
- **No size limit, flat memory.** The sender reads the file as a stream. It pauses while the
  channel buffer is above 4 MB **or** more than 16 MB are sent but not yet acknowledged as
  *written* by the receiver. A slow disk on the other side therefore slows the sender instead of
  filling the receiver's RAM.
- **Disk is the main process's job** (`src/main/file-receive.js`), over IPC
  (`cc.files.open/write/close/abort/reveal`). The renderer never gets a file path or `fs` access.
  - The peer-supplied name is reduced to a safe Windows file name: path parts removed,
    reserved names (`CON`, `NUL`, …) and forbidden or bidi characters replaced. A transfer can
    never write outside `Downloads\CryptChat`.
  - Data is written to `<name>.part`, which is reserved atomically (`wx`). It is renamed only if
    the byte count is exact. Existing files are never overwritten (`name (1).ext`).
  - Finished files get `Zone.Identifier` (ZoneId=3), so SmartScreen treats them like any
    other internet download.
  - The free disk space is checked before accepting (keeping a 256 MB margin).
  - On cancel, link loss, window reload/crash or app quit, `.part` files are deleted.
  - Disk errors become short reasons without paths (`friendlyFsError`): Node's own text has
    the full path with the Windows user name, and the reason is also sent to the peer.
    Tested with a faked full disk and a refused folder (`test/e2e/file-errors.test.js`).
- **Integrity:** DTLS authenticates and encrypts every chunk, and the channel is reliable and
  ordered. The exact byte count is checked before the rename. No extra hash is needed.
- **UI:** transfers are lines in the chat (`[ + ]` button or drag & drop). Programs and scripts
  get a warning before ACCEPT. Progress shows bar, %, speed and ETA. OPEN_FOLDER on receipt.

## 12. Notifications

- **Sounds** (`media/sounds.js`): synthesized with Web Audio, so there are no sound files. One
  `AudioContext`, routed to AUDIO_OUT through `Speakers` (`AudioContext.setSinkId`).

  | Sound | Character | Played for |
  |---|---|---|
  | `message` | soft two-note triangle chime + echo | chat message, incoming file, file received |
  | `console` | square-wave arpeggio through a bit-crusher | warn/err log lines, link up / restored |
  | `disconnect` | falling detuned saw, closing filter, gated stutter | peer terminated, link lost, ICE/DTLS failed |
  | `ui` | noise tick; `on`/`off` add a rising/falling blip | every button; mic/deafen; screen share on/off |

  Event sounds requested within 150 ms are merged, and the highest priority wins
  (disconnect > console > message). So "peer terminated" plays one alarm, not alarm + system
  sound. `renderSound()` renders offline for tests (audible, no clipping, short) and for previews.
- **Attention** (`ui/attention.js`): `mark(elements, { tone })` adds `is-unseen` + a tone class
  (accent / warn / danger). While the window is unfocused the glow stays. Once focused, it fades
  after 3 s. If the window is in the background, the taskbar button flashes until focus
  (`window:flash` IPC → `BrowserWindow.flashFrame`).
- **Wiring** (`ui/notifications.js`) listens to existing events only (chat, transfers,
  connection `ended` / `phase`, log entries, voice and screen-share state). Log entries carry
  `notify` (default true). Messages that only confirm the user's own action pass
  `{ notify: false }`, and `ended` has a `reason`, so our own TERMINATE_LINK (`local`) never
  raises an alarm.

## 13. UI

The default TERMINAL theme has the same 4-panel layout as the original:

```
┌ CONNECTION_MATRIX ─────────┐┌ A.V._INTERFACE ──────────────────────┐
│ 1. LOCAL_PAYLOAD           ││ [L] LOCAL_USR  🎙🎧  [R] REMOTE_USR 🎙🎧│
│ [GENERATE_PAYLOAD][NAT]    ││ MIC_SRC [............]                │
│ 2. REMOTE_PAYLOAD          ││ [TOGGLE_MIC][DEAFEN][SHARE_SCR]       │
│ [EXECUTE_CONNECT]          ││ ┌ remote screen ──────────── [PIP] ┐  │
├ ENCRYPTED_CHAT ────────────┤│ └──────────────────────────────────┘  │
│ > SET ALIAS                │├ KERNEL_LOG ──── LINK: … [COPY_LOG] ───┤
│ [ messages ]               ││ [time] ...                            │
│ > TYPE MESSAGE [SEND]      ││                                       │
└────────────────────────────┘└───────────────────────────────────────┘
```

- `<html lang="en">`. This fixes the `PİP` dotted-İ bug that `text-transform: uppercase`
  produced under a Turkish system locale.
- All strings, including logs, are in English.
- Colors live in CSS custom properties in `theme.css`.
- Window: opens at 1160×700 content, minimum 1100×660 (978×563 on small screens), size and
  position remembered (`src/main/window-state.js`). In
  TERMINAL the left column stays 352px.
- **Themes** (`ui/theme.js`, Settings → APPEARANCE, stored in `cc.appearance`). TERMINAL is the
  default and STAGE is a calmer one. A theme is `data-theme` on `<html>`:
  - *Look and layout*: `stage.css` overrides the tokens and rearranges the same HTML with grid
    areas. Nothing in it applies to TERMINAL.
  - *Wording* (`ui/labels.js`): the HTML and the code are written in the terminal wording. Static
    text is marked `data-label`, code uses `setLabel()`; the plain versions sit in one table, and a
    theme change rewrites what is on screen. A new label needs an entry there: `theme.test.js`
    fails if terminal wording is left in STAGE. Log messages stay technical, but the controls they
    mention get their plain names. COPY_LOG always uses the terminal wording.
  - *Shared screen* (`ui/screen-view.js`): STAGE has no empty screen area. A share moves the picture
    into the large area (`data-screen="here"`), into a PiP window, or stays a single line, as
    chosen in Settings. Chromium opens PiP only after a click, but here the peer starts it, so the
    main process makes that one call with a user gesture (`window:open-pip`).
- **COPY_LOG** (`core/log-report.js`): the log as text for bug reports. Masking does not depend
  on HIDE_IP_AND_PAYLOAD: IPs, STUN/TURN hosts and payloads by pattern, and personal details by
  marking. Modules wrap file names, window titles and aliases in `secret()` when they log;
  KERNEL_LOG shows them, COPY_LOG writes `[hidden]`. Marking beats pattern matching here: a
  one-letter alias would otherwise blank every matching letter. The newest lines are kept if
  the log is over the 64 KiB clipboard limit.

- **ASK_BEFORE_CLOSING:** the page tells the main process when a call is up; `close` is then held back once
  and the page shows the question. A second try (after 1 s, so a double click is one try) always goes
  through, and a window whose page hangs is destroyed, so nobody gets locked in. Windows shutting down is
  not held up.

### 13.1 Hotkeys

Settings → HOTKEYS: push-to-talk, mic, deafen, camera, panic key. None is set by default.

- **Why not `globalShortcut`:** it reports presses but no releases (push-to-talk needs them), and it
  takes the key away from every other program.
- **Instead** the main process polls `GetAsyncKeyState` every 15 ms (`src/main/hotkeys.js`), only for the
  keys that are part of a hotkey. No keyboard hook, no other key is read, nothing is stored, and with
  no hotkeys there is no timer. Other programs still receive the key. Mouse side buttons work too.
- **koffi** makes that one Windows call. It is the only runtime dependency. If it is missing or
  blocked (Smart App Control), hotkeys use the window's own key events and work only while CryptChat
  is in front; Settings says so.
- The page gets `{ vk, down }` and decides what it means (`input/hotkey-matcher.js`): extra keys do not
  matter, so push-to-talk works while running with W and Shift, and the longer hotkey wins (Ctrl+M
  never fires M).
- A hotkey that would write text waits while a text field in CryptChat has the focus. With such a hotkey
  set, the chat field is not focused by itself when the call starts.
- Push-to-talk cannot be on without a key, and removing its key mutes the mic instead of opening it.
- Windows may not report keys while a program that runs as administrator is in front, unless
  CryptChat runs as administrator too.
- **PANIC_KEY** (`ui/panic.js`) hides the window, deafens, stops the camera and the share, closes PiP and
  silences notifications; the call stays up. The same key, or starting CryptChat again, brings the
  window back, still deafened.
