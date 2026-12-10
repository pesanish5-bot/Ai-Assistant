# Bakshi beta: start here

Prefer Hinglish or Banglish? Start here: [Hinglish quick start](BETA_HINGLISH.md) · [Banglish quick start](BETA_BANGLISH.md).

Welcome, and thanks for testing! This page is the one place that says what
Bakshi is, how to install it, what has been checked, what hasn't, and what
comes next. It describes **v0.2.1** (2026-12-05).

Helping build Bakshi, not only testing it? Read [HELPERS.md](HELPERS.md) too.

Bakshi is a personal AI assistant for Windows that you talk to. It runs on
your own PC: wake word, speech-to-text and the voice are local, and the
conversation goes to Google Gemini using **your own** API key. It can set
timers and reminders, open approved apps, and — only after you click **Yes**
in a white Windows box — look at your screen, read an app window, click or
type once, or read what you copied.

**You are one of the first people to install Bakshi on a PC other than the
owner's.** The install itself may break. That is one of the most useful things
to find.

## New since v0.1.21

- **New name: Bakshi** (it was called Ultron). Wake word: "Hey Bakshi";
  बख्शी and বকশী work too. All commands start with `bakshi:`.
- **Hindi works better:** asking the time, the date, "what's on my screen" or
  "open Chrome" in Hindi now reaches the right tool (v0.2.1). Before, Bakshi
  sometimes said it had no clock.
- **Hindi voice and more English voices** can be added during setup with
  `-MultiLangVoice`.
- **Clearer AI-key messages** ("No AI key is set", "Your AI key was
  rejected"), and the HUD shows **AI key: Set / Missing**.
- **Doctor "Next steps":** `npm run bakshi:doctor` ends with numbered fixes.
- **Quick health check:** `npm run bakshi:smoke` checks a running Bakshi in
  seconds and changes nothing.

### Voice in v0.2.3

After an answer, Bakshi keeps listening so you can speak again without the
wake word. The conversation ends when you say "bye" or "that's all", or after
10 seconds of silence. Bakshi may say a soft "mm-hmm" during pauses while you talk.

Set either option in `.env.local` in your Bakshi folder, then restart Bakshi.

- `BAKSHI_VOICE_CONVERSATION_MODE=0` returns to up to three follow-up turns.
- `BAKSHI_VOICE_BACKCHANNEL_MS=0` turns off the listening sounds.

See the [README voice settings](../README.md#local-voice-vad-stt-and-tts).

## What you need

- Windows 10 or 11
- [Node.js 24](https://nodejs.org/en/download) and
  [Python 3.12](https://www.python.org/downloads/windows/) (install them
  yourself; setup never installs them)
- About 20 GB free disk space, a microphone and speakers
- Your own Gemini API key from [Google AI Studio](https://aistudio.google.com/)
  (a free key is fine for testing)
- An NVIDIA GPU makes speech recognition faster but is not required
- 30–60 minutes for the first install

## Install (short version)

Full steps and troubleshooting are in [SETUP.md](SETUP.md). In PowerShell,
from the folder you cloned (not as Administrator):

1. Check your PC (changes nothing; some FAILs are normal on a fresh PC):
   `npm run bakshi:doctor`
2. Preview setup, then apply it (use your own folders):
   ```powershell
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env -Apply
   ```
3. Open `.env.local` and set the paths and your key as shown in
   [SETUP.md](SETUP.md) step 3. Set `BAKSHI_VOICE_PYTHON` if your Python
   environment is outside the default location (see below).
4. Choose one command to download the voice models (several GB). The second
   opts in to Hindi speech and more English voices.
   ```powershell
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env -Apply -DownloadModels
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env -Apply -DownloadModels -MultiLangVoice
   ```
5. Run `npm run bakshi:doctor` again, then `npm run bakshi:start` and open
   http://localhost:3000. In a second PowerShell window,
   `npm run bakshi:smoke` should show only OK lines.
6. Optional, for "open Notepad" and other app actions: copy
   `config/computer-allowlist.example.json` to your data folder as described
   in [TOOLS.md](TOOLS.md). Without it, app actions are refused (on purpose).

Never share your `.env.local` or API key with anyone, including the owner.

## Known issues before you start

- **Voice Python path.** the launcher checks for `python-env\Scripts\python.exe`
  beside the data folder. If you used a custom location, set
  `BAKSHI_VOICE_PYTHON` in `.env.local` to that Python executable.
- **Voice defaults to English (Michael):** Hindi speech and 12 English
  voice choices require the optional Kokoro v1.0 bundle. Add
  `-MultiLangVoice` to setup with `-Apply -DownloadModels` (about 350 MB).
  Without it, Hindi answers still appear as text.
- **Speed:** a spoken answer takes about 3.5 s after you stop talking on the
  owner's PC (target 3 s). It may be slower on yours, especially without a GPU.
- **Hindi/Bengali voice commands.**
  Hindi and Bengali speed phrases work in either
  script or English letters: **“तेज़ बोलो” / “tez bolo”**, **“धीरे बोलो” /
  “dheere bolo”**, **“আস্তে বলো” / “aaste bolo”**. Spoken, they depend on
  speech-to-text hearing them right; use the English commands or the panel
  if they don't work.
- **Desktop island (Electron)** is optional and its binary is not downloaded
  by setup. You don't need it; the browser HUD is the main app. On the
  owner's PC the island's orb misbehaved over some apps (Claude, ChatGPT,
  Brave): note which apps it happens with for you.
- **Antivirus:** some antivirus programs (seen with 360 Total Security) block
  the desktop island and some start-up commands, and can switch Windows
  Defender off. If Bakshi closes suddenly, tell us which antivirus you use.
- **Bengali** has not been tried live yet. If you speak it, your test is the
  first.
- Some older docs (parts of [TESTING.md](TESTING.md)) are behind the code.
  If a doc and the app disagree, trust the app and tell us.

## Status: what has been checked

### Used live on the owner's PC

| Feature | Notes |
| --- | --- |
| Voice loop: wake word "Bakshi", two claps, Alt+Space, follow-ups, Stop/Esc | Passed a 10-turn live check (v0.1.2); later checks 7/7 turns heard correctly |
| Quiet Mode | Wake word and claps pause, Alt+Space still works (fixed in v0.1.3) |
| Timers and reminders, including in Quiet Mode | Ring on time |
| "What's on my screen?" with the Windows Yes/No box | Fixes from live use in v0.1.10 and v0.1.18 |
| Desktop shortcut, daily copy, update and rollback by version tag | Owner's daily setup |

### Built and covered by automated tests, light live use so far

- Reading an app window, clicking or typing once, reading the clipboard
- Changing voice and speed by voice ("speak faster", "change your voice to Onyx")
- Repeating reminders ("every weekday at 8 am")
- Features panel, Test checklist, "What can I say?" help, Recent approvals
- Voice restarting itself after a crash (up to 3 times in 10 minutes)
- Hindi voice (owner's PC only, needs the v1.0 model)

### Not tested at all yet

- Installing on any PC except the owner's ← **you**
- Bengali voice and questions
- Other microphones, speakers, rooms, non-NVIDIA or no GPU
- Phone access over Tailscale end to end
- Running for many days in a row on someone else's PC

## Status: security and privacy

### Already in place

- The app only answers requests from the same PC (`localhost`). Remote use
  needs Tailscale **plus** a registered device token; nothing listens on the
  open internet.
- Screen, window text, clicks and clipboard need **Yes in a white Windows box
  every time**. A spoken "yes", the HUD, a web page or a copied text cannot
  approve it. Each can be turned off in the Features panel or `.env.local`.
- App and project actions only work for what is listed in your allowlist; no
  free-form shell commands, no file editing, no Windows unlock, no sending
  emails or messages, no purchases.
- API keys stay in `.env.local`; the voice part of Bakshi is started without
  them, and logs record timings and event names, not what you said.
- Web and tool results are marked "untrusted" so instructions hidden in them
  are not followed. Clipboard reading refuses text that looks like a password
  or key.
- Approvals are logged (time and action, not the content) in Brain → Recent
  approvals.
- `npm audit` of production packages: 0 known vulnerabilities (last checked
  2026-11-14).

### Not done yet

- Accounts and separation between several users (it is built for one person
  on one PC)
- Encrypted storage of keys and tokens
- An independent security review or penetration test
- A fully locked, reproducible install (Python packages are pinned but not
  hash-locked)
- Speaker verification good enough to resist voice spoofing

## What to try (about 15 minutes)

Turn **Voice On**, wait until it says it's ready, then:

1. "Bakshi, what time is it?" — then ask a follow-up without the wake word.
2. Interrupt a long answer with **Stop** or **Esc**.
3. "Set a timer for twenty seconds."
4. "Remind me every weekday at 8 am to stretch", then "list reminders" and
   "cancel reminder stretch".
5. "Speak faster", then "normal speed".
6. "What's on my screen?" — check the preview, then click **Yes** in the
   white Windows box. Try **No** once too. (Close private windows first.)
7. If you set up the allowlist: "Open Notepad", type something, then
   "Read the text in my Notepad window."
8. Turn on Quiet Mode and say "Bakshi" (should stay silent), then press Alt+Space.
9. In Hindi: "अभी क्या टाइम है?", "आज की तारीख क्या है?",
   "मेरे स्क्रीन पे क्या है?" and "Chrome खोलो". Each should use the right
   tool (time, date, the screen approval box, opening Chrome), not just chat.
10. If you speak Bengali, ask one or two questions in Bengali.
11. Open **Test checklist** in the HUD and mark what passed or failed.

More phrases: the **What can I say?** button, and [USER_GUIDE.md](USER_GUIDE.md).

## How to report

For each problem, write down: what you asked or clicked, what you expected,
what appeared on screen, and what you heard. Then either open a GitHub Issue
on this repo or send it on chat.
Use the [tester issue forms](https://github.com/pesanish5-bot/Ai-Assistant/issues/new/choose) for a bug, setup problem, or idea.

Helpful extras:
- `npm run bakshi:beta-report` — numbers only (reply times, approvals,
  checklist totals), no transcripts.
- `npm run bakshi:report` — a diagnostic ZIP. **Open and check it before
  sharing**; filtering does not guarantee it is anonymous.

We'd also love to hear: what felt great, what was confusing, and what you
would actually use every day.

## What's next

Short term:
- Faster replies (target: under 3 s median)
- Fixes from your test

Bigger ideas on the [roadmap](ROADMAP.md):
- Email with a preview before anything is sent (real account sign-in)
- Better Hindi, Bengali and mixed-language speech
- Project memory: pick up where you left off on each project
- More computer actions, still one approval at a time with an audit trail
- Scheduled jobs with progress and cancel
- Phone companion (Android), after the PC side is solid

Before Bakshi goes to anyone beyond a few trusted testers it needs: user
accounts, encrypted credentials, a proper installer and uninstaller, a
security review, and trials on many more PCs.

Ideas, disagreements and "this is pointless, do X instead" are all welcome.
