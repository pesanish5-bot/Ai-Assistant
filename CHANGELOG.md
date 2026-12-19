# Changelog

Versions are git tags (`v0.1.0`). See [docs/RELEASES.md](docs/RELEASES.md).

## v0.2.0 — Bakshi (not tagged yet)

The assistant has a new name: **Bakshi** (बख्शी, বকশী). Everything you see
says Bakshi: the HUD, the desktop shortcut, the voice, the Agent Room, the
commands (`npm run bakshi:start`, `bakshi:update`, `bakshi:smoke` …) and the
docs. Details and the full list: [docs/RENAME-TO-BAKSHI.md](docs/RENAME-TO-BAKSHI.md).

- **Wake word:** say "Hey Bakshi". Close mishearings ("Bakhshi", "Bukshi")
  and Hindi/Bengali spellings (बख्शी, বকশী) work too; names like Sakshi,
  Lakshmi or Rakhi don't wake it.
- **Settings:** every setting in `.env.local` now starts with `BAKSHI_`.
  Run `npm run bakshi:migrate` once (Bakshi stopped): it renames the setting
  names (values untouched, never shown) and the old folders (voice login,
  Agent Room tmux, model cache). Bakshi won't start until this is done, so
  memory and keys are never lost by accident.
- **After updating:** make the new desktop shortcut with
  `npm run bakshi:shortcut` (run `bakshi:migrate` again to remove the old
  one), and pair your phone again once.
- Not changed yet: the folders `F:\ultron`, `Ultron-Release` and
  `Ultron-DeepSeek`. They get their new names in the move to `D:\bakshi`
  (`docs/MOVE-TO-D-DRIVE.md`).

Shipping steps for the owner: "Owner steps" in
[docs/RENAME-TO-BAKSHI.md](docs/RENAME-TO-BAKSHI.md).

## Unreleased

- Voice reliability sprint (outside review of 0e0b46c, 16 of 17 items; not
  released yet): "stop listening" ends a talk on the PC before the brain;
  Cancel frees the turn within 250 ms while the brain or speech is stuck; an
  approved answer is spoken only for its own request; "wait, stop" and
  one-word answers work; confident Hindi stays off the Bengali model, and
  "Bakshi, <question>" is re-heard in its language; Next.js stays whole in
  Bengali; a long answer that times out keeps its text and every reply has
  one spoken cap; clock emojis and streamed tool JSON are never spoken;
  "mm-hmm" is rarer and ready ahead; reminders parse "after twenty five
  minutes", say they ring in Quiet Mode, and ring during long talks; honest
  timings for wake-word questions, HUD updates off the speech path, and
  dropout logs.
- Voice (v0.2.16): saying "stop" over Bakshi works again when you start softly;
  the interrupt detector no longer learns your rising voice as its own echo.
  "Remind me of 2 minutes" (speech-to-text for "in") sets the reminder.
- Brain menu (v0.2.15) lists only text-only models: audio and music models
  (GPT Audio, Lyria) were listed and failed every voice turn.
- Voice breaking up (v0.2.14): the hidden voice process could be put in
  Windows efficiency mode (slow cores) and make speech slower than it plays;
  live first audio took 2.7-5 s vs 0.6-0.8 s measured alone. It now asks
  Windows for above-normal priority with efficiency mode off.
- Voice 1.5 (v0.2.13): three more natural voices to pick in the HUD voice
  settings (Heart, Bella, Emma); Michael stays the default. Thinking fillers
  ("one moment") are made once in the background and then play instantly,
  instead of taking about a second of the processor right when the answer was
  being prepared. A free brain that writes a tool call as text
  ({"tool": ...}) is never shown or spoken; Bakshi says it couldn't use the tool.
- Voice talks no longer end by themselves: hearing its own reply, noise or an
  unclear follow-up used to close the conversation (needing "Hey Bakshi"
  again); now Bakshi keeps listening. It waits 30 s (was 10 s) for you to speak
  again. Spoken replies stop after about 20 s with "You can read the rest on
  screen" (a 47 s list was read out). (v0.2.12)
- Fix (Student Mode, GitHub #3): answers showed raw `$`, `**`, `\(` and `\[`.
  Bold and every maths style now render; maths KaTeX can't draw shows as plain
  text, never with bare `$` signs.
- Fix (Student Mode, the Maths "stall"): a reply that runs out of room, comes
  back empty or meets a busy provider is retried once with less thinking,
  instead of failing until the student asks again.
- Fix: polite or wake-word commands ("Can you remind me in 5 minutes…", "Hey
  Bakshi, set a timer…", "remind me after 5 minutes") now set the reminder
  instead of the model saying it can't (tester test C8).
- The "search is off" reply now says how to turn it on (`BAKSHI_GEMINI_SEARCH=on`
  or a Brave key; GitHub #4). Search stays off by default.
- Fix: emojis were read out by name ("nerd face with glasses") with OpenRouter
  brains. They are removed before speaking, and voice replies are asked not
  to use them. (v0.2.10)
- Fix: short English ("How are you?") could be heard as Bengali and answered in
  Bengali. When English is the likeliest language, Bakshi now writes it in
  English first and only uses the Bengali model if that English attempt is
  clearly poor. The turn summary logs the routing (`route=`) as numbers. On the
  owner's clips English stays 3% wrong and Bengali 11%. (v0.2.9)
- Fix: voice got very slow on 6 GB graphics cards (5 min to start, 1.5-2.5 min
  per Bengali turn) because the three hearing models filled the card. The two
  big ones now load in 8-bit: 4.2 GB -> 2.65 GB, same Bengali accuracy, about
  0.9 s a turn. (v0.2.8)
- **Brain menu in the HUD** (D-105): pick Default (your `.env.local` brain) or
  any OpenRouter model, free ones first, with a search box. The next message
  uses it, no restart, and the choice is remembered. Needs
  `OPENROUTER_API_KEY`; paid models spend OpenRouter credit. (v0.2.7)
- Moved from `F:\ultron` (USB drive) to `D:\bakshi` (internal drive). The daily
  copy is now `Bakshi-Release` and the DeepSeek clone is `Bakshi-DeepSeek`;
  scripts and the Agent Room use the new names (`docs/MOVE-TO-D-DRIVE.md`).
- "What's on my screen" works again: Windows Defender blocked the PowerShell
  screenshot code (false positive), so a small C# helper takes the picture.
- Bakshi's thinking line varies ("Let me think.", "Just a sec." …) instead of
  repeating one phrase, and during long talk he says a soft "mm-hmm" or
  "go on" in your pauses (`BAKSHI_VOICE_BACKCHANNEL_MS=0` turns it off).
- One voice turn can last up to 45 s (was 20 s; `BAKSHI_VOICE_MAX_UTTERANCE_S`).
- Bengali voice: Bengali replies use the Mimic 3 Bengali model (16 voices,
  pick one in the HUD) when it is in `models\sherpa-onnx\vits-mimic3-bn-multi_low`.
  (v0.2.2)
- Conversation mode: after an answer Bakshi keeps listening without the wake
  word until you say "bye", go quiet for 10 s, or 40 turns / 15 minutes pass
  (`BAKSHI_VOICE_CONVERSATION_MODE=0` for the old 3 follow-ups). He ignores
  his own reply heard back from the speakers.
- No "let me think" in answer to "hi" or "thanks": small talk waits 4.5 s
  before a thinking line. (v0.2.3)
- Talking over Bakshi in Bengali or Hindi works like English: "থামো",
  "চুপ করো", "रुको", "बस करो" or "ruko" stop him, and his own Bengali or
  Hindi voice heard back is never taken as your words.
- After you interrupt, Bakshi remembers only the part of his answer you heard
  (marked as interrupted), so he can pick up from there instead of acting as
  if you heard it all.
- Voice benchmark: `python -m voice.record_clips` records 70 test lines
  (English, Bengali, mixed, Hindi) into your private data folder, and
  `python -m voice.replay` measures early cut-offs and hearing accuracy per
  language. Each voice turn logs one `turn_summary` timing line, with no
  words or audio (`docs/VOICE-BENCHMARK.md`).
- Bakshi waits when your sentence sounds unfinished ("and…", "because…",
  "matlab…", "মানে…") for up to 2.5 s of silence instead of answering
  half your question (`BAKSHI_VOICE_HOLD_MS`). On the test recordings, cut-off
  sentences dropped from 9 of 17 to 3 of 17. (v0.2.4)
- Hindi and Bengali hearing: Bakshi picks only between English, Hindi and
  Bengali, and Hindi/Bengali turns use the stronger `large-v3-turbo` model
  on the graphics card. Bengali is heard in about 1 s instead of 4.5 s, and
  Hindi has half the mistakes; Bengali words are still often wrong
  (`BAKSHI_VOICE_STT_LANGUAGES`, `BAKSHI_VOICE_STT_INDIC_MODEL`). (v0.2.4)
- Bengali words: a Bengali-trained Whisper (`OmiKhan/bangla-asr-whisper-medium-ct2`,
  Apache-2.0, 1.5 GB) hears any turn that sounds Bengali. On the test
  recordings Bengali went from almost all wrong to about 9 words in 10 right,
  mixed Bengali-English from 80% to 41% wrong, and no English or Hindi line
  got worse. It must be in the model folder (Bakshi never downloads it) and
  needs the graphics card; without it Bengali works as in v0.2.4
  (`BAKSHI_VOICE_STT_BENGALI_MODEL`, `off` turns it off). (v0.2.5)
- Clearer Bengali voice: Bakshi uses the Piper Bengali voice (16 voices, pick in
  the HUD as before) when it is in the model folder; test sentences spoken and
  heard back came out 1-2% wrong instead of 4-11%. Times like "4:30" are said as
  Bengali words, and English words in a Bengali answer are said by the English
  voice instead of being garbled (`BAKSHI_VOICE_BENGALI_VOICE_PACK`). (v0.2.6)
- "Mm-hmm" only when you stop mid-sentence (never after a finished one), in
  your language (হুম, हाँ, mm-hmm), at most one every 8 s and 3 per turn. (v0.2.6)
- Spoken replies: same language and language mix as you, fewer "right?"
  questions, one next step when you're unsure, calm about feelings, and when
  you sound low or lonely Bakshi encourages talking to a real person.
  `scripts/voice-reply-eval.ts` checks this on 30 test prompts. (v0.2.6)
- Interrupting: the time from hearing you to going quiet is now logged
  (`barge_in_stop` in the voice timing log). (v0.2.6)
- Agent Room cards D-56 (Google Search through Gemini, off by default) and
  D-57 (design report for multi-step PC control).
- Agent Room `/continue` resumes work from the task board and starts ready cards.
- The Agent Room prepares the DeepSeek checkout before starting its worker.
- Auto-merge copies `node_modules` on exFAT when it cannot link the directory.
- `/review` reads DeepSeek branches from the DeepSeek clone.
- `/continue` moves past reviewed tasks, which wait for `/merge` or `/done`.
- The wall's Lead pane shows running board tasks with a timer and log, and prompts for `/review` when a report is ready.
- The Agent Room feed highlights when a board task finishes.
- `/continue` starts auto-merge for finished tasks.
- Updated the beta tester guides and setup instructions for batch 6 (`8338608`).
- When the backlog runs out, `/continue` asks Claude to propose cards and commits them only after the owner approves.
- An Agent Room running older code stops watching the board and asks the owner to reopen it.
- Added cards D-13 through D-16 for the README voice note, test investigations, and roadmap status.
- Expanded command router test coverage in T-005 (D-11).
- CI now uses Node 24 (D-10).
- The router keeps Hindi and Bengali vowel signs and ignores nuktas, so "ताज बोलो" no longer matches "तेज़ बोलो".
- Doctor and setup now warn when a separate voice-model drive has less than 10 GB free and report when that drive is unavailable (`712cd1f`).
- On Windows, Agent Room auto-merge retries a failed dependency copy once with fewer threads (`1b59d12`).
- Updated the beta guide for v0.2.1, with Hindi test phrases, a smoke-check step, and known desktop-island issues (`9977bf8`).
- Added a guide for testers and content builders, with Git setup on `production-pass` and steps for filing issues with screenshots (`9977bf8`, `ccc8c02`, `826abe4`).
- Added a team guide with setup steps, team roles, daily check-ins, and issue reporting (`6ccd6c5`, `3f2d9ae`, `1dabddc`, `0623da6`).
- Added a command-line checker for Student Mode knowledge packs, with a guide to the format (`c7577c4`).
- Added a Student Mode research guide and an allowlist of official sources for pack authors (`becf9a6`).
- Added the initial Student Mode database schema with access rules for students, guardians, and owner admins (`fdf3e2c`).
- Made the Student Mode examples generic for the public repository (`f8d3b58`).

## v0.1.22 — Hindi voice download, clearer key messages, faster voice start (2026-12-03)

From Codex, DeepSeek helpers and Claude, reviewed by Claude:
- **Hindi and extra voices** can be added during setup with
  `-MultiLangVoice` (with `-Apply -DownloadModels`, about 350 MB). The
  download is checked against the official size and SHA-256 before use.
- **Clear AI-key messages:** "No AI key is set" or "Your AI key was
  rejected", with where to fix it. The key itself is never shown. The HUD
  shows **AI key: Set / Missing**.
- **Doctor "Next steps":** after the checks, up to five numbered fixes, or
  "Start Bakshi with: npm run bakshi:start" when everything passed.
- **Voice ready time:** the HUD shows "Voice ready in X s";
  `npm run bakshi:smoke` checks a running Bakshi in seconds (read-only).
- Hindi/Bengali-script speed commands ("तेज़ बोलो", "tez bolo") now change
  speed; Romanized Hindi/Bengali command variants added.
- Kokoro uses at most 4 CPU threads (faster first audio on this PC).
- Tester docs: `docs/BETA.md`, Hinglish and Banglish quick starts, GitHub
  issue forms that warn against pasting keys.
- For the team: the Agent Room (`npm run agents:wall`, see
  `tools/agent-room/README.md`).

## v0.1.21 — Features panel, Test checklist, voice restarts itself (2026-11-28)

From Codex, reviewed by Claude:
- **Features** panel in the HUD: switch Screenshot, Window text, Click/type
  and Clipboard on or off instantly — no file editing, no restart. A feature
  turned off in `.env.local` stays off; a damaged settings file turns them
  off, never on. Every use still needs Yes in the Windows box.
- **Test checklist** in the HUD: tick ✓ / ✗ as you try each feature (with a
  short note); `npm run bakshi:beta-report` counts them.
- If the voice part of Bakshi crashes, it restarts itself (at most 3 times in
  10 minutes); a deliberate stop or Voice off is never fought.
- `docs/USER_GUIDE.md` covers everything up to this version.

## v0.1.20 — repeating reminders, start with Windows, help panel (2026-11-28)

From Codex, reviewed by Claude:
- **Repeating reminders:** "remind me every day at 8 am to …", "every
  weekday at …", "every Monday at …", "every 30 minutes …" (at least 5 min).
- When you click **No** in the Windows box, Bakshi now says "Okay,
  cancelled." The spoken prompt names the "white Windows box".
- **Start Bakshi when you sign in** (opt-in): `npm run bakshi:autostart`
  (`-- -Remove` to undo). Only for your account, never automatic.
- **"What can I say?"** button in the HUD with example phrases.
- Toggling or selecting something in an app can now be confirmed by Windows,
  so those clicks answer faster ("Clicked the approved control in Notepad.").
- Measured and rejected: the int8 voice model was 3× slower on this PC.

## v0.1.19 — change voice settings by voice; Bengali notice (2026-11-28)

- Say **"speak faster"**, **"slow down"**, **"normal speed"**, **"change your
  voice to Onyx"**, **"use a British voice"**, **"next voice"**, **"wait
  longer"** (or "don't cut me off") / **"answer quicker"** — the same settings
  as the HUD Voice panel, changed instantly on your PC (no AI call). Hindi and
  Bengali: "धीरे बोलो", "तेज़ बोलो", "আস্তে বলো", "তাড়াতাড়ি বলো".
- When an answer is in **Bengali**, Bakshi says "I've written that in Bengali
  on screen" instead of garbled sound (no local voice can read Bengali yet).
- A Hindi question now loads the Hindi voice while the AI is still thinking
  (it used to add ~6 s before the first Hindi word).

## v0.1.18 — answers spoken after approval, clearer approvals, faster tool turns (2026-11-28)

- **Fixed:** after "what's on my screen?" and Yes in the Windows box, Bakshi
  only wrote the answer. It now speaks it. (Bakshi was listening for a
  follow-up question at that moment, which cancelled the spoken answer.)
- **Clearer approvals:** the card in the Bakshi window now says "Approve in
  the white Windows box" and explains why there are two: the card only shows
  what will happen; the Windows box is the real lock because no website or
  program can click it. The Windows box says "Yes = allow it once, No = cancel".
- From Codex: tool turns say "One moment." immediately; opening an app,
  focusing a window or typing no longer waits for a second AI call
  ("Opened Notepad."); the beta report separates slow tool turns; choose the
  **Hindi voice** (Omega, Psi, Alpha, Beta) in the Voice panel; **Recent
  approvals** list in the HUD; `npm run bakshi:uninstall` (removes only the
  Bakshi shortcut, never your data); `docs/USER_GUIDE.md` for testers; the
  doctor checks the voice model.

## v0.1.17 — ask about what you copied (2026-11-28)

- "What's on my clipboard?" / "explain what I copied" (from Codex): Bakshi
  reads the copied text, shows it to you, and sends it only after Yes in the
  Windows dialog. It refuses anything that looks like a password or key without
  showing it. The answer is shown (and spoken) once but **never saved** in your
  chat history or activity journal, and never retried with a backup AI.
  Turn it off with `BAKSHI_ENABLE_CLIPBOARD_READ=0`.

## v0.1.16 — 12 voices and Hindi replies (2026-11-28)

- Bakshi now uses the newer Kokoro v1.0 voice model (downloaded with your OK):
  the Voice ‹ › row has 12 male voices — Michael, Adam, George, Lewis, Onyx,
  Fenrir, Echo, Eric, Liam, Puck, Fable and Daniel. Same speed as before.
- When Bakshi answers in Hindi, it speaks with a Hindi voice automatically
  (the Hindi part loads the first time it is needed, ~6 s once). Kokoro has no
  Bengali voice yet.
- Bakshi warms its voice when it starts, so the first reply is not slow.

## v0.1.15 — Bakshi says the answer after you approve (2026-11-28)

- When you ask by voice for something that needs the Windows dialog ("what's
  on my screen?", "read my VS Code window", "click Run"), Bakshi now **speaks
  the answer** after you click Yes. Before, it only appeared in the HUD. If you
  click No, or start talking about something else, it stays quiet.

## v0.1.14 — no more long silences (2026-11-28)

- When an answer is slow (opening an app, a screenshot, reading a window),
  Bakshi now says "One moment." after 2 s instead of staying silent for 4–10 s.
  `BAKSHI_VOICE_FILLER_MS` changes the delay (0 turns it off). The beta report
  still measures the real answer, not the filler.
- If the AI sends a few words and then pauses, Bakshi speaks those words right
  away instead of waiting for more (one turn waited ~1 s for this).

## v0.1.13 — the orb spins while Bakshi talks; computer use is much faster (2026-11-28)

- While Bakshi speaks, the orb now spins like a hand flick, a little faster on
  louder words, and coasts to a stop when it finishes (instead of mostly
  pulsing). It follows Bakshi's own voice. Turned off if Windows "reduce
  motion" (animation effects) is off.
- Looking, reading and clicking are much faster: Bakshi keeps one PowerShell
  helper running instead of starting a new one each time. Measured: finding a
  button 2.1 s → 0.09 s, clicking 1.1 s → 0.04 s, a screenshot ~2.5 s → ~1.0 s.
- `npm run bakshi:beta-report` (from Codex): your last 7 days in numbers —
  voice turns, sessions, reply-time median/p95, early-recognition rate,
  approvals by tool — and the beta targets with ✅/❌. Numbers only. Today:
  30 turns ✅, 5 sessions ✅, median 3.67 s ❌ (target 3.0), p95 7.21 s ❌ (6.0).

## v0.1.12 — Bakshi can click or type once, with your OK (2026-11-28)

- Ask "click Run in VS Code", "press Save in Notepad" or "type hello into the
  search box" (apps in your allowlist). Bakshi finds that exact control, shows
  it in the card ("Let Bakshi do this?"), and after Yes in the Windows dialog
  does that one thing. It refuses if the window changed, never touches password
  fields, and only types into an empty field so nothing you wrote is
  overwritten. It uses Windows' accessibility actions, not fake mouse clicks.
  Turn it off with `BAKSHI_ENABLE_UI_ACTIONS=0`.

## v0.1.11 — Bakshi can read an app's window text (with your OK) (2026-11-28)

- Ask "read the error in my VS Code window" or "what does Notepad say?" (apps in
  your allowlist). Bakshi reads the text of that window on your PC (buttons,
  labels, editor text; never password fields), shows you the exact text, and
  only after you click Yes in the Windows dialog does it get that text to
  answer. Faster and more exact than a screenshot. It cannot click or type.
  Turn it off with `BAKSHI_ENABLE_WINDOW_READ=0`.
- The spoken approval prompt is shorter: "Check it on screen, then click Yes
  in the Windows dialog."

## v0.1.10 — fixes from your first screen test (2026-11-28)

- "What's on my screen?" now hides Bakshi's own window for a moment, so the
  screenshot shows your work (and the screen it is on), not the Bakshi HUD.
- The Windows approval dialog opens on top (No is the default). After you click
  Yes, Bakshi continues by itself; No cancels. If an approval was not confirmed,
  Bakshi now says so instead of a vague error.
- Alt+Space, the wake word and claps no longer shrink a full-screen Bakshi
  window to half size.
- After an update the Bakshi window reloads itself (when no approval or typed
  message is waiting), so new controls such as Voice ‹ › appear without a
  manual refresh. This one time, press Ctrl+R in the Bakshi window.

## v0.1.9 — Bakshi can look at your screen (with your OK) and change voice (2026-11-28)

- **"What's on my screen?"** Bakshi takes one screenshot on your PC and shows
  it in the approval card. Only if you approve in the Windows dialog is that
  same image sent once to Gemini; Bakshi gets back a text description and the
  image is deleted. You approve every time (never remembered, never by voice);
  denying or waiting 5 minutes sends nothing. It can only look, not click or
  type. Turn it off with `BAKSHI_ENABLE_SCREEN_SHARE=0` in `.env.local`.
- **Voice choice:** the Voice panel has **Voice ‹ Michael ›** to switch between
  Michael, Adam, George and Lewis (British). Same speed, no download.
- **Reply time** row in the Voice panel: your last and median time from the
  end of your speech to Bakshi's first sound.

## v0.1.8 — Bakshi's first word comes sooner (2026-11-28)

- Bakshi's voice prepares a whole phrase before it makes a sound, and that
  takes longer the longer the phrase is. The first phrase is now at most about
  five words (cut at a natural break, never inside a number), and the next
  phrases grow step by step so each is ready before the previous one ends.
  Measured with the real voice on this PC, same answers: first sound after
  the reply starts 1.53 s → 0.91 s (median; 1.58 → 1.21 s with the PC busy),
  and fewer short silences between phrases.
- Live check of v0.1.7: early recognition was used on 7 of 7 turns, nothing
  was cut off, reply time median 3.4 s (was 4.7 s on 11-25).
- If the first phrase sounds choppy, go back with
  `npm run bakshi:update -- -Version v0.1.7`.

## v0.1.7 — Bakshi starts recognising you while it waits (2026-11-27)

- After about 0.3 s of silence Bakshi already starts turning your words into
  text, while the 0.8 s wait still runs. If you keep talking, that early text is
  thrown away and your whole sentence is recognised as before, so nothing is
  cut off. Measured with test speech on this PC: the transcript wait after you
  stop went from ~0.31 s to ~0.11 s (12/12 turns, same words). Turn it off with
  `BAKSHI_VOICE_EARLY_STT_MS=0` in `.env.local`.
- For developers, off by default (`BAKSHI_ENABLE_PATCH_TOOLS=1`): Bakshi can
  propose a code change in an allowlisted project, and the approval card shows
  the exact diff before you approve it in the Windows dialog.

## v0.1.6 — timers ring in Quiet Mode (2026-11-27)

- Timers and reminders you set now ring on time in Quiet Mode, like alarms in
  Do Not Disturb. Before, Quiet held them back until it was switched off, so
  they rang late. Voice off still keeps Bakshi silent.
- Missed wake words now log how close the first words were to "Bakshi", as a
  number only (never the words), so future misses can be diagnosed.

## v0.1.5 — tune the voice from the HUD (2026-11-27)

- Voice panel: **Wait** (how long Bakshi waits in silence before answering,
  0.5–2.0 s) and **Speed** (0.70–1.40×), with − / + buttons. Changes apply on
  the next turn or sentence, no restart. Raise Wait if Bakshi cuts you off.
  Stored in `state/voice-tuning.json`; only the HUD (same-origin), the local
  event token or a device token can change it.

## v0.1.4 — answers start sooner after you stop talking (2026-11-27)

- Bakshi now decides you have finished after 0.8 s of silence instead of
  1.1 s, saving ~0.3 s on every turn (live median was 3.6 s; target 3 s). If it
  cuts you off mid-sentence, set `BAKSHI_VOICE_END_SILENCE_MS=1000` in
  `.env.local` and run `npm run bakshi:update`.
- Measured and ruled out: Gemini "thinking" settings (default is already
  fastest; `thinkingBudget=0` is rejected by this model), connection warm-up
  (~0.1 s), per-turn profile loading (2–11 ms).
- New `npm run bakshi:report`: redacted problem report for testers
  (`docs/TESTING.md`); launcher finds Python without the F: drive path.

## v0.1.3 — Alt+Space works in Quiet Mode (2026-11-27)

- Quiet Mode now pauses only the wake word, claps and spoken reminders.
  Alt+Space (and its follow-ups) keeps working, as the HUD says. Before, Quiet
  silently blocked Alt+Space too. Voice models also stay loaded in Quiet Mode.

## v0.1.2 — no pauses between sentences (2026-11-26)

- The next sentence is prepared while the current one plays: silence between
  sentences in a 4-sentence answer went from ~4.0 s to ~0.14 s (real voice
  model, silent test speaker). Listen for crackles on a busy PC; if any, go
  back with `npm run bakshi:update -- -Version v0.1.1`.
- Switching Voice off while Bakshi is talking is now a quiet stop too (it was
  still reported as a voice pipeline failure).
- New `npm run bakshi:doctor` / `bakshi:setup` for installing on another PC.

## v0.1.1 — faster first words (2026-11-26)

- Bakshi starts speaking at the first comma of a long opening sentence
  instead of after the whole sentence: 0.2–0.65 s sooner on this PC.

## v0.1.0 — first stable daily copy (2026-11-26)

- Ember HUD with live status rail: clock, running timer and next reminder,
  voice health, brain latency and tools.
- Voice: wake word, two claps, Alt+Space, follow-ups, Stop/Esc. Switching
  Voice off mid-conversation now ends it quietly instead of reporting a broken
  microphone.
- Text console with approvals, Vault, remembered permissions.
- Reminders and timers, memory, allowlisted app/media/project actions,
  read-only browser (when an allowlist is configured).
- `web.fetch` hardened (pinned DNS, size/time limits) but still switched off.
- App mode: desktop shortcut, own window and icon, production build,
  `update-bakshi` for moving between versions.

Known limits: speech-end to first audio is ~4.7 s (target 3 s); the 10-turn
live voice gate is not yet passed; runs only on the owner's PC until the setup
script is finished; the desktop island needs Electron allowed in 360 Total
Security.
