# Alt+Space and local reminders

## What is connected

- The Windows activation host registers **Alt+Space** while it runs. Press once,
  release, wait for Listening, then speak without saying Ultron. This is
  **tap-to-talk**, not hold-to-record; the existing VAD ends the utterance.
- It reuses the existing HUD, microphone, STT, conversation and TTS pipeline.
  Background capture relinquishes its microphone before the conversational capture.
- Voice must be On, models ready, Quiet Mode Off, and Windows unlocked.
  Presses while a conversation/playback is busy are ignored, not queued for later.
- Alt+Space normally opens the Windows window menu. Ultron reserves that shortcut
  while the host runs, even when activation is muted. If PowerToys or another app
  already owns it, Ultron logs registration failure; wake/clap remain available.
  `/api/diagnostics` exposes `voice.pushToTalkRegistered` after voice status initializes.

## Commands

- `set a timer for 20 seconds`
- `remind me in 5 minutes to stretch`
- `remind me to stretch in 5 minutes`
- `remind me to stretch at 10 am`
- `list reminders` / `list timers`
- `cancel reminder stretch` / `cancel timer`

Durations use digits, range from 5 seconds to 24 hours, and can combine hours,
minutes and seconds. Clock-time reminders use ULTRON_TIMEZONE and the next
occurrence of that time. Ambiguous cancellations require a more specific label.
This is not a general recurring scheduler or calendar integration.

## Delivery and privacy

The schedule is private JSON in `<ULTRON_DATA_DIR>/state/reminders.json` (normally
F:\ultron\data). Timer commands and delivery need no Gemini call. The voice host
claims one due item between conversations via the launcher-authenticated,
loopback-only `/api/reminders/delivery` endpoint. It never writes the schedule
directly. A single Next server owns and serializes all schedule changes; this
file store is not a multi-server database.

Playback uses the existing TTS gate, speaking events, mute checks, and STOP/Esc
cancellation. It does not record barge-in audio for an unsolicited notification.
Notifications do not open another assistant, execute their text as commands,
or send that text to a cloud model. Logs contain error types, not reminder text.

Quiet Mode, Voice Off, locked Windows, unavailable models or a stopped host
defer reminders. They remain visible in `list reminders` even if overdue.
Ultron must be running and the PC awake; no startup or OS wake task is installed.
Do not rely on this for medical, emergency or critical alarms.

Delivery failures retry after at least 60 seconds. Successful speech is only
acknowledged after playback returns. A failed acknowledgement is retried without
replaying within the same host session. A crash between speech and acknowledgement
may repeat an alert after the five-minute lease expires: delivery is at-least-once,
not exactly-once. Cancelling a claimed reminder cannot retract sound already
playing; use STOP/Esc as well. Pending reminders are never silently evicted when
the 200-item limit is reached. Damaged files fail closed without being overwritten.

## Manual acceptance checklist

1. Start Ultron; set Voice On, Quiet Mode Off. Wait for models ready.
2. From Brave, press/release Alt+Space. Wait for Listening, ask "How are you?"
   Confirm full transcript, audible reply and normal return to idle/wake listening.
3. Repeat after 10 seconds. Repeated presses during speech must not queue replies.
4. Set a 20-second timer, wait silently, confirm one audible announcement and blue
   speaking state, then confirm it disappears from `list reminders`.
5. Set another timer then cancel it. Confirm it never speaks.
6. Set a timer, enable Quiet Mode before it expires: no speech or activation.
   Disable Quiet Mode; the overdue reminder should be announced between turns.
7. Repeat with Voice Off; verify text commands still work. Re-enable Voice.
8. Test STOP/Esc during a longer reminder; check recovery. Test a disconnected
   output device: failure must not be recorded as successful delivery.
9. Restart before a timer expires; verify persistence. Locked Windows must not
   reveal reminder contents. A pending reminder may speak after unlock.

## Verification on 2026-11-19

149 Node tests, 213 Python tests, TypeScript, production build and launcher checks passed.
Native Windows RegisterHotKey registration and release passed without microphone
capture. Automated coverage includes concurrent saves, corrupt storage, delivery
leases/acknowledgements, bridge authentication, local chat routing, DST rollover,
playback failure cleanup, mute gates, busy presses and locked-session rejection.
Real Alt+Space → microphone → audible answer and live timed playback are still
pending user verification. These tests do not establish voice accuracy or latency.
The running production HTTP app also passed timer creation/cancellation and
rejected an unauthenticated delivery claim with HTTP 401. Voice was left Off.

Cursor's screen/clipboard, calendar, audio-profile and OpenWakeWord drafts remain
preserved but are not connected to the running feature set. Review per-use cloud
sharing consent, network destinations, calendar timezone/recurrence correctness,
model licensing and real-device AEC before activating that next roadmap stage.

## Live check on 2026-11-20 (partial)

The user confirmed audible conversational replies and an audible completion
announcement for a 20-second timer. Duplicate count, timing accuracy and the blue
animation were not independently measured. Quiet Mode blocking and recovery remain
untested. Alt+Space registration was healthy, but the user also spoke the wake word
during the shortcut check, so shortcut-only activation is not yet isolated.

The spoken question "What time it is?" produced a cloud-model refusal to read the
clock. A regression test reproduced the missing local route; the time skill now
accepts that word order and "What is time now?" without broadly matching unrelated
event-time questions. The routing regression failed before the fix and passed
after it; all 150 Node tests and type checking passed. A spoken retest is pending.
