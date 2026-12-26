# CryptChat — Release notes

What changed in each version, newest first. Versions follow `MAJOR.MINOR.PATCH`: every commit
bumps PATCH, and a bigger milestone bumps MINOR. Dates are YYYY-MM-DD.

| Version | Date | In one line |
|---|---|---|
| [**v0.2.12**](#v0212--calmer-calls) | 2026-12-26 | Join calls muted, a question before closing the window during a call |
| [v0.2.11](#v0211--microphone-test) | 2026-12-26 | Microphone test, input volume and voice gate |
| [v0.2.10](#v0210--hotkeys) | 2026-12-26 | Hotkeys with push-to-talk and a panic key, settings in tabs |
| [v0.2.9](#v029--new-logo) | 2026-12-25 | New logo: a skull with a gaming headset |
| [v0.2.8](#v028--contacts) | 2026-12-25 | Contacts: verify once, then call with one short line each way |
| [v0.2.7](#v027--camera) | 2026-12-25 | Camera up to 1080p, better video on slow links |
| [v0.2.6](#v026--stage-theme) | 2026-12-25 | STAGE: a second, calmer theme, chosen in Settings |
| [v0.2.5](#v025--tidy-repository) | 2026-10-29 | Internal working notes out of the repository |
| [v0.2.4](#v024--release-polish) | 2026-10-29 | New README, MIT license, COPY_LOG, clearer errors, no mic at startup |
| [v0.2.3](#v023--layout-polish) | 2026-10-18 | NAT_CHECK next to GENERATE_PAYLOAD, narrow left column again, larger minimum window |
| [v0.2.2](#v022--direct-links-through-nats) | 2026-10-18 | NAT_CHECK, HOLD_OPEN for direct links between home NATs, bigger window |
| [v0.2.1](#v021--privacy-mode) | 2026-10-17 | Hide IPs and payloads on screen (for streaming) |
| [v0.2.0](#v020--quality-of-life) | 2026-10-16 | Speaker choice, volume sliders, notifications with sounds, switch the shared screen live |
| [v0.1.2](#v012--test-suite) | 2026-10-16 | Test suite + CI; two bugs fixed (lost goodbye, mic re-opening) |
| [v0.1.1](#v011--sharper-screen-share) | 2026-10-15 | AV1 screen share: twice the frame rate on slow links; live stats |
| [v0.1.0](#v010--first-pre-release) | 2026-10-15 | First pre-release: calls, chat, screen, files, TURN, verification |

---

## v0.2.12 — Calmer calls

*2026-12-26*

**Highlights**
- **Join muted:** every call can start with your mic off.
- **No more hanging up by accident:** closing the window during a call asks first.

Both are in the new `[ ⚙ ]` → CALLS tab.

**Added**
- JOIN_MUTED, off by default. If you never unmute, your mic is back to normal after the call. Push-to-talk
  does not use it: you start silent anyway, and the key works right away.
- ASK_BEFORE_CLOSING, on by default. The question also says when a file is still being transferred. It
  goes away by itself if the call ends meanwhile, and does not appear after the panic key.

**Fixed**
- If the page hangs, closing the window now works. During a call it may take a second try.

**Compatibility**
- Calls with older versions still work.

---

## v0.2.11 — Microphone test

*2026-12-26*

**Highlights**
- **Test your microphone** before a call: see its level, then hear yourself as your peer would.
- **Input volume** and a **voice gate** that keeps keyboard and fan noise out of your pauses.

All of it is in `[ ⚙ ]` → VOICE_VIDEO → MICROPHONE.

**Added**
- TEST_MIC works with or without a call, also while you are muted; your peer never hears the test. It
  plays back up to the last 10 seconds. The recording stays in memory and is dropped afterwards.
- INPUT_VOLUME from 0 to 200%. Loud peaks are rounded off instead of crackling.
- VOICE_GATE, off by default. The line on the level meter shows where it is. Push-to-talk does not use it.
- MIC_SRC can be chosen in Settings too.

**Fixed**
- With a letter as the push-to-talk key, holding it right after connecting wrote into the chat instead
  of opening the mic. The chat field no longer takes the focus by itself in that case.

**Compatibility**
- Calls with older versions still work. At 100% with the gate off your voice is sent exactly as before.

---

## v0.2.10 — Hotkeys

*2026-12-26*

**Highlights**
- **Hotkeys** that work while you are in a game or another program: push-to-talk, mic, deafen,
  camera and a panic key. Set them in `[ ⚙ ]` → HOTKEYS, with the keyboard or the mouse side buttons.
- **Settings have tabs** now.

**Added**
- TALK_MODE: open mic, or push-to-talk with a RELEASE_DELAY so the end of a sentence is not cut off.
- PANIC_KEY hides the window and turns off sound, mic, camera and screen share. The call stays up.
  The same key brings the window back.
- No hotkey is set by default. CryptChat asks Windows only about the keys you set, and other programs
  still receive them.

**Changed**
- CryptChat has its first runtime dependency, koffi, to read the state of those keys. Without it
  hotkeys work only while the CryptChat window is in front.
- `start.cmd` installs dependencies whenever some are missing, not only on the first run.

**Compatibility**
- Calls with v0.2.9 and older still work.

---

## v0.2.9 — New logo

*2026-12-25*

**Changed**
- New logo and app icon: a purple skull with a green gaming headset, on a transparent background.
- The icon is drawn from a vector at every size from 16 to 256 px, with new sizes for 125% and 150%
  display scaling.
- New README banner in the same style.
- `npm run icons` builds the icons and the banner from `assets/logo.svg`.

---

## v0.2.8 — Contacts

*2026-12-25*

**Highlights**
- **Contacts without a server.** Verify a friend once and save them. Later calls start already
  verified, with nothing to read aloud.
- The code for a contact is one line of about 130 characters instead of about 2900. It is still one
  code each way per call, sent through any messenger.

**Added**
- ADD_CONTACT, on a verified link. Both sides have to agree.
- CONTACTS, next to GENERATE_PAYLOAD: call, rename or delete a contact.
- Codes for contacts are sealed with a key that only the two of you have. The keys are encrypted on
  disk with Windows DPAPI, and once saved the page cannot read them back.
- Clear messages for a code from somebody who is not in your contacts, for your own code and for a
  reply to an older call.

**Changed**
- A call to a contact connects first and sets up voice and video inside the encrypted link.
- COPY_LOG masks contact codes too.
- Control messages can be up to 64k characters (16k before), so PCs with many network adapters fit.

**Compatibility**
- Calls with v0.2.7 and older still work. Contacts need v0.2.8 on both sides.

---

## v0.2.7 — Camera

*2026-12-25*

**Highlights**
- **Camera**, up to 1080p at 30 fps. It is off until you press TOGGLE_CAM, in every call, and
  closes with the call.
- On a slow link the picture gets softer step by step instead of freezing, and climbs back by
  itself.

**Added**
- The picture is on the person's card: large while nobody shares a screen, a thumbnail next to a
  shared screen. Double-click your peer's picture, or press [FULL], for fullscreen.
- Settings → CAMERA: CAMERA_SRC and CAMERA_QUALITY (1080p, 720p or 480p). Both can be changed
  during the call without a gap.
- Codec order for cameras, measured on camera-like content: VP9, H.264, VP8.
- Tests open their windows outside the screen and never take the focus. `--visible` runs the ones
  that need to be on the screen.

**Changed**
- Payloads are about 300 characters longer, because they describe the camera too.
- Screen share and camera use the same code for encoder choice, CPU fallback and statistics. On a
  tight link the shared screen gets the larger part.

**Fixed**
- The unused system-audio channel kept about 200 kbps reserved, which held video back on slow
  links. Screen share benefits too.

**Compatibility**
- Calls with v0.2.6 and older still work. The camera needs v0.2.7 on both sides.

---

## v0.2.6 — Stage theme

*2026-12-25*

**Highlights**
- A second theme, **STAGE**: soft dark grey, plain wording, chat bubbles. Choose it in
  `[ ⚙ ]` → APPEARANCE. CryptChat still opens in the terminal theme by default.

**Added**
- APPEARANCE settings with THEME (TERMINAL or STAGE). The choice applies at once and is
  remembered.
- In STAGE the shared screen takes space only while the peer is sharing. The rest of the time the
  chat and the people in the call are large. A setting decides what a new share does: show it in
  the window, open it in a floating window, or only say that it started. Hide, Show here and Open
  in window change it during the call.
- In STAGE the connection panel shrinks to the code and Hang up once the link is verified.
- HOW_TO_USE has a section on themes, and uses the names of the current theme.

**Changed**
- KERNEL_LOG and the chat stay at the newest line when their size changes, in both themes.
- ARCHITECTURE.md matches the code again (file tree, diagram, module roles) and describes themes.

---

## v0.2.5 — Tidy repository

*2026-10-29*

**Changed**
- The internal working notes (`docs/TODO.md`, `docs/ROADMAP.md`) are no longer part of the
  repository. Known bugs and planned features move to
  [GitHub Issues](https://github.com/kylehesi/cryptchat/issues); the README links there.
- Links to the removed notes are fixed in the README, ARCHITECTURE.md and the pull request
  template.

---

## v0.2.4 — Release polish

*2026-10-29*

**Highlights**
- CryptChat is now under the **MIT License** (it was GPL-3.0 up to v0.2.3).
- A new README with a screenshot and what sets CryptChat apart.
- Bug reports in one click (**COPY_LOG**), and error messages that say what to do.

**Added**
- **[ COPY_LOG ]** in the KERNEL_LOG header copies the whole session log for a bug report, with
  versions on top. IP addresses, STUN/TURN hosts, payloads, file names, shared window titles and
  aliases are always masked (even with HIDE_IP_AND_PAYLOAD off); the screen still shows them.
  The bug report form now asks for it.

**Changed**
- **License: MIT** instead of GPL-3.0, for this version on. Use, change and share CryptChat
  freely; keep the copyright notice. Versions up to v0.2.3 stay under GPL-3.0.
- New README: banner, screenshot, features, download, how it works, security, docs.
- **Clearer error messages.** Each says what happened and what to do:
  - your own OFFER pasted back ("That is your own OFFER…"),
  - both sides pressed GENERATE_PAYLOAD,
  - an old ANSWER after TERMINATE_LINK,
  - a damaged payload (instead of the browser's exception text),
  - an OFFER from an incompatible version.
  Microphone, speaker and screen capture errors explain the cause (another app holds the mic,
  Windows privacy settings, a protected window...) and keep the exact error name for bug
  reports. "ICE failed" now points to NAT_CHECK.
- Starting CryptChat while it is already running (say, a double-clicked shortcut) brings the
  open window to the front instead of starting a second copy on the same settings.
- The microphone no longer opens for a moment at startup (the Windows mic indicator used to
  flash). Device names are read without capturing; the mic only opens during a call.
- Dependabot watches the dependencies: weekly for npm (Electron in its own pull request),
  monthly for GitHub Actions.

**Fixed**
- A disk error while receiving a file (disk full, no write permission) sent the full local
  path, including the Windows user name, to the peer and the log. Both now get a short reason
  like "Not enough free disk space."
- Switching MIC_SRC to a microphone that cannot start, during a call, failed silently. It now
  says why and keeps the previous mic.

---

## v0.2.3 — Layout polish

*2026-10-18*

**Changed**
- **NAT_CHECK** moved from the CONNECTION_MATRIX header to the button row, next to
  GENERATE_PAYLOAD. The left column is back to its narrow 352px.
- The window can no longer be shrunk below 1100×660 (it opens at 1160×700). Only screens too
  small for that go lower, never below the old compact 978×563.

---

## v0.2.2 — Direct links through NATs

*2026-10-18*

**Highlights**
- Press **[ NAT_CHECK ]** before exchanging payloads to know whether you need TURN.
- Two home NATs now link directly even if the ANSWER takes a minute or two to come back
  (**HOLD_OPEN**). Before, that ended in "ICE failed" after ~15 s.

**Added**
- **[ NAT_CHECK ]** in the CONNECTION_MATRIX header: before exchanging payloads, it tells you
  whether your network can connect directly or needs TURN. Two STUN servers are asked for your
  public address from the same socket: the same port for both (cone NAT) is green, a different
  port per server (symmetric NAT) or no answer (UDP blocked) is red without TURN and yellow with
  it. CGNAT (100.64.x.x) and public IPv6 are mentioned too. The verdict goes to KERNEL_LOG and
  the button's tooltip.
- **HOLD_OPEN** (Settings → NETWORK, default 2 min, OFF / 30 s – 5 min): after you send your
  ANSWER, your side keeps checking the peer's addresses until they inject it, so your NAT stays
  open for them. Before, Chromium gave up after ~15 s, and if the peer pasted later, two home
  NATs that could link directly ended in "ICE failed". While it runs, an early ICE failure no
  longer ends the attempt; a DTLS (tampering) failure still does at once.
- **[×]** in the REMOTE_PAYLOAD box clears a pasted payload, also while HIDE_IP_AND_PAYLOAD
  hides it.

**Changed**
- Bigger window: it opens at 1160×700 (shrunk to fit small screens) and remembers its size,
  position and maximized state. The left column is 480px wide to fit the new button; the
  minimum is 1106×563, so the right side never gets narrower than before.

---

## v0.2.1 — Privacy mode

*2026-10-17*

**Highlights**
- Stream or screenshot the app safely: one switch hides your IP addresses and payloads.

**Added**
- **HIDE_IP_AND_PAYLOAD** (Settings → PRIVACY), for streaming or screenshots: payload boxes show
  `[ HIDDEN · n CHARS · CLICK TO COPY ]` and a click copies the real payload. IP addresses in
  KERNEL_LOG and status lines are masked, and the TURN address, user and Cloudflare key fields
  are dotted. Turning it off redraws everything, old log lines included.

**Fixed**
- "Payload copied" no longer reports success before the clipboard write has actually finished
  (Electron's clipboard API is asynchronous now).

---

## v0.2.0 — Quality of life

*2026-10-16*

**Highlights**
- Pick your **speakers or headset** (AUDIO_OUT), and set **the peer's voice** and **their
  shared sound** louder or quieter.
- **Notifications:** cyberpunk sounds, a glow on whatever changed until you look, and a flashing
  taskbar button while CryptChat is in the background.
- **SWITCH** what you share (e.g. browser → game) without stopping the broadcast.

**Added**
- **AUDIO_OUT** next to MIC_SRC. It applies to the peer's voice, their system audio and the
  notification sounds. The choice is remembered, and the app falls back to the default device
  if yours is unplugged.
- **Volume controls:** a slider for the peer's voice on their card, and **SYS_VOL** over the
  screen feed while the peer shares with sound. Both go 0–100%, are remembered, and are
  independent of DEAFEN.
- **Notifications:**
  - Four sounds, synthesized in the app (no sound files):
    - a soft chime for chat messages and incoming files,
    - a glitching alarm when the link drops,
    - bit-crushed data blips for system alerts (errors, warnings, link up/restored),
    - a short tick for every button, rising/falling for mic, deafen and screen share on/off.
  - The thing that triggered a notification glows until you look at the window, then fades
    after about 3 s. The taskbar button flashes while the app is in the background.
  - Your own actions (TERMINATE_LINK, your own cancel/decline) never sound an alarm. If several
    things happen at once, only the most important sound plays.
  - Settings → NOTIFICATIONS: event sounds, UI sounds, taskbar flash, FX volume, and a TEST
    button per sound.
- **Switch the shared source without stopping:** while sharing, the share button splits into
  **SWITCH** and **STOP**. SWITCH opens the picker with the live source marked `● LIVE` and your
  current audio/quality settings filled in. The viewer's feed cuts straight to the new window or
  screen, with no "broadcast stopped" in between.

**Changed**
- The test runner checks syntax first and kills a hung test file instead of waiting forever.
  Test windows now report crashes, closes and hangs.
- More robust voice and system-audio tests (sound vs. silence thresholds, relative echo check).

---

## v0.1.2 — Test suite

*2026-10-16*

**Highlights**
- Every push is now tested automatically, and the tests already caught two real bugs.

**Added**
- `npm test`: unit tests (protocol, sanitizers, verification code, SDP edits, validators) and
  two-window end-to-end tests (connect, chat, renegotiation, voice, verification, files,
  settings), plus local-only screen, system-audio and TURN tests. GitHub Actions runs them on
  every push and pull request.
- An ordered backlog (`docs/TODO.md`, kept out of the repository since v0.2.5).

**Fixed**
- TERMINATE_LINK during a busy file transfer could drop the goodbye message, so the peer only
  noticed after the 30 s "link lost" timeout. The link now closes once `bye` has left.
- Changing a mic setting right before a call ended could re-open the microphone after the call.

---

## v0.1.1 — Sharper screen share

*2026-10-15*

**Highlights**
- Screen sharing now prefers **AV1**. On a slow (1 Mbps) link, text stays at 30 fps instead of 14,
  and motion keeps its full resolution.

**Changed**
- Codecs are negotiated in the order AV1 → VP9 → VP8 → H.264 (was: VP8 only).
  Measurements: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §8.

**Added**
- AUTO codec mode: if the encoder is CPU-bound for about 6 s, it steps down AV1 → VP9 → VP8
  without reconnecting.
- Settings → VIDEO → SCREEN_CODEC to pin a codec. It applies immediately, even mid-broadcast.
- Live TX/RX stats over the screen feed (codec, resolution, fps, bitrate, limit, loss).
- The app version is shown in the KERNEL_LOG boot line and in HOW_TO_USE. These release notes.

---

## v0.1.0 — First pre-release

*2026-10-15*

**Highlights**
- Peer-to-peer voice, screen sharing, file transfer and chat between two Windows PCs, with no
  accounts and no servers of our own.

**Included**
- Copy-paste connection (compressed `CC1.` payloads).
- Encrypted chat with aliases.
- Voice: mic selection, mute and deafen, speaking indicator, DSP settings.
- Screen share with a source picker, echo-free system audio (stereo, 128 kbps), PiP and
  fullscreen.
- Automatic recovery (in-band renegotiation, ICE restart) and live link stats.
- TURN: Cloudflare (credentials minted per link) or your own coturn server, RELAY_ONLY mode,
  TEST_TURN. Settings are encrypted with Windows DPAPI.
- Verification code (SAS) from the DTLS fingerprints, with an explicit tamper warning.
- File transfer: accept/decline, no size limit (streamed to disk), safe file names,
  Mark-of-the-Web.
- Windows installer (per-user, no UAC prompt), release workflow, community files.
