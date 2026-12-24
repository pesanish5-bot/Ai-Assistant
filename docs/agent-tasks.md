# Task cards for helper agents

Small tasks for DeepSeek Harness or any helper. **Read
[DEEPSEEK_RULES.md](DEEPSEEK_RULES.md) first.** One card per session, one
branch per card (`deepseek/<card-id>`). Only Claude, Codex or the owner
change a card's status, after review.

Status: `todo` → `in review` (branch exists) → `done` (merged) or `redo`
(see review note).

**Before every card:** work only in `D:\bakshi\Bakshi-DeepSeek` (never in
`D:\bakshi\Ai-Assistant`). Start from fresh code:

```powershell
git switch production-pass
git pull
git switch -c deepseek/<card-id>
```

| Card | Title | Kind | Status |
| --- | --- | --- | --- |
| D-01 | Voice tests use the same Python lookup as the launcher | PowerShell | done |
| D-02 | Romanized Hindi/Bengali voice commands | TypeScript + tests | done |
| D-03 | Fix the out-of-date privacy section in TESTING.md | Docs | done |
| D-04 | Docs-vs-code check (report only) | Report | done |
| D-05 | Health check: typecheck and all tests (report only) | Report | done |
| D-06 | More tests for repeating reminders | Tests only | done |
| D-07 | Hinglish and Banglish quick-start for testers | Docs | done |
| D-08 | Turn tester feedback into issue drafts | Docs | todo (needs owner input) |
| D-09 | Bring README "Current capabilities" up to date | Docs | done |
| D-10 | CI uses Node 24 like the app | Config | done |
| D-11 | More tests for the command router | Tests only | done |
| D-12 | Fix tester docs after Codex batch 6 | Docs | done |
| D-13 | README voice sentence after batch 6 | Docs | done |
| D-14 | Why the setup-scripts test fails to clean up (report only) | Report | done |
| D-15 | Why the PowerShell helper tests time out (report only) | Report | done |
| D-16 | Mark what the roadmap already has | Docs | done |
| D-17 | Document the low-RAM test:node rerun in TESTING.md | Docs | done |
| D-18 | Fresh-PC install check: owner-only paths in setup (report only) | Report | done |
| D-19 | Router regression test: "ताज बोलो" must not match "तेज़ बोलो" | Tests only | done |
| D-20 | Setup-scripts test: run native probes from the project root | PowerShell | done |
| D-21 | Windows helper: separate start-up limit from the request timer | TypeScript + tests | done |
| D-22 | DeepSeek rules: own clone, sandbox test limits | Docs | done |
| D-23 | Report: does doctor warn when the model-cache drive is low | Report | done |
| D-24 | Natural voice backchanneling | Voice | blocked (reminder only: after voice turn-taking and echo handling are reliable) |
| D-25 | Report: does CHANGELOG.md cover the work since v0.1.22 | Report | done |
| D-26 | TESTING.md: PowerShell tests must be checked outside the sandbox | Docs | done |
| D-27 | Report: where the Kokoro 4-thread cap lives and if a test covers it | Report | done |
| D-28 | Report: what CI would need to also test production-pass | Report | done |
| D-29 | Router test: nukta-less "तेज बोलो" routes like "तेज़ बोलो" | Tests only | done |
| D-30 | CHANGELOG.md: add an Unreleased section for work since v0.1.22 | Docs | done |
| D-31 | Doctor: warn when the model-cache drive is low on space | PowerShell | done |
| D-32 | Student Mode: knowledge-pack validator script | Node + tests | done |
| D-33 | Student Mode: research brief and official-source allowlist | Docs | done |
| D-34 | Student Mode: database schema and security rules (SQL file) | SQL + docs | done |
| D-35 | Student Mode: owner setup (code location, accounts, keys, installs) | Owner | decided 2026-12-07; owner makes the accounts |
| D-36 | Student Mode: web app skeleton and Maths tutor chat | Web app (Codex) | done (`132d685`; owner live check pending) |
| D-37 | Student Mode: sign-up, onboarding chat, guardian consent | Web app (Codex) | blocked (after D-34, D-36) |
| D-38 | Student Mode: admin panel, owner only | Web app (Codex) | blocked (after D-37) |
| D-39 | Student Mode: import Class 10 Maths as the first approved pack | Web app | blocked (after D-32, D-34, D-36) |
| D-40 | Student Mode: Bakshi researches a new subject (draft, verify, approve) | Web app (Codex) | blocked (after D-32, D-33, D-38) |
| D-41 | Student Mode: security and privacy review before real students | Report | blocked (after D-37, D-38, D-40) |
| D-42 | Sync STATUS.md and agent-tasks.md with finished D-22 to D-34 | Docs | done |
| D-43 | Locked-auth voice uses the same Kokoro thread cap | Python + tests | done |
| D-44 | Report: why the process-runner test exceeds its 15 s limit | Report | done |
| D-45 | Process runner: stop waiting after the timeout when taskkill fails | TypeScript + tests | done (`0a05674`) |
| D-46 | Sync STATUS.md and agent-tasks.md with finished D-42 to D-44 | Docs | done |
| D-47 | Sync STATUS.md and agent-tasks.md with D-45 review and D-46 done | Docs | done |
| D-48 | Report: what CHANGELOG Unreleased misses since D-30 (7992591) | Report | done |
| D-49 | CHANGELOG.md: add the Unreleased lines the D-48 audit proposed | Docs | done (by Claude, 2026-12-10) |
| D-50 | Sync STATUS.md and agent-tasks.md with D-47, D-48, D-35 and D-36 | Docs | done (`c6c2411`) |
| D-51 | Sync agent-tasks.md: D-50 done, D-49 blocked on missing T-035 report | Docs | done (`6ae815e`) |
| D-52 | Sync status docs: D-51 done at 6ae815e | Docs | done (`f004275`) |
| D-53 | Copy T-035's missing-entries table into the D-49 card body | Docs | done (by Claude, 2026-12-10) |
| D-54 | Sync status docs: D-52 done at f004275, D-53 blocked on T-035 | Docs | done (`5fcb2ae`) |
| D-55 | Report: which STATUS.md "Next" item 1 entries are already merged | Report | done (report T-042) |
| D-56 | Google Search through Gemini for live facts (setting, off by default) | TypeScript + tests | done (`ba87c44`, T-043) |
| D-57 | Report: design for multi-step PC control with approvals | Report | done (report T-044) |
| D-58 | Sync status docs: D-53 done, D-49 unblocked, D-54/55/57 finished | Docs | done (`1122750`, T-045) |
| D-59 | Report: why the reminders test fails in the full test:node run | Report | done (report T-046) |
| D-60 | Reminders test: use a fixed clock for the concurrent-create test | Tests only | done (`4f5e2fe`, T-047) |
| D-61 | Sync status docs: D-58 done (T-045), D-59 report done (T-046) | Docs | done (`6b78e67`, T-048) |
| D-62 | Report: why Gemini search is skipped when a turn offers other tools | Report | done (report T-049) |
| D-63 | Sync status docs: D-60, D-61 and D-62 finished | Docs | done (`fc88925`, T-050) |
| D-64 | Report: why hand-tracker and overlay tests fail to load in worktrees | Report | done (report T-051) |
| D-65 | Sync status docs: D-63 done (T-050), D-64 report done (T-051) | Docs | done (`2fcd4f6`, T-052) |
| D-66 | TESTING.md: worktrees without node_modules fail two test files | Docs | done (`cc3c7a5`, T-053) |
| D-67 | Sync status docs: D-65 done (T-052), D-66 done (T-053) | Docs | done (`adaa548`, T-054) |
| D-68 | Report: preview password attempt limit and error logging in student-web | Report | done (report T-055) |
| D-69 | Sync status docs: D-67 done (T-054), D-68 report done (T-055) | Docs | done (`3f52489`, T-056) |
| D-70 | Sync status docs: D-69 done (T-056) | Docs | done (`4921309`, T-057) |
| D-71 | Report: are the new v0.2.2–v0.2.3 and Gemini settings documented | Report | done (report T-058) |
| D-72 | README voice paragraph: conversation mode and backchannel defaults | Docs | done (`c152e96`, T-059) |
| D-73 | Sync status docs: D-70 done (T-057), D-71 report done (T-058) | Docs | done (`827284a`, T-060) |
| D-74 | Sync status docs: D-72 done (T-059), D-73 done (T-060) | Docs | done (`3a0708d`, T-061) |
| D-75 | BETA.md: how testers turn off conversation mode and mm-hmm | Docs | done (`b742073`, T-062) |
| D-76 | D-76 Sync status docs: D-74 done (T-061), D-75 done (T-062) | Docs | done (`26f5218`, T-063) |
| D-77 | README: mention BAKSHI_GEMINI_SEARCH, off by default, cost warning | Docs | done (`94310a5`, T-064) |
| D-78 | Sync status docs: D-76 done (T-063), D-77 done (T-064) | Docs | done (by Claude, 2026-12-14) |
| D-79 | Report: what CHANGELOG Unreleased misses for v0.2.2, v0.2.3, Gemini | Report | later (low value; after the pilot cards) |
| D-80 | Student Mode: shrink phone photos before sending | Web app + tests | done (`2c139b7`, T-065; phone check pending) |
| D-81 | Student Mode: limit wrong password attempts | Web app + tests | done (`1e3a310`, T-066) |
| D-82 | Student Mode: safe server error log | Web app + tests | done (`3098ead`, T-067) |
| D-85 | Student Mode: switch from Gemini to Anthropic | Web app + tests | done (`c98f746`, T-068) |
| D-83 | PC control: benchmark list of 30 spoken commands | Docs | done (`e85c518`, T-069) |
| D-84 | PC control: plan format and validation, nothing runs yet | TypeScript + tests | done (`4093860`, T-070) |
| D-86 | Student Mode: pilot codes, daily cap, off switch | Web app + tests | done (`7083374`, T-072; real counter not tried) |
| D-88 | Student Mode: safeguards for under-18s | Web app + tests | done (`04b71a5`, T-075; reviewed and typechecked by Claude) |
| D-89 | Sync status docs: D-81 to D-85 done (T-066 to T-070) | Docs | done (by Claude, 2026-12-14; T-071 not merged) |
| D-90 | Reminders: accept spelled-out numbers like "twenty minutes" | TypeScript + tests | done (`86d3dbe`, T-073) |
| D-91 | Sync status docs: D-90 done (T-073), D-86 done (T-072) | Docs | done (by Claude, 2026-12-16; T-074 dropped) |
| D-92 | Student Mode: prove no photo or message is saved | Web app + tests | done (`6039d89`, T-076; typecheck run by Claude) |
| D-93 | Student Mode: marking-check tool for 30 made-up answers | Script + tests | done (`3f30056`, T-077; typecheck fix and README merge by Claude) |
| D-94 | Student Mode: a code works only after parent consent | Web app + tests | done (`95b861c`, T-078) |
| D-95 | Student Mode: ready to put online on Vercel | Web app + tests | done (`c601ec7`, T-079; build and prompt trace checked by Claude) |
| D-96 | Report: security and privacy review of the pilot version | Report | done (report T-087: hold the pilot, 6 blockers to fix) |
| D-97 | Public website: home page | Static site | done (`57ee739`, T-081) |
| D-98 | Public website: beta waitlist, adults only | Site function + tests | done (`a5453f5`, T-082; typecheck fix by Claude) |
| D-99 | Public website: privacy page (draft) | Static site | done (`b2f654a`, T-088) |
| D-100 | Public website: automatic checks before launch | Script + tests | done (`0697ad8`, T-089) |
| D-87 | PC control: run an approved plan, with Stop and limits | TypeScript + tests | done (`5f51552`, T-085; reviewed and typechecked by Claude) |
| D-101 | PC control: approve a whole plan on one screen | HUD + tests | done (`42a96ef`, T-090) |
| D-102 | PC control: activity log records each action's result | TypeScript + tests | done (`f2d0d1d`, T-091) |
| D-103 | Brain: Google Search on turns that also offer tools | TypeScript + tests | done (`6c2df6f`, T-092) |
| D-104 | Student Mode: heart rules in the tutor | Web app + tests | done (`a286a00`, T-093) |
| D-106 | Student Mode: one shared sign-in lockout | Web app + tests | done (`13bfc04`, T-094) |
| D-107 | Student Mode: reports and feedback respect consent and the off switch | Web app + tests | done (`9d0d3a6`, T-095) |
| D-108 | Student Mode: one clear rule on names and getting to know the student | Docs + test | done (`79defed`, T-096) |
| D-109 | Student Mode: safety check with made-up risky messages | Script + tests | done (`4dee52f`, T-097) |
| D-110 | Student Mode: what is stored lists every record | Docs | done (`e9354db`, T-098) |
| D-111 | Student Mode: a tighter Content-Security-Policy | Web app + tests | done (`b20faa4`, T-099; build and one-CSP-header check by Claude) |
| D-112 | Student Mode: the server removes hidden photo details | Web app + tests | done (`1f07d3b`, T-100) |
| D-113 | PC control: Bakshi's own browser window (open, sign in once, Stop) | TypeScript + tests | done (`dc90b05`, T-101) |
| D-114 | PC control: Bakshi clicks and types in his own browser, safely | TypeScript + tests | done (`a2dca6d`, T-102) |
| D-115 | HUD: Bakshi's browser panel (sites, sign in, Stop) | HUD + tests | done (`430bf1f`, T-103) |
| D-116 | PC control: three browser safety fixes | TypeScript + tests | done (T-104 `ad367e2`) |
| D-117 | Brain menu: unknown prices are never shown as free | TypeScript + tests | done (T-105 `1b8530f`) |
| D-123 | PC control: files — find, read, create and edit with a preview, undo | TypeScript + tests | done (T-108 `fba3e52`, connected in v0.2.29 `b3c07f7`) |
| D-124 | PC control: files — move, rename, copy, delete to the Recycle Bin | TypeScript + tests | done (T-109 `c204bf2`) |
| D-125 | PC control: media basics — pause, next, volume, what's playing | TypeScript + PowerShell + tests | done (T-110 `2c607e2`) |
| D-131 | PC control: settings basics — brightness, dark mode, focus, battery and disk, lock | TypeScript + PowerShell + tests | done (T-111 `38adc59`) |
| D-132 | PC control: Wi-Fi, Bluetooth, sleep, restart and shut down, with a click | TypeScript + PowerShell + tests | done (T-112 `2a85397`) |
| D-133 | PC control: write a letter and save it as Word or PDF | TypeScript + tests | done (T-113 `808fa57`) |
| D-134 | YouTube Music: play a song in Bakshi's own browser | TypeScript + tests | done (T-116 `56a33a4`, connected in v0.2.30) |
| D-135 | HUD: say when the paid voice fell back to the local voice, and why | Voice + HUD + tests | done (T-117 `7d74f7b`) |
| D-136 | Gmail: read my important emails | TypeScript + tests | blocked (owner: Google sign-in and privacy choice, plan decisions 4 and 6) |
| D-137 | WhatsApp Web: read my unread chats in Bakshi's browser | TypeScript + tests | blocked (owner: WhatsApp choice, plan decision 5) |
| D-138 | Calendar: what's on tomorrow, add an event | TypeScript + tests | blocked (owner: Google sign-in, plan decision 4) |
| D-139 | Chat: give Bakshi a file or a zip (PDF, Word, PowerPoint, picture, text) | HUD + TypeScript + tests | done (Claude, v0.2.38) |
| D-140 | PC control: turn a PDF into an editable Word file, edit it, save it back as PDF | TypeScript + PowerShell + tests | done (Claude, v0.2.39) |
| D-141 | Bakshi asks a student about their course, remembers it and teaches from it | HUD + TypeScript + tests | done (Claude, v0.2.40) |
| D-142 | Heart layer on the PC: rules, notebook, follow-up, independence, corrections | HUD + TypeScript + tests | done (Claude, v0.2.41) |
| D-143 | Jobs on any website: look, one step, check, again; asks before anything is sent | HUD + TypeScript + tests | done (Claude, v0.2.42) |
| D-144 | Sign-in window always on the main screen; closing it with X counts; honest words about sign-in and missing course files | TypeScript + tests | done (Claude, v0.2.43) |
| D-145 | Pop-out comes when the full window is minimised during a talk, always on the main screen | Voice host + tests | done (Claude, v0.2.44) |
| D-146 | Bakshi knows his own features; live Google search is a switch, free lookups without it; he listens while he thinks | Brain + HUD + voice + tests | done (Claude, v0.2.45) |
| D-147 | Course-file questions no longer refused by Gemini; a failed answer is spoken, not shown as "Can't hear you" | Brain + voice + HUD + tests | done (Claude, v0.2.46) |
| D-148 | Watch one window and tell the owner when it is finished, failed or waiting (one Yes per watch) | Core + brain + Windows helper + HUD card + tests | done (Claude, v0.2.47) |
| D-149 | Live talk about one window: one Yes, a fresh picture with every question | Core + brain + Windows helper + HUD card + tests | done (Claude, v0.2.48) |
| D-150 | Teach before asking, a board for the working, plain maths, exam date repair, study mode that calls back from distractions | Core + brain + Windows helper + voice + HUD + tests | done (Claude, v0.2.49) |
| D-151 | Voice off, loading and on shown by the orb, with the voice button in the middle | HUD + orb | done (Claude, v0.2.50) |
| D-152 | Independent review of study mode, maths, board and voice look; 18 fixes with tests | Core + voice + HUD + tests | done (Claude, v0.2.51) |
| D-153 | Exam PDFs from course files and photos: copy, solve, check, print, correct one part | Core + brain + HUD + tests | done (Claude, v0.2.53); real answers not judged yet |
| D-154 | The whole conversation stays until Clear, with search and earlier messages | Core + HUD + tests | done (Claude, v0.2.53) |
| D-155 | Study view beside the orb, PDF beside the lesson, Wide | HUD | done (Claude, v0.2.53) |
| D-156 | No pictures of private pages; lesson, search and progress fixes from the first real lesson | Core + brain + tests | done (Claude, v0.2.53) |
| D-157 | Invite-only study website for college friends: accounts, private files and chats, PDFs, search, limits, spending cap | `college-web/` + two small core openings | built on `claude/college-web`, not merged, not online (Claude) |
| D-158 | A badly formed course-file request no longer ends the answer; failures log their reason | Core + brain + tests | done (Claude, v0.2.54) |
| D-159 | Course-file search understands unit numbers (4 = IV) and skips doubles | Core + tests | done (Claude, v0.2.56) |
| D-160 | Open any installed app, or a page in the owner's own Brave, Edge or Chrome; up to four side by side | Core + tests | done (Claude, v0.2.57) |
| D-161 | After a robot check Bakshi looks at his page again and goes on; lookups avoid search engines | Core + tests | done (Claude, v0.2.57) |
| D-162 | Rules for every lesson are really saved and followed | Core + HUD + tests | done (Claude, v0.2.57) |
| D-118 | Brain: an approval stays with the brain it was shown for | TypeScript + tests | done (T-106 `09c936b`) |
| D-119 | Student Mode: maths shows correctly in more answers | Web app + tests | done (T-107 `14e8773`) |
| D-120 | HUD: the mini panel says when Stop didn't work | HUD | todo |
| D-121 | Voice: a brain race that times and scores each model | Voice | dropped (owner 2026-12-21: Gemini only for now) |
| D-122 | Brain menu: only a short, tested list of brains | HUD | dropped (owner 2026-12-21: OpenRouter list removed in v0.2.23) |
| D-126 | Voice: Alt+Space also starts and stops Grok and Fish | Voice + HUD | dropped (v0.2.24: Grok and Fish are only the speaking voice now; Alt+Space stops answers since v0.2.26) |
| D-127 | Voice: Grok and Fish approvals show in the main approval card | HUD | dropped (v0.2.24: Grok and Fish are only the speaking voice now; Alt+Space stops answers since v0.2.26) |
| D-128 | Voice: the local voice comes back after a cut Grok or Fish talk | HUD + tests | dropped (v0.2.24: Grok and Fish are only the speaking voice now; Alt+Space stops answers since v0.2.26) |
| D-129 | HUD: "Can't hear you" clears itself and says why | HUD | done (T-119, v0.2.32) |
| D-130 | Brain: the API refuses OpenRouter picks too | TypeScript + tests | todo |
| D-105 | Brain: choose the brain from inside Bakshi | TypeScript + HUD + tests | done (Claude, v0.2.7; any OpenRouter model, owner's request) |

Review notes (2026-11-29, Claude): D-01–D-07 merged into `production-pass`.
Fixed in the merge: D-01 had dropped `$ErrorActionPreference = 'Stop'`;
D-03 called the computer actions "opt-in" (not in USER_GUIDE.md); D-07 left
out the "some FAILs are normal" doctor note. Next time: work in
`D:\bakshi\Bakshi-DeepSeek`, not the main checkout, and commit your report.

---

## D-01 — Voice tests use the same Python lookup as the launcher

**Why:** `scripts/test-voice.ps1` has its own copy of "find the voice
Python". It misses places the launcher checks (a `python-env` folder next to
the data folder), so `npm run test:voice` can fail on a tester's PC even when
Bakshi itself starts fine.

**Files:** `scripts/test-voice.ps1`. Read `scripts/voice-tool.ps1` (lines
11–15) to see how it reuses `Resolve-BakshiVoicePython` from
`scripts/start-bakshi.ps1`.

**Do:** make `test-voice.ps1` dot-source `start-bakshi.ps1` and call
`Resolve-BakshiVoicePython -ProjectRoot $repoRoot`, the same way
`voice-tool.ps1` does. Remove the duplicated lookup. Keep the rest
(`unittest discover` call) unchanged. Do **not** edit `start-bakshi.ps1`.

**Done when:** `npm run test:voice` and `npm run test:launcher` both pass,
and the diff only touches `scripts/test-voice.ps1`.

---

## D-02 — Romanized Hindi/Bengali voice commands

**Why:** "तेज़ बोलो" and "আস্তে বলো" are in the command list, but the user
guide says they're unreliable. Speech-to-text often writes them in English
letters ("tez bolo", "dheere bolo", "aaste bolo") or without the nukta dot
("तेज बोलो"), so they don't match.

**Files:** `core/skills/voiceSettingsSkill.ts` (the `FASTER` and `SLOWER`
lists near the top), `tests/voice-settings-skill.test.ts`.

**Do:**
- Add common variants to `FASTER`: `tez bolo`, `thoda tez bolo`, `jaldi bolo`,
  `तेज बोलो` (no nukta). Bengali: `taratari bolo`.
- Add to `SLOWER`: `dheere bolo`, `dhire bolo`, `aaram se bolo`,
  `धीरे-धीरे बोलो`. Bengali: `aste bolo`, `aaste bolo`.
- Add tests that each new phrase changes the speed in the right direction,
  and one test that an unrelated sentence starting with "tez" (for example
  "tez hawa chal rahi hai") does **not** match. If it does match, report it;
  don't change the matching logic in `includesAny`.

**Done when:** `npm run typecheck` and `npm run test:node` pass; the diff
touches only those two files.

---

## D-03 — Fix the out-of-date privacy section in TESTING.md

**Why:** `docs/TESTING.md` "What happens to your data" says only the Michael
voice exists and that "screenshot/clipboard drafts are not registered in this
checkout". Both are out of date: there are 12 voices plus Hindi, and
screenshot, window text, click/type and clipboard all exist behind the white
Windows Yes/No box.

**Files:** `docs/TESTING.md` (that section and the line near "Bluetooth
playback… Michael is"). Use `docs/USER_GUIDE.md` ("See or act on your
computer") and `CHANGELOG.md` as the source of truth.

**Do:** rewrite only the outdated sentences, in the same plain style. Don't
add new claims that aren't in USER_GUIDE.md or CHANGELOG.md.

**Done when:** every changed sentence matches USER_GUIDE.md/CHANGELOG.md;
no other files changed.

---

## D-04 — Docs-vs-code check (report only)

**Why:** docs drift. We want a list of statements that no longer match the
code, so Claude/Codex can fix them in one go.

**Files to read:** `docs/BETA.md`, `docs/USER_GUIDE.md`, `docs/SETUP.md`,
`docs/TESTING.md`, `README.md`, `package.json` scripts, `.env.example`.

**Do:** for each command, npm script, env setting, file path and feature claim
in those docs, check it exists in the repo. Write
`docs/agent-reports/D-04.md` with a table: doc file + line, the statement,
what the code actually shows (file + line), and "wrong / outdated / ok but
unclear". Only list problems. **Don't change any docs.**

Known starting point: `docs/BETA.md` says the launcher only knows the owner's
Python path. `scripts/start-bakshi.ps1` (`Resolve-BakshiVoicePython`) now
also checks a `python-env` folder next to the data folder. Confirm and list it.

**Done when:** the report exists and every row has a file + line reference.

---

## D-05 — Health check: typecheck and all tests (report only)

**Do:** on a fresh `deepseek/D-05` branch, run `npm run typecheck`,
`npm run test:node`, `npm run test:voice`, `npm run test:launcher`. Write
`docs/agent-reports/D-05.md`: for each command, pass/fail, the summary line
(counts), and for each failure the test name and the first 5 lines of the
error. **Don't fix anything.** If a command can't run (for example Python
not found), say exactly which error you got.

**Done when:** the report covers all four commands.

---

## D-06 — More tests for repeating reminders

**Why:** repeating reminders ("every weekday at 8 am", "every 30 minutes")
are new (v0.1.20) and only lightly tested.

**Files:** `tests/recurring-reminders.test.ts` (add tests here). Read the
reminder code it imports to understand the behaviour, but **don't change
source files**.

**Do:** add tests for edge cases, for example:
- "every 4 minutes" is refused (minimum is 5), "every 5 minutes" works,
  "every 25 hours" is refused (maximum is 24 hours)
- "every weekday at 8 am" set on a Friday evening next fires on Monday 8 am
- "every Monday at 8 am" set on a Monday at 9 am fires next week
- cancelling a repeat by name removes the whole series

Set times and time zones the same way the existing tests in that file do.

**Done when:** `npm run test:node` passes with the new tests. If a new test
shows a real bug, keep that test but mark it with `test.skip` **and** a
comment `// BUG: …`, and describe it in the report (this is the one allowed
use of skip).

---

## D-07 — Hinglish and Banglish quick-start for testers

**Why:** the first tester reads Hinglish and Banglish (Bengali in English
letters) more comfortably than formal English.

**Files:** create `docs/BETA_HINGLISH.md` and `docs/BETA_BANGLISH.md`.

**Do:** short versions (about one screen each) of `docs/BETA.md`: what it
is, what you need, install commands, the 3 known issues that matter most,
the "What to try" list, how to report. Casual tone ("bhai", "tor/tera"), all
in English letters (no Devanagari or Bengali script). Keep commands, file
names and links exactly as in BETA.md. Add a link to both at the top of
`docs/BETA.md`.

**Done when:** both files exist, every command/link is copied exactly from
BETA.md, and BETA.md has one new line linking them.

---

## D-08 — Turn tester feedback into issue drafts

**Needs owner input:** the owner pastes the tester's feedback (WhatsApp
messages, notes) into the session. Remove any phone numbers, emails or keys
from what you write.

**Do:** write `docs/beta-feedback/<YYYY-MM-DD>.md` with one section per
problem or idea: short title, what happened, steps to reproduce (if known),
expected result, which feature/doc it touches (file names if you can find
them), and a label: `bug`, `setup`, `docs`, `idea`. Group duplicates. **Don't
fix anything and don't create GitHub issues** — the owner does that.

**Done when:** every point from the pasted feedback is in the file once.

---

## D-09 — Bring README "Current capabilities" up to date

**Why:** the README list (lines 13–30) was written before v0.1.16. It says
the voice is only "Michael", lists only Gemini or OpenAI, and leaves out
features testers now use.

**Files:** `README.md` only (the "Current capabilities" list and the line
above it that says "Startup registration … not present"). Source of truth:
`docs/USER_GUIDE.md`, `CHANGELOG.md`, `.env.example` (the `Providers:` line).

**Do:**
- Line 24: say Kokoro TTS with 12 English voices, plus Hindi voices with the
  Kokoro v1.0 model (as in USER_GUIDE.md "Voice" bullets).
- Line 18: list the providers exactly as `.env.example` names them.
- Add short bullets, one each, for: timers and repeating reminders; voice
  settings by voice ("speak faster", "change your voice to Onyx"); the four
  approval-each-time computer actions (screenshot, window text, click/type,
  clipboard) with the white Windows Yes/No box; Features panel and Test
  checklist. Wording from USER_GUIDE.md/CHANGELOG.md, no new claims.
- Check lines 21–22 ("no … other desktop control", "no window contents …
  clicks"): if they now contradict the computer-actions bullet, reword them
  to say those *specific* tools are read-only. Check "Startup registration …
  not present" against `CHANGELOG.md` (opt-in autostart) and fix if wrong.

**Done when:** every changed line matches USER_GUIDE.md, CHANGELOG.md or
`.env.example` (say which in the report); only `README.md` changed.

---

## D-10 — CI uses Node 24 like the app

**Why:** the app runs on Node 24, but `.github/workflows/ci.yml` line 18 sets
`node-version: "22"`, so GitHub tests on a different Node than the PC.

**Files:** `.github/workflows/ci.yml` only.

**Do:** change `node-version` to `"24"`. Change nothing else in the file. In
the report, list which npm scripts the workflow runs, and note anything in
it that would fail on a fresh Windows runner (for example a step that needs
`F:\` paths, a voice model or `.env.local`). Don't fix those; just list them.

**Done when:** the diff is one line in `ci.yml`, and the report lists the
workflow steps. No tests needed (CI only runs on GitHub after the owner
pushes).

---

## D-11 — More tests for the command router

**Why:** `core/skills/router.ts` decides which skill gets every message, but
`tests/router.test.ts` has only 2 tests. It strips Hindi/Bengali vowel signs
(`\p{M}`) before comparing, so two different Hindi words with the same
consonants may match each other (for example "ताज बोलो" vs "तेज बोलो").

**Files:** add tests to `tests/router.test.ts`. Read `core/skills/router.ts`
and the skills you register, but **don't change source files**.

**Do:** add tests for:
- exact phrase vs phrase followed by more words ("slow down please" routes;
  "slow cooker recipes" does not route to voice settings)
- a phrase in the middle of a sentence does not route (prefix only)
- punctuation and case: "SPEAK FASTER!!" routes like "speak faster"
- when two skills match, the higher score wins, and ties are broken the same
  way every time (look at the `sort` in `route()`)
- Hindi/Bengali: "तेज़ बोलो" and "আস্তে বলো" route to `voice-settings`
  (register `createVoiceSettingsSkill` like `tests/voice-settings-skill.test.ts`
  does); "ताज बोलो" (a different word) should **not** route there
- an empty or punctuation-only message returns `null`

**Done when:** `npm run typecheck` and `npm run test:node` pass. If a test
shows a real bug (the "ताज बोलो" case probably will), keep it with
`test.skip` **and** a `// BUG: …` comment, and explain it in the report.

---

## D-12 — Fix tester docs after Codex batch 6

**Blocked:** start only after Claude marks this card `todo` (Codex batch 6
must be merged first; it edits `docs/BETA.md` and `docs/SETUP.md`).

**Why:** D-04 found outdated statements that batch 6 may or may not fix.

**Files:** `docs/BETA.md`, `docs/SETUP.md`, `docs/BETA_HINGLISH.md`,
`docs/BETA_BANGLISH.md`.

**Do:** for each statement below, check it against the code and fix it only
if it is still wrong:
- "the launcher has a fallback path that only exists on the owner's PC"
  (BETA.md, both quick starts) and "`start-bakshi.ps1` still has an
  owner-specific `D:\bakshi\python-env\python.exe` fallback" (SETUP.md
  "Suggested follow-ups"). The truth is `Resolve-BakshiVoicePython` in
  `scripts/start-bakshi.ps1`.
- "Hindi/Bengali voice commands ("तेज़ बोलो") are not reliable yet" (BETA.md
  known issues). They were fixed on 2026-11-29 (commit 05bddcb): typed
  commands work in either script or English letters; spoken ones depend on
  speech-to-text. Copy the wording from `docs/USER_GUIDE.md`.
- "English voice only … setup does not download yet" (BETA.md and both quick
  starts): check what batch 6 changed in `scripts/setup-bakshi.ps1`.
Keep the quick starts in step with BETA.md: same commands, same known issues.

**Done when:** each item is fixed or confirmed still true (say which in the
report), and every command/link in the quick starts is copied exactly from
BETA.md.

---

## D-13 — README voice sentence after batch 6

**Why:** `README.md` line 75 says "the installed Michael TTS voice remains
English-oriented; multilingual audio quality is not claimed". Batch 6 added
an opt-in multilingual Kokoro model with Hindi voices (`-MultiLangVoice` in
`scripts/setup-bakshi.ps1`), and line 24 of the same README already says so.

**Files:** `README.md` only.

**Do:** rewrite that one sentence so it matches line 24 and `docs/BETA.md`
("Voice defaults to English (Michael)…"): English by default, Hindi voices
after the optional download, Bengali speech not available yet. Also check the
provider list on line 18 against `core/llm.ts` and fix it only if a name is
wrong. Change nothing else.

**Done when:** the diff touches only those lines, and the report quotes the
old and new sentence and names the code lines you checked.

---

## D-14 — Why the setup-scripts test fails to clean up (report only)

**Why:** on the owner's PC `npm run test:launcher` fails in
`tests/setup-scripts.test.ps1`: the `finally` block's `Remove-Item` on the
`bakshi-setup-test-<guid>` temp folder says the folder is "in use". It also
failed before batch 6, so it is not a new bug in setup.

**Files:** read `tests/setup-scripts.test.ps1` and the scripts it calls.
**Don't change any file**; write only the report.

**Do:** find what still holds the folder open when the `finally` runs (a
child process, a `Start-Process`, an open file handle, the current
directory). Quote the exact lines. Suggest the smallest safe fix (for
example waiting for a process, or a short retry), but don't apply it.

**Done when:** the report names the likely cause with line numbers, says how
sure you are, and proposes one fix. No source or test changes.

---

## D-15 — Why the PowerShell helper tests time out (report only)

**Why:** `tests/windows-helper.test.ts` has 2 tests that time out on the
owner's PC (since 2026-12-03, also without batch 6). They start
`powershell.exe` through the warm helper (`WaitOne(` timeouts, 20 s).

**Files:** read `tests/windows-helper.test.ts` and the helper it tests.
**Don't change any file**; write only the report.

**Do:** run only that file (`node --test tests/windows-helper.test.ts`) once
and report pass/fail counts and how long each test took. Then read the
helper code and list what could make a first PowerShell start take longer
than 20 s (antivirus, profile loading, low RAM, many agents running). Say
whether the timeout is too tight or something waits forever.

**Done when:** the report has the counts, timings and one suggested fix.
No source or test changes.

---

## D-16 — Mark what the roadmap already has

**Why:** `docs/ROADMAP.md` "Next increments" was written before the Hindi
voice option (batch 6), the Agent Room and other recent work, so some items
may be partly done.

**Files:** `docs/ROADMAP.md` only.

**Do:** for each of the 6 "Next increments", check `README.md`,
`CHANGELOG.md` and the code, then add one short "Status:" line under it
(done / partly done: what exists / not started). Don't rewrite the goals and
don't add new items.

**Done when:** each increment has a Status line backed by a file or
CHANGELOG entry named in the report.

---

## D-17 — Document the low-RAM test:node rerun in TESTING.md

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps: "`npm run test:node` can crash whole test files with "VirtualAlloc failed" when the PC is low on RAM; rerun those files with `--test-concurrency=1`." Not verified: whether docs/TESTING.md already mentions this.

**Files:** docs/TESTING.md

**Do:** Search docs/TESTING.md for "VirtualAlloc" and "test-concurrency". If neither appears, add a short note in the same plain style next to the existing test:node instructions, saying that crashes with "VirtualAlloc failed" on a low-RAM PC are not real test failures, and that you can rerun the affected files with --test-concurrency=1. Use only the wording facts in the STATUS.md line above. If the note is already there, change nothing and say so in the branch's commit message.

**Done when:** The diff touches only docs/TESTING.md, adds at most about 10 lines, and every claim in it matches the STATUS.md Known gaps line. Or there is no diff and the commit message says the note already exists.

---

## D-18 — Fresh-PC install check: owner-only paths in setup (report only)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps: "Fresh-PC install never tested before the co-founder's run." and In progress: "Co-founder / First outside install from `docs/BETA.md`".

**Files:** read only (write docs/agent-reports/<card-id>.md)

**Do:** Follow docs/BETA.md step by step without running anything. For each step, read the script it calls (for example scripts/setup-bakshi.ps1 and scripts/start-bakshi.ps1) and list every hard-coded path, drive letter, user name, or file that only exists on the owner's PC (such as D:\bakshi). Also list anything a fresh PC would need that BETA.md does not mention. Write a table with the doc or script file + line, what it assumes, and why it could break on a fresh PC, and change no other files.

**Done when:** docs/agent-reports/<card-id>.md exists, every row has a file + line reference, and no other files are changed.

---

## D-19 — Router regression test: "ताज बोलो" must not match "तेज़ बोलो"

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Next 1: "router fix: "ताज बोलो" no longer matches "तेज़ बोलो" (vowel signs kept, nukta ignored)." Not verified: whether tests/router.test.ts (T-005) already covers this.

**Files:** tests/router.test.ts

**Do:** Read tests/router.test.ts first. If no test covers this case, add tests for three things: "ताज बोलो" does not route to the speed-up command, "तेज़ बोलो" and "तेज बोलो" (with and without the nukta) both do, and an equivalent Bengali vowel-sign pair is told apart if the existing speed phrases include one. Register createVoiceSettingsSkill() before constructing IntentRouter (team memory 9 and 10). Do not change core/skills/router.ts. If a test fails, report it instead of fixing it, and if the case is already covered, report that and stop.

**Done when:** `node --test tests/router.test.ts` passes on Node 24, and the diff touches only tests/router.test.ts. Or a short report says the case is already covered, or which new test fails and why.

---

## D-20 — Setup-scripts test: run native probes from the project root

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps: "`tests/setup-scripts.test.ps1` fails on this PC: temp folder "in use"." D-14's report says "Proposed fix: give those probes the project root as working directory. Not applied yet."

**Files:** tests/setup-scripts.test.ps1

**Do:** Read tasks/board/reports/T-008.md first. For the native probes at test lines 235, 243 and 245 (re-check the line numbers, since they may have moved), use the project root as the working directory instead of the temp fixture. Leave the probes' arguments, the assertions and the cleanup logic unchanged. If a probe can't run from the project root without changing what it tests, stop and write that in the branch's notes instead of reworking the test.

**Done when:** The diff touches only tests/setup-scripts.test.ps1 and only the working-directory part of those probes. The setup-scripts test runs on this PC with no "in use" cleanup failure, and the helper attaches the before and after output. Not verified: which npm script runs this file. The helper should find it in package.json (read only) and name it in the notes.

---

## D-21 — Windows helper: separate start-up limit from the request timer

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps: "`tests/windows-helper.test.ts`: 2 tests time out (22 s each)." D-15's report says "Proposed fix: a "ready" signal after start-up with its own time limit, then start the request timer. Not applied yet".

**Files:** core/integrations/windowsHelper.ts, tests/windows-helper.test.ts

**Do:** Read tasks/board/reports/T-009.md and core/integrations/windowsHelper.ts L104–110 first. Add a "ready" step after PowerShell start-up with its own time limit, and start the existing request timer only after ready. Add a test that a slow start-up within the start-up limit no longer counts against the request timer, and keep a test that a request that never answers still times out. Assumption: the helper may also drive computer actions that sit behind the Windows Yes/No box. If the timer logic touches approval code, stop and report instead of changing it.

**Done when:** The diff touches only those two files and stays under about 200 changed lines. `npm run typecheck` passes. `node --test --test-concurrency=1 tests/windows-helper.test.ts` passes on this PC, including the 2 tests that timed out before, and the helper attaches that output. No approval-related code is changed.

---

## D-22 — DeepSeek rules: own clone, sandbox test limits

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps says "DeepSeek worked in `D:\bakshi\Ai-Assistant` instead of its own clone; it should use `D:\bakshi\Bakshi-DeepSeek`. Its sandbox can't run `test:launcher` (Start-Process denied) and needs `--test-concurrency=2` for `test:node` when RAM is low." The 2026-11-29 review note also asks DeepSeek to "work in `D:\bakshi\Bakshi-DeepSeek`, not the main checkout, and commit your report."

**Files:** docs/DEEPSEEK_RULES.md (Assumption: the path is docs/, since docs/agent-tasks.md links it as a sibling file. Confirm before editing.)

**Do:** Read DEEPSEEK_RULES.md first. I was not given it, so it may already cover some of this. Add only what is missing, in the same plain style: always work in D:\bakshi\Bakshi-DeepSeek, never D:\bakshi\Ai-Assistant; if test:launcher fails with "Start-Process denied", say so in the hand-off instead of skipping it silently; when RAM is low, run test:node with --test-concurrency=2; commit your report. Add nothing that STATUS.md or agent-tasks.md does not already say.

**Done when:** The diff touches only DEEPSEEK_RULES.md and stays under about 40 lines. Each added sentence can be traced to the Known gaps line or the review note quoted above, and no rule appears twice.

---

## D-23 — Report: does doctor warn when the model-cache drive is low

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps says "Fresh-PC install never tested before the co-founder's run," and the Agent Room row says "Open: C: down to ~1.5 GB free." Team memory item 28 says "The default model cache is in the current user's profile. Doctor's disk-space probes cover only the project and data drives."

**Files:** read only (the report goes in docs/agent-reports/<card-id>.md, following the D-04 convention)

**Do:** Find the doctor's disk-space probe. Not verified: which file holds it. Start from scripts/setup-bakshi.ps1, which runs doctor in preview with -NoWriteProbe (memory item 24), and follow the calls. Report which drives are checked, the thresholds, whether the user-profile model cache drive is checked, and what a fresh install does when that drive has less room than the downloads need. Not verified: the download sizes; quote them only from code or docs, with file and line. End with a proposed fix and do not apply it.

**Done when:** The report exists and is committed, and only that file changed. Every claim has a file:line reference or is marked "Not verified". It answers yes or no to "Is the model-cache drive probed?" and gives one proposed fix.

---

## D-24 — Natural voice backchanneling

_Backlog reminder from the owner, 2026-12-04. **Do not implement yet.** No
agent starts this card; only the owner changes it to `todo`._

**Wait until:** the existing voice turn-taking and echo handling are reliable
in live tests on the owner's PC.

**Idea:** Bakshi should feel like it is listening while the owner speaks. In
an active conversation, during a natural pause in a longer explanation, it can
now and then give a brief, quiet "mm-hmm", "yeah" or a subtle nonverbal sound.
A soft tongue click is optional, only if it sounds natural. Short questions
like "What time is it?" get no acknowledgement.

**Rules:**
- It stays quiet if the owner keeps speaking.
- An acknowledgement never ends the owner's turn and never submits a partial
  transcript.
- Optional (a setting), off in Quiet Mode, and spoken in Bakshi's own voice.
- It must not delay the actual reply.

**Done when (live, owner's PC):** tested with the PC mic and with the Echo
Dot: Bakshi never transcribes its own acknowledgement sounds, never talks over
the owner, and the reply time is unchanged.

---

## D-25 — Report: does CHANGELOG.md cover the work since v0.1.22

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Next 1 lists many changes "Since v0.1.22 (2026-12-03, not pushed)", such as Agent Room /continue, auto-merge copying node_modules on exFAT, and the router fix where "ताज बोलो" no longer matches "तेज़ बोलो". Not verified: whether CHANGELOG.md already records any of them.

**Files:** read only (CHANGELOG.md, docs/STATUS.md, git log of production-pass since tag v0.1.22)

**Do:** Compare each item in STATUS.md Next 1 with CHANGELOG.md and with `git -c safe.directory=* log v0.1.22..production-pass --oneline`. List each change as "in CHANGELOG", "missing" or "unclear", with the commit hash where you can find one. Propose the exact missing lines, but do not edit CHANGELOG.md. Put any commit you could not match to a STATUS.md item in its own list.

**Done when:** The report has one row for every item in STATUS.md Next 1, each row has a status and a commit hash or "not found", and no tracked file changed.

---

## D-26 — TESTING.md: PowerShell tests must be checked outside the sandbox

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps says "Codex's sandbox can't run PowerShell, so its reviews say FIX FIRST for these; check them on the owner's PC", for tests/setup-scripts.test.ps1 (187/187) and tests/windows-helper.test.ts (6/6). Not verified: whether TESTING.md already says this.

**Files:** docs/TESTING.md

**Do:** Read docs/TESTING.md first. If it does not already say so, add a short plain note. The note should say that tests/setup-scripts.test.ps1 and tests/windows-helper.test.ts need a real PowerShell, that agent sandboxes can't run them, and that a reviewer's FIX FIRST on those files alone should be checked on the owner's PC. Use only the facts in STATUS.md Known gaps and add no new pass counts or commands. If the note is already there, change nothing and say so in the task notes.

**Done when:** The diff touches only docs/TESTING.md, is under about 20 lines, and every sentence matches the STATUS.md Known gaps lines. If nothing changed, the task notes quote the existing TESTING.md lines that already cover this.

---

## D-27 — Report: where the Kokoro 4-thread cap lives and if a test covers it

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps says "Kokoro now uses at most 4 threads (Agent Room T-001: 4 threads 1.95 s vs 8 threads 2.66 s to first audio on the owner's i7-13650HX); live reply time not re-measured yet." Not verified: which file sets the cap, and whether any test would catch it if it were removed.

**Files:** read only

**Do:** Find where the Kokoro thread count is set for the live app, not the benchmark. Team memory 4 only covers `benchmark.KokoroMichaelAdapter` passing `num_threads`. Report the exact file and line, whether the value is hard-coded or configurable, and whether any existing test checks it. If no test exists, propose a small test in the report without writing it, naming the test file it would belong in. Do not time anything or run a live voice test.

**Done when:** The report names the file:line of the live thread setting, quotes the line, lists any covering tests by file:line or says "none found", and changes no tracked files.

---

## D-28 — Report: what CI would need to also test production-pass

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Known gaps says "CI (`.github/workflows/ci.yml`) runs only on pushes/PRs to `main`, which is still the Nov 9 version, so it doesn't test `production-pass` yet."

**Files:** read only

**Do:** Read `.github/workflows/ci.yml` without editing it, and quote its trigger section. List which `npm` scripts it runs, and which of those need PowerShell or Windows (see the Known gaps note on PowerShell tests). In the report, propose the smallest trigger change that would include `production-pass`, as text only. Leave the choice between that and updating `main` for the owner.

**Done when:** The report quotes the current trigger lines with line numbers, lists the jobs and steps it runs, and gives one proposed trigger snippet. `git status` shows no tracked changes, and nothing under `.github/` is modified.

---

## D-29 — Router test: nukta-less "तेज बोलो" routes like "तेज़ बोलो"

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Next 1 says the router fix keeps "vowel signs kept, nukta ignored". D-19 tested the vowel-sign half ("ताज बोलो" must not match). Not verified: whether a router-level test covers the nukta-ignored half.

**Files:** tests/router.test.ts

**Do:** First search `tests/router.test.ts` for an existing test that routes "तेज बोलो" (no nukta). If one exists, stop and report its line instead of adding a duplicate. If none exists, add one test showing that "तेज बोलो" and "तेज़ बोलो" give the same routing decision. Register `createVoiceSettingsSkill()` before constructing `IntentRouter`, following team memory 6 and 7. Do not change `core/skills/router.ts`. If the test fails, report the failure output instead of fixing the router.

**Done when:** `node --test --test-concurrency=1 tests/router.test.ts` passes with the new test included, or the report cites the existing test. The diff touches only `tests/router.test.ts`.

---

## D-30 — CHANGELOG.md: add an Unreleased section for work since v0.1.22

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The T-018 report found "CHANGELOG.md still ends at v0.1.22" and lists "16 missing changes and one planning item marked unclear". STATUS.md Next 1 lists that work as "Since v0.1.22 (2026-12-03, not pushed): Agent Room /continue + ready DeepSeek checkouts (Codex), auto-merge copies node_modules on exFAT instead of failing, …".

**Files:** CHANGELOG.md

**Do:** Add an "Unreleased" section above v0.1.22 with one short line for each item T-018 marked "missing". Take the items from tasks/board/reports/T-018.md, which is local and git-ignored. If that file isn't readable from the helper's checkout, use only the items listed under Next 1 in STATUS.md. Leave out "Brief Codex batch 7" because T-018 marked it unclear. Use the full git log rather than first-parent (team memory 25), and credit the T-006 tester-guide change to 8338608, not to the merge be5785a (team memory 26).

**Done when:** `git diff --stat` shows only CHANGELOG.md changed. The new section sits above v0.1.22, and each line matches an item in T-018 or STATUS.md Next 1. Nothing is listed that isn't in those sources, and there is no version number or date for an unreleased tag.

---

## D-31 — Doctor: warn when the model-cache drive is low on space

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The T-017 report says "Doctor checks free space on the project and data drive roots… A separate cache drive gets no free-space warning." Team memory 15 also records "Doctor's disk-space probes cover only the project and data drives."

**Files:** scripts/bakshi-doctor.ps1, tests/setup-scripts.test.ps1

**Do:** Add a "model-space" check next to project-space and data-space (scripts/bakshi-doctor.ps1:208–215). Read the model root the way T-017 describes: BAKSHI_VOICE_MODEL_DIR, or `.cache\bakshi-voice\models` under the user profile. Use the same 10 GiB WARN threshold and FAIL-on-throw behavior. Skip the check, or mark it as covered, when the model root is on the same drive as the project or data folder, so the same drive isn't reported twice. Add a test case for a separate cache drive and one for a shared drive. First check whether tests/setup-scripts.test.ps1 already has doctor space-check cases; if it does, add the new cases next to them.

**Done when:** The diff touches only those two files and is under about 200 lines. `npm run test:launcher` passes when run outside the agent sandbox on the owner's PC; per the Known gaps note in STATUS.md, sandbox FIX FIRST results for PowerShell tests don't count. Doctor output shows a model-space line only when the cache is on a separate drive.

---

## Student Mode cards (D-32 to D-41)

_Added by Claude, 2026-12-05, at the owner's request. Read
[student-mode/PLAN.md](student-mode/PLAN.md) first: it has the stack, roles,
tables, admin panel and research pipeline. Student Mode is a separate web app:
never add PC-control features to it and never change desktop Bakshi's auth
(`core/localHttp.ts`) for it. No installs, accounts or keys without the
owner (card D-35)._

---

## D-32 — Student Mode: knowledge-pack validator script

**Why:** Every subject pack (the first is
`docs/student-mode/class10-maths-knowledge.md`) must have the same shape and
must never contain answer keys, so the research pipeline (D-40) has something
to check its drafts against.

**Files:** `tools/student-mode/check-pack.mjs` (new),
`tools/student-mode/PACK-FORMAT.md` (new), `tests/student-pack.test.ts` (new).

**Do:** Write PACK-FORMAT.md describing the required sections, based on the
Maths pack: scope and exam pattern, chapter priority, plans, how to teach,
marking and mistakes, key facts/formulas, verified questions, official
sources. Write `check-pack.mjs <file>` (Node built-ins only, no packages) that
prints PASS or a list of problems and exits 1 on problems. Check: every
required heading is present; every question row has a label from VERIFIED
PYQ / OFFICIAL SQP / PYQ-BASED / EXPECTED QUESTION / practice; every
VERIFIED PYQ and OFFICIAL SQP row names a year or session; the Official
sources section has at least one https link on an allowlisted domain
(cbseacademic.nic.in, cbse.gov.in, ncert.nic.in); and the text has no answer
key (headings or lines like "Answer key", "Answers:", "Solutions:" or
"Rubric"). Tests: the real Maths pack passes; a copy with a missing heading,
an unlabelled question, an answer-key line and a non-allowlisted source link
each fails with a clear message.

**Done when:** `node tools/student-mode/check-pack.mjs
docs/student-mode/class10-maths-knowledge.md` prints PASS, `npm run
test:node` passes, and the diff touches only the three new files.

---

## D-33 — Student Mode: research brief and official-source allowlist

**Why:** When Bakshi researches a new subject (D-40) it needs fixed rules,
like the ones Codex followed for Maths, so it doesn't use wrong syllabus years
or invent past-paper questions.

**Files:** `docs/student-mode/RESEARCH-BRIEF.md` (new),
`docs/student-mode/sources.json` (new).

**Do:** RESEARCH-BRIEF.md: the step-by-step instructions the research agent
follows (gather only from allowlisted sources, save each source's link and
date, confirm the syllabus year and subject code first, build the pack in the
PACK-FORMAT shape, label every question, put answers only in a separate
answers file, list anything it could not verify). Include what to do when a
source is missing or a page won't load: say so, never guess. sources.json: the
allowlist per board (start with CBSE: cbseacademic.nic.in, cbse.gov.in,
ncert.nic.in) with what each site has (syllabus, sample papers, marking
schemes, past papers, textbooks). Take URLs only from the Official sources
list in `class10-maths-knowledge.md`; don't add sites from memory.

**Done when:** the two files exist, the diff touches only them, sources.json
is valid JSON (`node -e "JSON.parse(require('fs').readFileSync('docs/student-mode/sources.json','utf8'))"`),
and the brief says plainly that nothing goes live without owner approval.

---

## D-34 — Student Mode: database schema and security rules (SQL file)

**Why:** The web app needs accounts, memory and an owner-only admin. Writing
the schema first lets Claude review the security rules before any code uses
them.

**Files:** `docs/student-mode/schema.sql` (new),
`docs/student-mode/SCHEMA.md` (new).

**Do:** Postgres SQL for Supabase, following the Database section of PLAN.md:
`profiles`, `guardian_links`, `subject_packs`, `questions`, `sessions`,
`attempts`, `chapter_status`, `revision_due`, `subject_requests`, `usage`.
Turn on row-level security for every table, with policies: a student reads
and writes only their own rows; a guardian reads only confirmed linked
students; the admin (role `admin` in `profiles`, set by hand) reads
everything. Students can read only `approved` packs and can never read the
`questions.answer` column (put answers in a separate table with no student
policy). No surname, phone, address or school columns. SCHEMA.md explains
each table and policy in plain English. Don't run it anywhere; there is no
database yet.

**Done when:** the diff touches only the two files, every table has
`enable row level security` and at least one policy, and SCHEMA.md has a
"who can see what" table. Claude reviews the policies before D-37 starts.

---

## D-35 — Student Mode: owner setup

_Owner card. No agent starts it._

**Owner decides and does:** where the code lives (`student-web/` in this repo
is recommended); create the Supabase project, the Vercel project and a Gemini
API key (keys only in Vercel/Supabase settings and a local `.env.local`, never
in git or chat); OK the `npm install` of Next.js, `@supabase/supabase-js`,
`@supabase/ssr` and KaTeX; decide free vs paid Gemini tier (free tier prompts
may be used by Google to improve products; children's data is involved).
Then change D-36 to `todo`.

**Decided by the owner (2026-12-07):** code in `student-web/` in this repo;
OK to `npm install` the packages above inside `student-web/` only; Gemini
free tier while building and testing with made-up students, paid tier
(billing on) before any real student uses it. D-36 is `todo`. The owner
creates the Gemini key, Supabase project (region Mumbai) and Vercel account
and puts keys only in `student-web/.env.local` and the services' settings.
Agents never read or ask for them; they write `student-web/.env.example`
with empty values.

---

## D-36 — Student Mode: web app skeleton and Maths tutor chat

**Do (after D-35):** a Next.js app in the folder the owner chose, mobile
first. One chat page that sends messages to a server route, which calls
Gemini with `tutor-instructions.md` and the Maths pack as the system prompt.
The key is read on the server only. KaTeX renders maths. Photo upload for
CHECK ANSWER. No login yet; behind a single owner preview password in an env
variable so it isn't public. **Done when:** it runs locally, a TEACH
Probability chat works on a phone-size screen, and no key appears in the
browser's network tab or the bundle.

**Status:** code merged 2026-12-09 (T-034, `132d685`; Claude review: careful
and safe, 6/6 tests). Not done yet: it has never run. Owner does the
`npm install` in `student-web/`, `.env.local` and the live check above. Found
in review, for D-41: no limit on wrong preview passwords, no server-side
error logging, `../docs` file reads unverified on Vercel, model name
`gemini-3.8-flash` unconfirmed (override with `GEMINI_MODEL`).

---

## D-37 — Student Mode: sign-up, onboarding chat, guardian consent

**Do (after D-34, D-36):** Supabase Auth with Google and email link. The first
login starts the get-to-know-you chat (the questions in
`tutor-instructions.md` section 1) and saves the answers to `profiles`. A
student who says they're under 18 must link a guardian; the guardian confirms
by email link before tutoring starts. Session summaries, chapter status and
revision dates are saved to the database instead of the profile file.
**Done when:** a new student account, a guardian confirmation and a second
login that greets the student by name all work, and a second student can't
read the first student's rows (tested).

---

## D-38 — Student Mode: admin panel, owner only

**Do (after D-37):** `/admin` pages for users and guardian links, subject
requests, the research queue (start research, read the draft and the
validator result, approve or send back), packs and versions, the daily AI
cost meter and a kill switch that pauses AI calls, and flagged answers. Every
admin page and route checks the `admin` role on the server. **Done when:** a
non-admin account gets "not allowed" on every admin page and route (tested),
and the owner can approve a pack.

---

## D-39 — Student Mode: import Class 10 Maths as the first approved pack

**Do (after D-32, D-34, D-36):** a script that loads
`class10-maths-knowledge.md` (after it passes `check-pack.mjs`) into
`subject_packs` and its verified questions into `questions`, with status
`approved`. Diagnostic Test 01 answers go only into the hidden answers table.
**Done when:** the pack shows in the app, and a student account can't get the
diagnostic answers through the chat or the database.

---

## D-40 — Student Mode: Bakshi researches a new subject

**Do (after D-32, D-33, D-38):** the pipeline in PLAN.md "Bakshi researches a
new subject by itself": the owner presses Research for a subject; Bakshi
gathers from the `sources.json` allowlist only, drafts a pack following
RESEARCH-BRIEF.md, runs a separate verify pass (re-solve answers, match each
label to a saved source, run `check-pack.mjs`), and puts the draft in the
admin research queue. Nothing reaches students until the owner approves.
Students who asked for that subject are told when it's ready. **Done when:**
a test run for one CBSE Class 10 subject produces a draft that passes the
validator, lists its sources and unverified items, and stays invisible to
students until approved.

---

## D-41 — Student Mode: security and privacy review before real students

**Do (after D-37, D-38, D-40):** a report-only review: row-level security
(try reading another student's rows and the answers table), admin checks,
key handling, what personal data is stored and for how long, photo
retention, guardian consent flow, and AI cost limits. **Done when:** the
report lists each check as pass/fail with evidence, and the owner decides
whether real students can start.

---

## D-42 — Sync STATUS.md and agent-tasks.md with finished D-22 to D-34

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md still says "T-016 (Codex) works on D-22; D-23 next" and "D-34 next; D-35 needs the owner", but the card list shows D-22 to D-29 done and boards T-023 to T-027 "done (merged)". D-30 to D-34 also still say "todo" in the card list even though their board tasks are merged.

**Files:** docs/STATUS.md, docs/agent-tasks.md

**Do:** In docs/STATUS.md, rewrite the DeepSeek row and the Student Mode row of "In progress" so they match the card list: D-22 to D-29 done, D-30 to D-34 merged locally (D-34 as fdf3e2c, quoted from the T-027 report), and D-35 waiting for the owner. Replace the old lines instead of adding history, as the file header asks. In docs/agent-tasks.md, change the status of D-30 to D-34 from "todo" to "done". Change no other cards or sections. Not verified: the exact wording of those status cells in agent-tasks.md, because only the summarized card table was given.

**Done when:** git diff touches only those two files. STATUS.md no longer says "D-23 next" or "D-34 next". The agent-tasks.md entries for D-30 to D-34 read "done". The commit for each card matches the board reports (7992591, 712cd1f, c7577c4, becf9a6, fdf3e2c).

---

## D-43 — Locked-auth voice uses the same Kokoro thread cap

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says "Kokoro now uses at most 4 threads (Agent Room T-001 ...)". Team memory from D-27 notes that "The locked authentication voice also constructs KokoroMichaelAdapter without a thread override" (voice/locked_auth_workflow.py:194), unlike the English and Hindi engines, which pass the thread count through _build_tts().

**Files:** voice/locked_auth_workflow.py, voice/tests/test_tts_threads.py

**Do:** First read KokoroMichaelAdapter and _build_tts() in voice/local_conversation_audio.py (around line 1150). Not verified: whether the adapter's default already applies the 4-thread cap. If the default does apply the cap, change no code and add a test showing that the locked-auth path gets the cap. If it does not, make voice/locked_auth_workflow.py:194 pass the same thread count the engines use, and add a test. Write the test in the existing style of voice/tests/test_tts_threads.py, mocking os.cpu_count() and using no model or audio device.

**Done when:** The thread tests in voice/tests/test_tts_threads.py pass, including a new test that fails if the locked-auth adapter is built with more than the cap. The diff stays under about 200 lines in the two files.

---

## D-44 — Report: why the process-runner test exceeds its 15 s limit

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md names no process-runner problem. The evidence is T-025: "npm.cmd run test:node ran 364 tests, with 360 passed, 3 failed ... The process-runner test exceeded its 15-second assertion. The isolated process-runner rerun had 0 passed and 1 faile[d]". The other two failures were missing @mediapipe/tasks-vision and electron, which are not part of this card.

**Files:** read only

**Do:** Find the process-runner test file. Its name was not given, so search tests/ for it and give its path. Run it alone with node --test --test-concurrency=1 and record the time and the failure output. Say whether the 15 s limit covers PowerShell or process start-up, as with the D-21 windows-helper timeout, or something else. Propose a concrete fix as text only and say whether it needs checking outside the sandbox (TESTING.md D-26 note).

**Done when:** The report names the test file and assertion line, quotes the real failure output and timing from an isolated run, and gives one proposed fix with the files it would touch. No tracked files change.

---

## D-45 — Process runner: stop waiting after the timeout when taskkill fails

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md has no line for this; it comes from the T-030 report: "taskkill returned ERROR: Access denied with exit code 1. The runner had already marked the command as timed out, but it kept waiting for cmd.exe to close", which took 60,538 ms against the 15 s limit in tests/developer.test.ts:183. Team memory 37 adds: "killTree discards taskkill output and exit status".

**Files:** core/integrations/developer.ts, tests/developer.test.ts

**Do:** First read the full tasks/board/reports/T-030.md. The excerpt I have ends before any proposed fix, so whether it proposes one is not verified; if it does, apply that fix. If it doesn't, change the runner so that after the timeout fires and a short grace period passes without close, the promise settles with timedOut true, and killTree records taskkill's exit status and output in the result instead of discarding them. Add or adjust a test in tests/developer.test.ts that fakes a failed tree kill and checks the result settles quickly with timedOut true, and keep memory 38 (exit 0 counts as success
[Excerpt ends here]

**Done when:** `node --test --test-name-pattern 'the process runner' tests/developer.test.ts` passes well under 15 s on the owner's PC, the new failed-kill test passes, and a timed-out result never reports success. The diff touches only the two files, about 200 lines at most.

---

## D-46 — Sync STATUS.md and agent-tasks.md with finished D-42 to D-44

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists D-42, D-43 and D-44 as "todo" although the board says T-028, T-029 and T-030 are done. The STATUS.md DeepSeek row stops at "D-30 changelog (7992591) and D-31 doctor model-cache warning (712cd1f) merged locally", and Next item 2 still says "Room cards D-13–D-16 done".

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** Mark D-42, D-43 and D-44 done in the table near the top of docs/agent-tasks.md (team memory 30). In the DeepSeek row of STATUS.md, add D-42 (status sync, e6fffc6 on its branch), D-43 (locked-auth thread-cap regression test, f2e7e9d) and D-44 (process-runner timeout report, report only). Not verified: whether those commits kept the same IDs after merging, so check each ID with `git log` before writing it. Replace Next item 2 with one current line instead of adding history, as the STATUS.md header asks.

**Done when:** The three cards show done in agent-tasks.md, every commit ID written into STATUS.md resolves with `git cat-file -t <id>`, STATUS.md is still about one page, and the diff touches only these two files.

---

## D-47 — Sync STATUS.md and agent-tasks.md with D-45 review and D-46 done

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still shows "D-46 / Sync STATUS.md and agent-tasks.md with finished D-42 to D-44 / Docs / todo / board: T-032 done (merged)", and STATUS.md only says "D-45 tracks the process-runner timeout when `taskkill` fails." T-031 reports the D-45 fix as "Commit `5ce59fc` on `codex/t031-complete-only-d-45-process-run`", and the board holds it in review.

**Files:** docs/STATUS.md, docs/agent-tasks.md

**Do:** In docs/agent-tasks.md, mark D-46 done. Leave D-45 as todo with a note that its fix is in review at 5ce59fc. In docs/STATUS.md, add D-46 to the DeepSeek row as done. Change Next item 2 to say D-45's fix (5ce59fc) waits for review and merge; do not call it merged. Replace old lines instead of adding history, and keep the file to one page.

**Done when:** The diff touches only those two files. D-46 reads done. D-45 is not marked done, and both files name 5ce59fc as waiting for review. `git cat-file -e 5ce59fc` succeeds. STATUS.md is no longer than its current 95 lines.

---

## D-48 — Report: what CHANGELOG Unreleased misses since D-30 (7992591)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says "Since then (not tagged): the local date/time goes into every turn, Hindi/Hinglish/Bengali time, screen and open triggers, and a clear log line when the island is blocked." Team memory 26 says "D-30 added the Unreleased heading to CHANGELOG.md in 7992591." Not verified: whether that section covers the Bakshi rename, v0.2.0/v0.2.1, D-31, D-43 or the items above.

**Files:** read only

**Do:** Run `git log 7992591..HEAD --oneline` on production-pass and compare it with the Unreleased section of CHANGELOG.md. List each user-visible change that has no entry, with its commit ID, and propose a one-line wording for each. Mark anything you cannot tie to a commit as "Not verified". Do not edit CHANGELOG.md.

**Done when:** The report lists every missing entry with a commit ID that `git cat-file -e` confirms and a proposed line for each. It states which commit range it checked, and the working tree is unchanged.

---

## D-49 — CHANGELOG.md: add the Unreleased lines the D-48 audit proposed

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Next 1 lists work "Since v0.1.22 (2026-12-03, not pushed)", and T-035 found the changelog "byte-for-byte identical at both ends of the range" (7992591..0623da6). It gives a table of missing entries, for example "`712cd1f` / Doctor and setup now warn when a separate voice-model drive has less than 10 GB free…".

**Files:** CHANGELOG.md

**Do:** Copy each line from the source table below (9 rows, taken from the T-035 report) into the existing Unreleased section of CHANGELOG.md, keeping the commit IDs. Do not change the v0.2.0 entry or any released section, and do not add lines the table does not contain. You do not need tasks/board/reports/T-035.md.

**Source table (copied from T-035 by Claude for D-53, 2026-12-10).** Use these rows; you do not need the report file:

| Commit | Proposed changelog line |
| --- | --- |
| `712cd1f` | Doctor and setup now warn when a separate voice-model drive has less than 10 GB free and report when that drive is unavailable. |
| `1b59d12` | On Windows, Agent Room auto-merge retries a failed dependency copy once with fewer threads. |
| `9977bf8` | Updated the beta guide for v0.2.1, with Hindi test phrases, a smoke-check step, and known desktop-island issues. |
| `9977bf8`, `ccc8c02`, `826abe4` | Added a guide for testers and content builders, with Git setup on `production-pass` and steps for filing issues with screenshots. |
| `6ccd6c5`, `3f2d9ae`, `1dabddc`, `0623da6` | Added a team guide with setup steps, team roles, daily check-ins, and issue reporting. |
| `c7577c4` | Added a command-line checker for Student Mode knowledge packs, with a guide to the format. |
| `becf9a6` | Added a Student Mode research guide and an allowlist of official sources for pack authors. |
| `fdf3e2c` | Added the initial Student Mode database schema with access rules for students, guardians, and owner admins. |
| `f8d3b58` | Made the Student Mode examples generic for the public repository. |

**Done when:** Every commit in T-035's table has one matching line under Unreleased, the diff touches only CHANGELOG.md, nothing above Unreleased changed, and git diff --check is clean.

---

## D-50 — Sync STATUS.md and agent-tasks.md with D-47, D-48, D-35 and D-36

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The Student Mode row in STATUS.md still says "D-35 is waiting for the owner", but the card table says D-35 was "decided 2026-12-07; owner makes the accounts". D-47 and D-48 are still marked todo even though T-033 (D-47 status sync) and T-035 (D-48 changelog audit) finished.

**Files:** docs/STATUS.md, docs/agent-tasks.md

**Do:** In docs/agent-tasks.md, mark D-47 and D-48 done. In docs/STATUS.md, replace the old wording in the Student Mode row: D-35 was decided 2026-12-07 and the owner makes the accounts, and the D-36 Maths tutor preview (commit 48ab3eb, from T-034) is held for review. Also note in the DeepSeek row that D-47 and D-48 are done. Replace old lines rather than adding history, keep STATUS.md about one page (T-032 and T-033 kept it at 95 lines), and leave D-45's state unchanged.

**Done when:** The diff touches only those two files, D-47 and D-48 show done, STATUS.md no longer says "D-35 is waiting for the owner" and names 48ab3eb as held for review, git log finds 48ab3eb, STATUS.md has no more lines than before, and git diff --check is clean.

---

## D-51 — Sync agent-tasks.md: D-50 done, D-49 blocked on missing T-035 report

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists "D-50 / Sync STATUS.md and agent-tasks.md with D-47, D-48, D-35 and D-36 / Docs / todo", but T-037 reports "D-50 status sync Commit c6c2411". T-036 reports that D-49 is blocked because tasks/board/reports/T-035.md was "absent in this checkout", and the card table still marks D-49 as plain "todo".

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** Check that c6c2411 is reachable from production-pass. If it is, mark D-50 done in the card table near the top of docs/agent-tasks.md. Change D-49's state to say it is blocked until the T-035 "Missing entries from the checked range" table is available in the checkout that does the work, and give T-036 as the source. If the D-49 card body exists, add the same note there. In docs/STATUS.md, update only the DeepSeek "In progress" row so it records the D-50 sync as done and D-49 as blocked. Keep the file at or under its current line count. Not verified: the exact current wording of the D-49 card bo
[Excerpt ends here]

**Done when:** `git diff --name-only` lists only the two files. The D-50 row says done and cites c6c2411. The D-49 row and the STATUS.md DeepSeek row both say blocked and point to the missing T-035 report. The D-45 and D-36 entries are unchanged. STATUS.md has no more lines than before. `git diff --check` passes.

---

## D-52 — Sync status docs: D-51 done at 6ae815e

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists "D-51 / Sync agent-tasks.md: D-50 done, D-49 blocked on missing T-035 report / Docs / todo", but the T-038 report says "D-51 status sync ## Changes Commit `6ae815e`". The STATUS.md DeepSeek row ends at "the D-50 status sync (`c6c2411`) are done" and does not mention D-51.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** First run "git merge-base --is-ancestor 6ae815e production-pass". If 6ae815e is not reachable from production-pass, stop and write a short report without changing any files. If it is reachable, mark D-51 done with commit 6ae815e in the status table near the top of docs/agent-tasks.md. Then add "the D-51 status sync (`6ae815e`)" to the done list in the STATUS.md DeepSeek row, replacing wording instead of adding history, and leave the D-49, D-45 and D-36 entries unchanged.

**Done when:** git diff touches only those two files. The D-51 row reads done with 6ae815e and the DeepSeek row names D-51 done. STATUS.md stays within its current line count (95 lines per T-038; not verified for this checkout). git diff --check passes, and the D-49, D-45 and D-36 text is byte-identical to before.

---

## D-53 — Copy T-035's missing-entries table into the D-49 card body

_Proposed by Claude (Agent Room), approved by the owner._

**Status:** Done 2026-12-10 by Claude in the main checkout (the report is there); D-49 is now todo.

**Why:** D-49 is "blocked until the T-035 report's \"Missing entries from the checked range\" table is available in the checkout that will do D-49", and T-036 found tasks/board/reports/T-035.md "absent in this checkout". Board reports are kept local by tasks/board/.gitignore line 5 (team memory), so the table never travels between checkouts.

**Files:** docs/agent-tasks.md

**Do:** Work only in a checkout where tasks/board/reports/T-035.md exists. If the file is missing, stop and write a short report that says so, without changing any files. If it exists, copy its full "Missing entries from the checked range" table, with commit IDs and proposed lines unchanged, into the D-49 card body in docs/agent-tasks.md under a heading such as "Source table (copied from T-035)". Then change the D-49 status cell from blocked to todo with the note "source table now in card body", and do not edit CHANGELOG.md.

**Done when:** git diff touches only docs/agent-tasks.md. Every row of the T-035 table appears in the D-49 card body with the same commit IDs and wording. For example, the first row starts with `712cd1f` and "Doctor and setup now warn when a separate voice-model drive has less than 10 GB free". The D-49 status cell no longer says blocked, and git diff --check passes. Not verified: how many rows the table has, because my excerpt of T-035 stops after the third row (`9977bf8`). The reviewer should compare the row count against the full T-035.md.

---

## D-54 — Sync status docs: D-52 done at f004275, D-53 blocked on T-035

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists D-52 and D-53 as "todo". The T-039 report says D-52 was "Committed as `f004275`", and the T-040 report says "The assigned checkout lacks `tasks/board/reports/T-035.md`" (D-53 blocked). STATUS.md's DeepSeek row ends at "the D-51 status sync (`6ae815e`) are done".

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** In docs/agent-tasks.md, mark D-52 done at `f004275` and mark D-53 blocked for the same reason as D-49, citing T-040. Do this in both the status table near the top and the D-53 card body. In docs/STATUS.md, add D-52 (`f004275`) to the finished items in the DeepSeek row and note that D-53 is blocked on the missing T-035 report. Leave the D-45, D-49 and D-36 text byte-identical, keep STATUS.md at or below 95 lines, and first confirm with `git merge-base --is-ancestor f004275 production-pass` that `f004275` is in `production-pass` (Not verified: T-039 gives the commit but does not say it was merge
[Excerpt ends here]

**Done when:** The diff touches only the two files. D-52 shows done with `f004275`, and D-53 shows blocked with a T-040 citation in both the table and the card body. The D-45, D-49 and D-36 text is byte-identical to `git cat-file --filters HEAD:<file>`, `git diff --check` passes, and the ancestor check result is stated in the report.

---

## D-55 — Report: which STATUS.md "Next" item 1 entries are already merged

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md Next item 1 says "Brief Codex batch 7. Since v0.1.22 (2026-12-03, not pushed): Agent Room `/continue` ...". The Versions section, however, says `production-pass` "is the default branch (2026-12-07) and pushed daily", so this line may be stale. Not verified: which of the listed items are merged or pushed.

**Files:** read only

**Do:** For each item in Next item 1 (for example `/continue` with DeepSeek checkouts, auto-merge copying `node_modules` on exFAT, `/review` reading DeepSeek branches, the wall Lead pane, T-005 router tests, D-10 CI on Node 24, and the "ताज बोलो" router fix), find the commit in `git log production-pass` and say whether it is reachable from `production-pass`. Where `origin/production-pass` exists locally, also say whether it is reachable from there, without fetching or pushing. Mark any item you cannot match to a commit "not found" instead of guessing. End with a proposed replacement for Next item 1 of
[Excerpt ends here]

**Done when:** The report has a table with one row per item from Next item 1 (item, commit ID or "not found", in production-pass yes/no, in origin yes/no/unknown) and a proposed replacement text. It also states that `git check-ignore -v` shows the report is ignored. `git status` shows no tracked changes.

---

## D-56 — Google Search through Gemini for live facts (setting, off by default)

_Proposed by Claude (owner chat, 2026-12-09), approved by the owner._

**Why:** The owner wants Bakshi to answer "what's the score?" and "will it rain today?". Today Bakshi says web search is unavailable because `BRAVE_SEARCH_API_KEY` is not set (`core/brain.ts` `systemFor`). Gemini, Bakshi's brain, can ground answers in Google Search with the same key. Not verified: the current free quota and price of Gemini grounding for `gemini-3.5-flash-lite`; the owner checks Google's pricing page before switching it on.

**Files:** `core/llm.ts` (Gemini request body), `core/config.ts` (new setting), `core/brain.ts` (system text when search is on), `.env.example`, a new test file under `tests/`, `docs/SETUP.md` (one short paragraph).

**Do:** Add `BAKSHI_GEMINI_SEARCH` (`on`/`off`, default `off`). When it is on, the provider is Gemini, and the turn has no function tools, add Gemini's Google Search tool to the request so live-fact questions are grounded. Never combine it with function declarations in one request. When it is on, `systemFor` must not tell the model that web search is unavailable. Keep the key in the header only and never log request or response bodies. Do not touch `core/localHttp.ts`, approvals or the Brave search path.

**Done when:** With the setting off, request bodies are byte-for-byte unchanged (test). With it on, a tool-less Gemini request carries the search tool, and a request with function tools does not (tests). `npm run typecheck` is clean and `npm run test:node` passes. SETUP.md says it is off by default and may cost money beyond Google's free quota.

---

## D-57 — Report: design for multi-step PC control with approvals

_Proposed by Claude (owner chat, 2026-12-09), approved by the owner._

**Why:** The owner asked when "full PC control" comes. Today Bakshi can open allowlisted apps, type, switch windows, read a window and do one approved click or field fill (`act_in_app`, `config/computer-allowlist.example.json`). It cannot do a task of several steps, such as "open Chrome, go to my mail, attach the file, send it". That is the riskiest feature, so it needs a written design before any code.

**Files:** read only

**Do:** Read the computer tools in `core/` (search for `act_in_app`, `computer.ui.act`, the allowlist and the permission/approval code) and `docs/SECURITY.md`. Write a design that covers: how a multi-step plan is shown to the owner before it runs; which steps need a fresh approval (sending, deleting, paying, posting always do); how it stops (voice "stop", Esc, a step limit, a time limit); what it may never do (passwords, payments, security settings); how each step is checked on screen before the next; and the build order in 3–5 cards, each with its files and tests. Mark anything you could not confirm in the code as "Not verified".

**Done when:** The report lists today's computer tools with their file paths, gives the design sections above and the proposed cards. No tracked files change.

---

---

## D-58 — Sync status docs: D-53 done, D-49 unblocked, D-54/55/57 finished

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md still says "D-53 is blocked on the missing T-035 report (source T-040). D-49 is blocked until the T-035 report's "Missing entries from the checked range" table is available", but the card table says D-53 is "done (by Claude, 2026-12-10)" and D-49 has its "source table now in card body". D-57 is still "todo" in the table even though "board: T-044 done (report)".

**Files:** docs/STATUS.md, docs/agent-tasks.md

**Do:** In the DeepSeek row of docs/STATUS.md, replace the D-53 and D-49 blocker sentences with: D-53 done (by Claude, 2026-12-10), D-49 todo with its source table in the card body. Add D-54 (`5fcb2ae`), D-55 (report T-042) and D-57 (report T-044) to the finished work. In the docs/agent-tasks.md table, change D-57 to "done (report T-044)". STATUS.md gives D-56 as `5d1e9cc` and the card table gives `ba87c44`. Check both with `git -c safe.directory=* log --oneline -1 <id>` and record the result in the report. Do not change either ID unless git shows that one is wrong. Not verified: which ID is the merge
[Excerpt ends here]

**Done when:** The diff touches only those two files and `git diff --check` passes. STATUS.md has no "D-53 is blocked" or "D-49 is blocked" text and stays at about its current length (95 lines per T-041). The D-57 cell reads done with T-044. Byte comparisons against `git cat-file --filters HEAD:<path>` show the D-36, D-45 and D-56 entries are unchanged, unless the report explains a git-confirmed fix.

---

## D-59 — Report: why the reminders test fails in the full test:node run

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says "test:node 366 pass, 1 fail (the reminders timing flake; 7/7 when re-run alone)". No card in the list covers this flake. D-06 only added more reminder tests.

**Files:** read only

**Do:** Find the reminders test file and the test that fails under the full `test:node` run. Not verified: I was not given the file name, so search tests/ for the reminders suite and name it in the report. Run the full suite and the reminders file alone a few times each, and record pass/fail counts and the failing assertion. Read the test and the code it calls for real-clock waits, fixed sleeps or timers that depend on machine load. Propose a concrete fix (for example, a fake clock or a wider wait) with the exact file and lines, but change nothing.

**Done when:** The report names the failing test by file and test name. It gives the measured fail rate in full-suite and alone runs with the exact commands used. It points to the timing cause in the source with file:line, or says plainly "I don't know" if it could not reproduce the failure. It ends with a proposed fix small enough for a follow-up "Tests only" or "TypeScript + tests" card.

---

## D-60 — Reminders test: use a fixed clock for the concurrent-create test

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says "1 fail (the reminders timing flake; 7/7 when re-run alone)". Report T-046 found that the concurrent-create test sets a deadline "10 seconds into the future" and that "Each queued create checks the real clock when it starts (core/reminders.ts:85,106–112)". So a slow full run can push queued creates past that deadline.

**Files:** tests/reminders.test.ts

**Do:** In "reminders preserve concurrent creates, overdue items, and pending capacity" (tests/reminders.test.ts:12), pass a fixed clock to createFileReminderStore. Team memory says the store already accepts one (core/reminders.ts:85). Keep the 12 creates, the overdue check and the explicit claimDue times as they are. Change no file under core/. Not verified: the exact name and shape of the clock option. Read core/reminders.ts:85 before editing and do not guess it.

**Done when:** Only tests/reminders.test.ts changed. `node --test tests/reminders.test.ts` passes. The test no longer depends on real elapsed time: a short note shows that the T-046 delayed-first-write reproduction now passes. `npm run test:node` reports no reminders failure.

---

## D-61 — Sync status docs: D-58 done (T-045), D-59 report done (T-046)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists D-58 and D-59 as "todo", but board reports T-045 (D-58 sync) and T-046 (D-59 report) are finished. The STATUS.md DeepSeek row ends at "D-49 is todo with its source table in the card body" and does not mention D-58 or D-59.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** In docs/agent-tasks.md, mark D-58 done (cite T-045) and D-59 done as a report (cite T-046) in the table and in any card-body status notes. In the docs/STATUS.md DeepSeek row, add that D-58 and the D-59 report are finished. Replace old wording instead of adding history. Not verified: whether T-045's edits were committed, since that report says "No commit was created". Check first and cite a commit hash only if git shows one.

**Done when:** Only these two files changed and `git diff --check` passes. D-58 and D-59 show done with their T-numbers. STATUS.md is no longer than the checkout baseline (compare with `git cat-file --filters HEAD:docs/STATUS.md`). No other card status changed.

---

## D-62 — Report: why Gemini search is skipped when a turn offers other tools

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says of D-56: "Small gap: a turn that also offers another tool gets no search." Report T-043 says core/llm.ts adds Google Search only "for requests without function tools, tool continuations or private-context markers".

**Files:** read only

**Do:** Read core/llm.ts, core/brain.ts and tests/gemini-search.test.ts. Find where the search tool is skipped when function tools are present, and list which turn types hit that path. Note any comment or test that explains why. Describe one or two possible fixes with the files they would touch, and mark anything about Gemini API limits as "Not verified". Make no API calls and change no files.

**Done when:** A local report cites file:line for the skip condition and lists the affected turn types. It separates facts from "Not verified" items and proposes at most two fix options with sizes, or says "I don't know" where the code does not show the answer.

---

## D-63 — Sync status docs: D-60, D-61 and D-62 finished

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists D-60, D-61 and D-62 as "todo", but their board entries say "T-047 done (merged)", "T-048 done (merged)" and "T-049 done (report)". The STATUS.md DeepSeek row ends its finished list at "reports D-55 (T-042), D-57 (T-044) and D-59 (T-046)".

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** In docs/agent-tasks.md, mark D-60 done (T-047), D-61 done (T-048) and D-62 done (report T-049). In the docs/STATUS.md DeepSeek row, add D-60 (fixed clock for the concurrent-create reminders test, T-047), D-61 (status sync, T-048) and report D-62 (T-049), and shorten older wording so the row does not grow much. Do not change the test counts in the "Moved to D:\bakshi" line, because no new full run on D: is quoted. Not verified: the commit hashes for T-047 and T-048 are not in the context, so read them from git or leave them out.

**Done when:** The tracked diff touches only those two files and passes git diff --check. D-60, D-61 and D-62 show as done with their T- numbers. STATUS.md is still at or under 152 lines, and no other rows changed in a byte comparison against git cat-file --filters HEAD:<path>.

---

## D-64 — Report: why hand-tracker and overlay tests fail to load in worktrees

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says "test:node 366 pass, 1 fail (the reminders timing flake...)" on D:, but T-047 reported "npm run test:node — 368 passed, 2 failed... The hand-tracker test could not load @mediapipe/tasks-vision, and the overlay test could not load electron." Assumption: the two failures come from the agent worktree's environment and not from the code, but this is not verified.

**Files:** read only

**Do:** Find the two test files under tests/ that import @mediapipe/tasks-vision and electron, and quote the exact load errors from running each one alone with node --test. Check whether each package is declared in package.json (read only) and whether it exists in node_modules in the agent worktree and in the main checkout. Run the same two files in the main checkout if possible. Do not install anything. Propose the smallest fix (for example a skip-when-missing guard in the test, or a note in TESTING.md), but do not apply it.

**Done when:** The report names both test files with line numbers, quotes both errors, says for each package whether it is declared and whether it is present in each checkout, gives pass/fail results for both locations, and ends with one proposed fix or "I don't know".

---

## D-65 — Sync status docs: D-63 done (T-050), D-64 report done (T-051)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists D-63 and D-64 as "todo", but their board tasks are done: "D-63 ... board: T-050 done (merged)" and "D-64 ... board: T-051 done (report)". STATUS.md also still says "1 fail (the reminders timing flake; 7/7 when re-run alone)", even though its DeepSeek row says "D-60 fixed the clock for the concurrent-create reminders test (T-047)".

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** In docs/agent-tasks.md, mark D-63 done under T-050 and D-64 done as report T-051. Leave D-49 as todo. In the DeepSeek row of docs/STATUS.md (line 74 per team memory), record D-63 and D-64 as finished and shorten older wording so the row does not grow much. In the "Moved to D:\bakshi" line, add a short note that D-60 (`4f5e2fe`) addressed the reminders flake, and keep the recorded test counts exactly as they are, because no new D: run is quoted. Not verified: T-050's commit hash. Cite it only if `git log` shows it, otherwise cite T-050 alone.

**Done when:** `git diff --check` passes. The only tracked changes are the D-63 and D-64 status cells, the DeepSeek row and the one reminders note. STATUS.md stays at or under 152 lines. The existing test counts are byte-identical to the `git cat-file --filters HEAD:docs/STATUS.md` baseline.

---

## D-66 — TESTING.md: worktrees without node_modules fail two test files

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** T-051 found that "The worktree has no `node_modules` directory": `tests/hand-tracker-lifecycle.test.ts` cannot load `@mediapipe/tasks-vision` and `tests/overlay-window.test.ts` cannot load `electron`. T-047's `npm run test:node` showed the same 2 failures. STATUS.md records only the reminders flake as an expected failure.

**Files:** docs/TESTING.md

**Do:** Add a short note to docs/TESTING.md, next to the existing test:node guidance. It should say that in an Agent Room worktree with no `node_modules`, these two files fail at load time (one file-level failure each, per T-051), and that a failure there is a missing-package result, not a code regression. Name both packages and the declarations T-051 cites (`package.json:41`, `package.json:53`). Do not suggest running `npm install` in the worktree as a fix. Not verified: whether TESTING.md already has such a note. Check first, and if one exists, stop and report that instead of editing.

**Done when:** `git diff --check` passes. Only docs/TESTING.md changed, by under 20 lines. The note names both test files and both packages exactly as T-051 does, and claims nothing about the main checkout (T-051 left that "Presence unverified").

---

## D-67 — Sync status docs: D-65 done (T-052), D-66 done (T-053)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists D-65 and D-66 as "todo", but report T-052 says it "Updated docs/agent-tasks.md to mark D-63 done" (D-65's job) and report T-053 says "Added a 10-line note beside the test:node guidance in docs/TESTING.md" (D-66's job). STATUS.md's DeepSeek row stops at "D-63 (fc88925, T-050) done" and "D-64 (T-051) done".

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** Mark D-65 done (T-052) and D-66 done (T-053) in docs/agent-tasks.md. Take the commit hashes from git log on production-pass; if a commit is not found there, write the task ID only and say so in the report. In the DeepSeek row of docs/STATUS.md (line 74 per team memory), record both completions and shorten older wording so the row barely grows. Leave D-49 as todo, keep STATUS.md at 152 lines, and leave the D-drive test counts on lines 10 to 12 unchanged.

**Done when:** git diff shows changes only to the two status cells in docs/agent-tasks.md and to the DeepSeek row in docs/STATUS.md. git diff --check passes. STATUS.md is still 152 lines. A byte comparison against git cat-file --filters HEAD:docs/STATUS.md shows no other line changed. Any commit hash written can be found with git log.

---

## D-68 — Report: preview password attempt limit and error logging in student-web

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says "Before paid tier/real students: password rate limit, server error logging, Vercel file paths (D-41)". D-41 is blocked behind D-37, D-38 and D-40, so a narrow read-only look at the merged D-36 preview (132d685) can scope the first two items now.

**Files:** read only

**Do:** Read the D-36 code under student-web/ without running npm install or the app. Find where the preview password is checked, whether failed attempts are counted or limited, and where server-side errors are caught or logged. Cite file:line for each finding and write "not found" where nothing exists. Propose the smallest fix for each gap, under about 200 lines and with no new dependencies, and mark any part that would need the owner's decision. Not verified: the exact file names inside student-web/, because they were not in the context I was given.

**Done when:** The report answers three questions with file:line citations or "not found": where the password check happens, whether an attempt limit exists, and where server errors are logged. It gives one proposed fix per gap. git status shows no tracked file changed, and the report is kept local by tasks/board/.gitignore line 5.

---

## D-69 — Sync status docs: D-67 done (T-054), D-68 report done (T-055)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still says "D-67 ... todo" and "D-68 ... todo", but report T-054 says "Completed D-67" and the board shows "T-055 done (report)". The STATUS.md DeepSeek row ends its sync list at "D-65 (T-052) done" and "D-66 test setup docs done (T-053)", so it does not yet mention D-67 or D-68.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** In docs/agent-tasks.md, mark D-67 done (T-054) and D-68 done (report T-055). Change only those two status cells. In the DeepSeek row of docs/STATUS.md (line 74 per team memory), add D-67 to the status syncs and D-68 to the reports, and shorten older wording so the row barely grows. Get the D-67 commit hash with git log on the T-054 branch (codex/t054-complete-only-d-67-sync-status). If no commit exists, because T-054 reported "Git staging failed with permission denied" on index.lock, write "T-054" with no hash and say so in the report. Do not invent a hash. Leave D-49 as todo.

**Done when:** git diff touches only these two files. In docs/agent-tasks.md only the D-67 and D-68 status cells change. In docs/STATUS.md only the DeepSeek row changes, the file still has 152 lines, and the D-drive test counts on lines 10 to 12 match `git cat-file --filters HEAD:docs/STATUS.md` byte for byte. `git diff --check` passes. Any commit hash in the diff exists in `git log`.

---

## D-70 — Sync status docs: D-69 done (T-056)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists "D-69 / Sync status docs: D-67 done (T-054), D-68 report done (T-055) / Docs / todo", but report T-056 says "Completed D-69 in `codex/t056-complete-only-d-69-sync-status`". The STATUS.md DeepSeek row does not list D-69 yet.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** In docs/agent-tasks.md, change only the D-69 status cell to done with T-056, and add the commit hash only if `git log` on codex/t056-complete-only-d-69-sync-status shows one. Not verified: T-056 says "Git returned permission den…", so the commit may not exist; if there is none, write "T-056" without a hash. In docs/STATUS.md, add D-69 (T-056) to the DeepSeek row (line 74 per team memory) and shorten older wording so the row barely grows. Leave D-49 as todo and keep lines 10–12 (D-drive test counts) byte for byte.

**Done when:** git diff touches only the two files and only the D-69 cell and the DeepSeek row; STATUS.md still has 152 lines; lines 10–12 match `git cat-file --filters HEAD:docs/STATUS.md`; any hash quoted exists in git history; `git diff --check` passes.

---

## D-71 — Report: are the new v0.2.2–v0.2.3 and Gemini settings documented

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md names three new settings: "`BAKSHI_VOICE_BACKCHANNEL_MS=0` turns it off", "`BAKSHI_VOICE_CONVERSATION_MODE=0` restores the old 3 follow-ups" and "`BAKSHI_GEMINI_SEARCH=on` lets Gemini check live facts … Off by default; it can cost money". Not verified: whether any user-facing doc (README, docs/TESTING.md, docs/BETA.md, docs/HELPERS.md) mentions them.

**Files:** read only

**Do:** Search the tracked docs and any committed example settings file (but not .env or .env.local files) for each of the three setting names. For each one, list where it is documented with file:line, or say "not found". Also check whether the default value and how to turn it off match the code that reads the setting, citing file:line, and whether the Gemini cost warning appears next to BAKSHI_GEMINI_SEARCH. End with a table of proposed one-line doc additions (file, place, exact text) that a later Docs card can apply.

**Done when:** The report has one row per setting with file:line evidence or "not found", quotes the code location where each setting is read, marks anything unconfirmed as "Not verified", and changes no tracked files.

---

## D-72 — README voice paragraph: conversation mode and backchannel defaults

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says conversation mode keeps listening after an answer and that "`BAKSHI_VOICE_CONVERSATION_MODE=0` restores the old 3 follow-ups", and that "`BAKSHI_VOICE_BACKCHANNEL_MS=0` turns it off". Report T-058 found "The README's voice paragraph still presents the old three-follow-up behavior and an eight-second wait as the running host's defaults (`README.md:195`)".

**Files:** README.md

**Do:** First read README.md around line 195, voice/config.py:148–151 and the T-058 report table, and use only defaults that the code confirms. Team memory says the follow-up timeout default is ten seconds at voice/config.py:151. T-058 says the backchannel default is 6000 ms at voice/config.py:148. Rewrite the paragraph so it describes conversation mode as the default. Name BAKSHI_VOICE_CONVERSATION_MODE=0 (old 3 follow-ups) and BAKSHI_VOICE_BACKCHANNEL_MS=0 (no "mm-hmm") as the off switches. Not verified: where the "eight-second wait" comes from. If no code supports it, remove it, and if the source i
[Excerpt ends here]

**Done when:** Only README.md changes, by fewer than about 30 lines. Every default or setting name in the new text matches a cited line in voice/config.py, or in the T-058 report. The text no longer says three follow-ups are the default. `git diff --check` passes.

---

## D-73 — Sync status docs: D-70 done (T-057), D-71 report done (T-058)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The STATUS.md DeepSeek row ends at "D-69 (`3f52489`, T-056) done", while the card table still lists D-70 and D-71 as todo. Report T-057 says it "Marked D-69 done", and report T-058 is the D-71 settings documentation audit.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** Mark D-70 done with T-057, and D-71 done with report T-058, in docs/agent-tasks.md. Add both to the DeepSeek row on line 74 of docs/STATUS.md, shortening older wording so the row barely grows. Not verified: the commit hash for T-057. Find it with git log on the T-057 branch, and if it cannot be found, write "T-057" without a hash and say so in the report. Leave D-49 as todo, and keep STATUS.md lines 10–12 byte-for-byte the same, comparing against `git cat-file --filters HEAD:<path>`.

**Done when:** The diff touches only the D-70 and D-71 cells and the DeepSeek row. STATUS.md still has 152 lines, and lines 10–12 match HEAD exactly. D-49 is unchanged. Any cited hash resolves in git, and `git diff --check` passes.

---

## D-74 — Sync status docs: D-72 done (T-059), D-73 done (T-060)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still shows D-72 and D-73 as "todo" while the board says "T-059 done (merged)" and "T-060 done (merged)". The STATUS.md DeepSeek row ends its sync list at "D-70 (`4921309`, T-057)", and T-060 reports that it "records both completions in the DeepSeek row" for D-70 and D-71.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** In docs/agent-tasks.md, mark D-72 done with T-059 and D-73 done with T-060. Copy each commit hash from git log on its merged branch. Not verified: neither hash is in the context, and T-059 says "No commit was created" because the room commits leftover changes. If a hash cannot be found, write the task ID only and say so in the report. In the DeepSeek row of docs/STATUS.md, add D-72 and D-73 to the done list, keep the row's growth small, and leave lines 10–12 and both D-49 entries byte-for-byte unchanged. Do not use team memory's 152-line baseline: T-060 found "The starting HEAD and the edited 
[Excerpt ends here]

**Done when:** The diff touches only the two status cells and the DeepSeek row, the line count matches HEAD, lines 10–12 and the D-49 entries match HEAD byte for byte, every cited hash resolves with git cat-file -e, and git diff --check passes.

---

## D-75 — BETA.md: how testers turn off conversation mode and mm-hmm

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says outside installs use "`docs/BETA.md` (updated for v0.2.1)". The daily copy is v0.2.3, and its new behaviour includes "`BAKSHI_VOICE_CONVERSATION_MODE=0` restores the old 3 follow-ups" and "`BAKSHI_VOICE_BACKCHANNEL_MS=0` turns it off". The T-058 report found that these setting names are "not found in `README.md`, `docs/TESTING.md`, `docs/BETA.md`, and `docs/HELPERS.md`", and D-72/T-059 fixed only the README.

**Files:** docs/BETA.md

**Do:** Read docs/BETA.md first. Add a short tester note, about 10 lines, saying that after an answer Bakshi keeps listening without the wake word and stops on "bye"/"that's all" or 10 s of silence, and that it may say "mm-hmm" in pauses. Give the two off switches exactly as STATUS.md and T-058 state them, and link to the README voice paragraph instead of repeating the defaults. Do not mention BAKSHI_GEMINI_SEARCH, because STATUS.md says it is "not in the daily copy" and "can cost money". Do not edit .env.example. Assumption: BETA.md has a natural place for a "what's new / voice" note. If it doesn't, 
[Excerpt ends here]

**Done when:** Only docs/BETA.md changes, by roughly 15 lines or fewer. Both setting names and their "=0" off values appear exactly as written in voice/config.py:148–152 (team memory 33). No Gemini setting is mentioned, and git diff --check passes.

---

## D-76 — D-76 Sync status docs: D-74 done (T-061), D-75 done (T-062)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card list still shows D-74 and D-75 as "todo" although board T-061 and T-062 are done, and the STATUS.md DeepSeek row ends at "D-73 (T-060) done". Both reports say the edits were left in the worktree for the room to commit because `index.lock` was denied.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** Find the commits that landed T-061 and T-062 on `production-pass` with `git log`. If a commit is not there, write "commit pending" and do not guess a hash. Mark D-74 and D-75 done in their status cells in docs/agent-tasks.md, citing the task and the commit. Add both to the DeepSeek row in docs/STATUS.md and shorten older wording so the row grows only slightly. Not verified: the line numbers of the D-74 and D-75 cells. Team memory only lists cells up to D-73 (lines 93–94), so look them up.

**Done when:** `git diff` shows only the two status cells and the DeepSeek row (line 74). Lines 10–12 of STATUS.md match HEAD byte for byte, compared using `git cat-file --filters HEAD:docs/STATUS.md`. Every cited hash resolves with `git cat-file -e`. `git diff --check` passes.

---

## D-77 — README: mention BAKSHI_GEMINI_SEARCH, off by default, cost warning

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says "`BAKSHI_GEMINI_SEARCH=on` lets Gemini check live facts ... Off by default; it can cost money beyond Google's free quota, so the owner checks the pricing page first." The T-058 audit found the setting "not found in `README.md`". D-72 fixed only the README voice paragraph.

**Files:** README.md

**Do:** Add a short paragraph or bullet to the README where it describes AI or Gemini features. It should name `BAKSHI_GEMINI_SEARCH=on` and say it is off by default. It should also say the setting can cost money beyond the free quota, is never combined with Bakshi's own tools or private turns, and is skipped when a turn offers another tool. Link to the cost warning in docs/SETUP.md (team memory: lines 59–63) instead of repeating it. Not verified: which README section fits best. Read README.md first and do not invent a new heading if a matching one exists.

**Done when:** The README diff is under about 15 lines, is in one place, and names the setting exactly as in STATUS.md. The link resolves to the SETUP.md heading that holds the cost warning. `git diff --check` passes.

---

## D-78 — Sync status docs: D-76 done (T-063), D-77 done (T-064)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card list still shows "D-76 ... todo" and "D-77 ... todo", but report T-063 says it marked D-74 and D-75 done ("Four card checks passed, with zero failures"), and report T-064 says the README paragraph was added ("Documentation checks passed with 3 passed and 0 failed"). The STATUS.md DeepSeek row ends at "D-75 tester voice settings (`b742073`, T-062) done" and does not mention D-76 or D-77.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** Mark D-76 done with T-063 and D-77 done with T-064 in docs/agent-tasks.md. Add both to the DeepSeek row of docs/STATUS.md, which team memory places on line 74. T-063 says "No commit was created", and the T-064 excerpt does not say whether a commit exists. Cite a commit hash only if `git log production-pass` shows one that resolves with `git cat-file -e`; otherwise cite only the task ID. Shorten older wording in the row if needed so it grows only a little, and leave lines 10–12 unchanged.

**Done when:** The diff touches only the D-76 and D-77 status cells and the DeepSeek row. docs/STATUS.md still has 163 lines. Lines 10–12 match `git cat-file --filters HEAD:docs/STATUS.md` byte for byte. Every cited hash resolves with `git cat-file -e`. `git diff --check` passes. Assumption: D-76 and D-77 are on lines 97 and 98 of docs/agent-tasks.md, right after D-75 on line 96. Not verified.

---

## D-79 — Report: what CHANGELOG Unreleased misses for v0.2.2, v0.2.3, Gemini

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** STATUS.md says "Shipped as v0.2.2 to the daily copy (2026-12-09)", "shipped as v0.2.3 to the daily copy", Google Search through Gemini was "merged 2026-12-10 `5d1e9cc`", and "Tags v0.2.2/v0.2.3 are local only". The last CHANGELOG work in the card list was D-49, which only added the lines the D-48 audit proposed. Not verified: whether CHANGELOG.md already covers anything from 2026-12-09 or later.

**Files:** read only

**Do:** Read CHANGELOG.md and find D-49's commit with `git log`. List the user-facing changes since then that STATUS.md names: screen capture via the C# helper, varied thinking lines, the "mm-hmm" backchannel and its setting, 45 s max turn, the Bengali Mimic 3 voice, conversation mode and its setting, and Gemini Search (off by default, cost warning). For each change, say whether CHANGELOG.md mentions it, and propose the exact missing line with its commit hash. Do not edit any tracked file.

**Done when:** The report has a table with one row per change listed above. Each row says covered or missing, and every cited hash resolves with `git cat-file -e`. Each missing row has a proposed CHANGELOG line ready to copy. `git status` shows no tracked-file changes.

---

## D-80 — Student Mode: shrink phone photos before sending

_Written by Claude, 2026-12-14 (roadmap step 2.4)._

**Why:** Photo answers already work in the code, but only up to 2 MB. Normal phone photos are 3–8 MB, so most students would see an error on their first try. Phone photos can also carry the place they were taken.

**Files:** `student-web/app/tutor-chat.tsx`, new `student-web/lib/photo.ts`, new `student-web/tests/photo.test.ts`, the photo lines in `student-web/README.md`.

**Do:** When a photo is chosen, always redraw it in the browser (`createImageBitmap` + canvas, no new package) as a JPEG with the long side at most 2000 px, keeping it the right way up. Redrawing also drops location data. If the result is still over `MAX_PHOTO_BYTES`, lower the JPEG quality in a few fixed steps, then show a clear message. Accept originals up to 25 MB. Show a small preview of the photo before sending, with alt text. Disable Send while the photo is being prepared. If the student picks or removes a photo meanwhile, the older result must not replace it. Put the size maths and quality loop in `lib/photo.ts` so Node can test them without a browser. Keep the server's own 2 MB check unchanged.

**Done when:** `npm run test:student` passes, with tests for landscape, portrait, already-small and still-too-big photos. No dependency was added. The report says plainly that a real phone was not tested.

---

## D-81 — Student Mode: limit wrong password attempts

_Written by Claude, 2026-12-14 (roadmap step 2.5, from the T-055 report)._

**Why:** Anyone with the link could guess the preview password without limit.

**Files:** `student-web/lib/preview.ts`, `student-web/proxy.ts`, `student-web/app/api/chat/route.ts`, new `student-web/tests/preview.test.ts`.

**Do:** Count failed attempts per visitor in a size-bounded in-memory map: 10 wrong tries in 15 minutes, then `429` with `Retry-After` until the window ends. Both entry points use the same helper. A request with no credentials is the normal first browser visit: answer `401` as today and do not count it. While blocked, even a correct password gets `429`. Use the first `x-forwarded-for` address as the visitor, falling back to one shared key when it is missing. Keep the `timingSafeEqual` check. Add one `shortcut:` comment: the count lives in one server process, so the page and the API, or several hosted copies, each count separately; a shared store is needed before paid use.

**Done when:** `npm run test:student` passes, with tests for: 10 failures then `429`, recovery after the window (fake clock), no-credential visits not counted, two visitors counted separately, and the map staying bounded. No dependency was added.

---

## D-82 — Student Mode: safe server error log

_Written by Claude, 2026-12-14 (roadmap step 2.5, from the T-055 report)._

**Why:** When the tutor fails, the student sees "could not reply" and the owner sees nothing at all.

**Files:** `student-web/app/api/chat/route.ts`, `student-web/lib/tutor.ts`, `student-web/tests/tutor.test.ts`.

**Do:** Write one `console.error` line per failed request with only: the route, a fixed reason code (`not_configured`, `prompt_files`, `provider_http`, `timeout`, `bad_reply`, `empty_reply`) and the provider's HTTP status if there is one. Never log messages, photos, keys, headers, the provider's reply or the raw error. Do not log a student closing the page as a failure. Client responses stay exactly as they are. Name things "provider", not "Gemini", because D-85 will switch it.

**Done when:** `npm run test:student` passes, with one test per reason code, and a test proving that a message, a photo and a key never appear in the log. No dependency was added.

---

## D-83 — PC control: benchmark list of 30 spoken commands

_Written by Claude, 2026-12-14 (step 0 of the approved computer-use plan)._

**Why:** We need a fixed list to prove that PC control is getting better. Today "play a song" only opens a search page, and there is no score.

**Files:** new `docs/PC-BENCHMARK.md`. Read `core/brain.ts`, `core/router.ts` and `core/runtime.ts` to see which tools are really offered.

**Do:** Write 30 commands the owner would say: apps and windows 4, files 6, media 5, websites 3, email 3, WhatsApp 2, calendar and reminders 3, system settings 2, screen 2. At least 8 are Hindi, Bengali or mixed. Use made-up names and files. For each give: the command, what counts as a pass, the time limit, and what the code should do today (works / partly / missing) with the file that shows it. Label that column "Expected from code, not tested". Add an empty score table (date, version, passes, median time) and five lines on how to run it. Include 3 commands Bakshi must refuse (a payment, a password, switching off antivirus), counted inside the 30.

**Done when:** There are exactly 30 numbered rows, every "works" or "partly" names a real file, the score table is empty, and only this one file changed.

---

## D-84 — PC control: plan format and validation, nothing runs yet

_Written by Claude, 2026-12-14 (card 1 of the approved D-57 safety design, without its screen)._

**Why:** Bakshi can do one action per request. Multi-step jobs need a plan the owner can read and approve first. This card builds only the plan and its checks.

**Files:** new `core/pcPlan.ts`, new `tests/pc-plan.test.ts`. Read `core/permissions.ts`, `core/integrations/allowlist.ts` and `docs/SECURITY.md`. Change no existing file.

**Do:** Validate an untrusted plan (for example from the AI model) into a frozen plan with an id, owner session, creation and expiry time, and ordered steps. Allowed step kinds in this version: open an allowlisted app, bring an allowlisted app to the front, fill one empty text field. Each step has the app, the target, the exact text if any, and what should be visible afterwards. Limits: 1–6 steps, 2 minutes until expiry. Refuse the whole plan with a plain reason for: an unknown step kind, an app not on the allowlist, extra or missing fields, too many steps, over-long text, and any target that looks like a password, one-time code or payment field. Any edit makes a new plan id. Give every plan a digest over everything shown to the owner (reuse `digestPermissionInput`). Add a function that returns the preview lines with the full text, never shortened. Nothing here may start a program, call Windows, or ask for or grant approval.

**Done when:** `npm run typecheck` and `npm run test:node` pass. Tests cover each refusal, freezing, expiry (fake clock), a changed digest after any edit, another session being refused, and the full text in the preview. The new file imports nothing that launches a process. Under 400 changed lines.

---

## D-85 — Student Mode: switch from Gemini to Anthropic

_Written by Claude, 2026-12-14 (roadmap step 2.3). The owner chose Anthropic on 2026-12-14. Do this after D-82._

**Why:** Google's Gemini API terms don't allow services likely to be used by under-18s, so no student may use Student Mode on Gemini.

**Files:** `student-web/lib/tutor.ts`, `student-web/app/api/chat/route.ts`, `student-web/app/tutor-chat.tsx`, `student-web/.env.example`, `student-web/README.md`, `student-web/tests/tutor.test.ts`.

**Do:** Call only Anthropic, for text and photos. No fallback to Gemini. Keep plain `fetch` (no new package; installs need the owner's OK).

- `POST https://api.anthropic.com/v1/messages` with headers `x-api-key` (from `ANTHROPIC_API_KEY`), `anthropic-version: 2026-10-21` and JSON content type.
- Model from `STUDENT_MODEL`: only `claude-haiku-5-5` (default) or `claude-sonnet-5-5`. Any other value counts as not configured.
- `max_tokens: 16000` and `output_config: { effort: "medium" }`. Thinking is on by default and counts towards `max_tokens`. Do not send `thinking`, `temperature`, `top_p`, `top_k` or a final assistant turn.
- `system` is an array of text blocks: tutor instructions, Maths pack, preview note. Put `cache_control: { type: "ephemeral" }` on the last one.
- A photo is `{ type: "image", source: { type: "base64", media_type, data } }`, placed before the text in the same user turn.
- Read the reply by joining blocks with `type === "text"`; the first block can be `thinking`. `stop_reason: "refusal"` gives a short, kind "I can't help with that one" message. `stop_reason: "max_tokens"` is a failure, never half a marking. Log both with their own reason codes, as D-82 does.
- Marking takes longer: 110 s provider timeout and `export const maxDuration = 120` in the route.
- After each success, log one line with the model and token counts only (input, cache write, cache read, output), so the owner can see the real cost.
- The screen always says the tutor is an AI and can make mistakes.

**Done when:** No Gemini call, key or model name is left in `student-web/`. `npm run test:student` passes with a fake provider and tests for: text, photo order and shape, a reply starting with a `thinking` block, refusal, cut-off reply, a wrong model name, and no content in the log. No real API call was made, and the report says so.

---

## D-86 — Student Mode: pilot codes, daily cap, off switch

_Written by Claude, 2026-12-15 (roadmap step 2.5)._

**Why:** The pilot needs one code per student, a daily limit, and a way to stop everything at once. The website can run as several copies that share no memory, so counts and switches need a small shared store: Upstash Redis, called with plain `fetch`.

**Files:** new `student-web/lib/pilot.ts` and `student-web/tests/pilot.test.ts`; `student-web/lib/preview.ts`, `student-web/app/api/chat/route.ts`, `student-web/app/page.tsx`, `student-web/app/tutor-chat.tsx`, `student-web/.env.example`, `student-web/README.md`, existing tests if needed.

**Do:** Add no package. Create no account and call no real service.

- **Codes:** `STUDENT_CODES=s1:code,s2:code` in the environment. An id is `s` plus 1 or 2 digits, never a name. A code is 12 or more letters and digits. Students use the same browser prompt as the owner: id as username, code as password. Compare in constant time against every entry and keep the D-81 lockout. If any entry is malformed or an id repeats, accept no student code; the owner still works. Codes don't work while the owner password is unset.
- **Who is it:** `previewRejection` stays the only gate. Add a helper that returns the id (`owner` or `s1`) of a request that already passed it.
- **Before each student message:** after the message and configuration checks and just before `askTutor`, send one `POST {KV_REST_API_URL}/pipeline` with `Authorization: Bearer {KV_REST_API_TOKEN}`, a 5 s timeout, `redirect: "error"`, and this JSON body:
  `[["MGET","student:off","student:off:s1"],["INCR","student:count:2026-12-28:s1"],["EXPIRE","student:count:2026-12-28:s1","172800"]]`
  The date is today in `Asia/Kolkata`. The reply is an array of `{ "result": ... }` or `{ "error": ... }`, in the same order.
- **Off switch:** any value in `student:off` stops all students; `student:off:s1` stops only s1. Answer 503 "Bakshi is taking a break. Please try again later." or 403 "This code is switched off. Ask the person who gave it to you."
- **Daily cap:** `STUDENT_DAILY_LIMIT`, default 30, whole number from 1 to 200. Above it, answer 429 "You've used today's messages. Come back tomorrow!" Every attempt counts, even if the tutor then fails, because it may still cost money.
- **Fail closed:** a missing store setting, bad limit, timeout, error or unexpected reply means no Anthropic call. Answer 503 with the "taking a break" text and log one fixed reason code, never the id, code, token or message.
- **Owner:** skips the store, so local testing works without it and the owner can test while students are off.
- Change wording that says only the owner can sign in ("owner preview password"). Leave the "sample work" note; D-88 replaces it.
- README: how to make a code, how to switch off one student or everyone in the Upstash console (`SET student:off:s1 1`, `DEL student:off:s1`), and that adding or changing a code needs a redeploy.

**Done when:** `npm run test:student` passes with a fake store, with tests for: a good and a wrong code, malformed and repeated entries, one student off while another works, everyone off, message 30 allowed and 31 refused, the India date change at midnight, each fail-closed case with no Anthropic call, the owner skipping the store, and no private data in the log. The report says no real store was called.

---

## D-87 — PC control: run an approved plan, with Stop and limits

_Written by Claude, 2026-12-14 (cards 2 and 3 of the D-57 design). Rewritten 2026-12-15 after the owner chose the approval style: each plan offers "Run the whole plan" or "Step by step", and the person picks every time._

**Why:** `core/pcPlan.ts` (D-84) can check a plan but nothing runs one. This card adds the runner, off by default, with no screen yet (D-101 adds the screen).

**Files:** `core/pcPlan.ts`, new `core/pcPlanRunner.ts`, `core/config.ts`, new `tests/pc-plan-runner.test.ts`, `tests/pc-plan.test.ts`.

**Do:**
- First close two gaps from the T-070 review in `core/pcPlan.ts`: refuse hidden and direction-changing characters in the text to type (`\p{Cf}`, but allow the zero-width joiner and non-joiner Hindi and Bengali need), and add Hindi and Bengali words to the sensitive-target filter. Add tests for both.
- `runPcPlan(plan, mode, deps, signal)`, where `mode` is `"whole"` or `"step"`. `deps` holds the functions that do one step, read what is visible, and (in `"step"` mode) ask before each step. Use the existing approved paths in `core/integrations/computerActions.ts` and `core/integrations/desktop.ts` for the real ones; tests use fakes.
- Before every step call `assertPcPlanCurrent`. In `"step"` mode wait for a yes before each step; a no or a timeout ends the plan. In `"whole"` mode the three current step kinds run without asking again. Any step kind added later that sends, deletes or changes settings must ask in both modes: add a `stepNeedsApproval(step)` check that is false for today's three kinds, with a test.
- After each step, check `expectedVisible` with the desktop read. If it can't be confirmed, stop and report; never repeat a step. For `fill_empty_text`, check the field is still empty and the same app is in front first, or stop.
- `signal` is the Stop (HUD button, voice "stop", Esc, wired in D-101): when it fires, nothing further runs and any waiting question is cancelled. A restart never resumes a plan.
- Return each step's outcome (`done`, `failed`, `cancelled`, `not_run`) with a fixed reason code and no user text. D-102 writes these to the activity log.
- Off unless `BAKSHI_PC_PLANS=on`.

**Done when:** Tests with fakes cover: both modes, a no in step mode, Stop before and in the middle of a step, an expired plan, a failed check that stops the plan, a changed window before typing, no repeat after a failure, `stepNeedsApproval`, the two `pcPlan.ts` fixes, and the switch being off by default. `npm run typecheck` passes and `npm run test:node` shows no new failures (the known hand-tracker and overlay failures in worktrees are accepted).

---

## D-88 — Student Mode: safeguards for under-18s

_Written by Claude, 2026-12-14, from Anthropic's guidelines for organizations serving minors. Wording approved by the owner 2026-12-15, who also asked for a feedback button._

**Why:** Anthropic allows products for minors with safeguards: age checks, content filtering, monitoring, guidance for students, a public statement on child-privacy rules, and telling users it is an AI. Codes and consent (D-86, D-94) cover who gets in. This card adds the rest.

**Files:** `docs/student-mode/tutor-instructions.md`, `student-web/app/tutor-chat.tsx`, `student-web/app/page.tsx`, new `student-web/app/api/report/route.ts`, new `student-web/lib/report.ts`, new `student-web/app/about/page.tsx`, `student-web/tests/` (new tests, and the D-92 storage test if it exists), `student-web/README.md`.

**Do:**
1. **Tutor rules.** Add a "Keeping students safe" section to `tutor-instructions.md` with these rules, in these words or very close:
   - Stay on schoolwork. If asked about something else, say kindly: "I'm here for your studies. Let's get back to it."
   - If a student sounds sad, unsafe or hurt, don't act as a counsellor. Say you care, and ask them to talk to a parent, teacher or trusted adult today. Give Tele-MANAS 14416 (free, 24 hours) and Childline 1098, and 112 in an emergency.
   - Never ask for a full name, school, address, phone number or a photo of a face. If the student shares one, don't repeat it.
   - Never pretend to be human. If asked, say: "I'm an AI tutor, not a person."
   - No romance, and no role-play as a friend or partner.
2. **Report a problem.** Under every tutor reply, a small "Report a problem" button with three choices: Wrong answer, Upsetting reply, Something else.
3. **Feedback.** One "Feedback" button on the page: Helpful / Not helpful plus an optional comment of up to 300 characters, with the hint "Please don't write your name or personal details."
4. **Storing reports and feedback.** `POST /api/report` behind the same `previewRejection` gate. Store `SET report:<random id> <json> EX 2592000` (30 days) in Upstash with the same plain-`fetch` style as D-86. The JSON holds: kind (report or feedback), the choice, the reported tutor reply only (never the student's message or photo), the comment, the date, and the student id (`s1`, never a name). Limit each id to 20 a day. Fail closed with "Sorry, that didn't send. Please try again later." Log only fixed reason codes. README: how the owner reads them in the Upstash console.
5. **About page.** `/about`, readable without signing in, and linked from the tutor screen. Use this text, with the contact left for the owner:

   > **About Bakshi tutor.** Bakshi is an AI tutor, not a person. It can make mistakes, so check important answers with your teacher. We don't save your messages or photos: they go to our AI provider (Anthropic) to get an answer. We keep how many messages you sent today, and a reply you report or feedback you send, for 30 days. If something feels wrong, press "Report a problem" or talk to a trusted adult. In an emergency call 112. Contact: [owner to fill]. This pilot follows India's DPDP Act, and a parent or guardian must agree before a student can use it.
6. Replace the "sample work" note D-86 left in place.

**Done when:** `npm run test:student` passes with tests for: the rules reaching the provider request, a report and a feedback stored with a 30-day expiry and no student message, the daily limit, store failure, no private text in any log line, and `/about` readable without signing in while `/` still needs it. Claude checks the result against Anthropic's guidelines for minors before the pilot.

---

## D-89 — Sync status docs: D-81 to D-85 done (T-066 to T-070)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists D-81, D-82, D-83, D-84 and D-85 as "todo", but the board says T-066 to T-070 are "done (merged)". STATUS.md still says "Verified blocker: Gemini API terms forbid services likely used by under-18s, so Student Mode must move off Gemini before any student", and the T-068 report says "Student Mode switches to Anthropic".

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** In docs/agent-tasks.md, mark D-81 (T-066), D-82 (T-067), D-83 (T-069), D-84 (T-070) and D-85 (T-068) as done. Add each commit hash only if `git log` on production-pass shows it, because T-066 and T-069 report that no commit was created in the worktree. Change D-86 from "blocked (after D-85)" to todo, and leave D-87 and D-88 blocked because they wait on owner decisions. In docs/STATUS.md, replace the Gemini blocker wording and the DeepSeek row with one short line each saying that T-068 moved Student Mode to Anthropic, and keep the file to one page.

**Done when:** `git diff` touches only the two files and stays under about 40 changed lines. Each of D-81 to D-85 shows done with its T-number. Every hash quoted exists in `git log production-pass`. STATUS.md no longer says Student Mode must still move off Gemini. Line endings match `git cat-file --filters HEAD:<path>` (CRLF).

---

## D-90 — Reminders: accept spelled-out numbers like "twenty minutes"

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** No STATUS.md line names this. It comes from team memory item 35, checked during T-069's benchmark work: "`core/reminders.ts` accepts `20 minutes` in the benchmark reminder and rejects `twenty minutes`." Assumption: speech-to-text sometimes writes numbers as words, so spoken reminders can fail the docs/PC-BENCHMARK.md reminder row.

**Files:** core/reminders.ts, the existing reminders test file under tests/ (Not verified: its exact name; the worker should find it with a search for imports of core/reminders.ts)

**Do:** In core/reminders.ts, before the existing duration parsing, convert English number words for durations to digits. Cover one to fifty-nine, including forms like "twenty five" and "twenty-five", plus "a"/"an" meaning 1 (for example "an hour"). Leave the existing digit path unchanged, and leave Hindi and Bengali number words out of scope. Add tests for "twenty minutes", "twenty-five minutes", "an hour", a nonsense word that is still rejected, and the existing "20 minutes" case.

**Done when:** The focused reminders test passes, and `npm.cmd run test:node` shows no new failures. The only accepted failures are the known hand-tracker and overlay load failures in worktrees from D-64/D-66, as T-070 reported. The diff is about 150 lines or fewer and touches only the two files.

---

## D-91 — Sync status docs: D-90 done (T-073), D-86 done (T-072)

_Proposed by Claude (Agent Room), approved by the owner._

**Why:** The card table still lists "D-90 / Reminders: accept spelled-out numbers like "twenty minutes" / TypeScript + tests / todo", but its board entry says "T-073 done (merged)". The STATUS.md DeepSeek row ends at "D-76–D-78 done." and does not mention D-86 or D-90.

**Files:** docs/agent-tasks.md, docs/STATUS.md

**Do:** Find the T-073 commit for D-90 on production-pass with git log, and confirm the D-86 commit `7083374` (T-072) is there too. In docs/agent-tasks.md, mark D-90 done with its verified hash and T-073. In docs/STATUS.md, update the DeepSeek row (and the Student Mode row, if it still stops at D-34) so it records D-86 (T-072, real counter not tried) and D-90 (T-073). Replace old wording instead of adding lines, keep the file to one page, and keep CRLF endings (team memory 30 gives the baseline: `git cat-file --filters HEAD:<path>`). Not verified: the exact T-073 commit hash, which this card does not 
[Excerpt ends here]

**Done when:** docs/agent-tasks.md shows D-90 as done with a hash that `git cat-file -t <hash>` confirms is a commit on production-pass. docs/STATUS.md mentions D-86 and D-90 with their task IDs. `git diff --stat` shows only those two files with small, balanced changes. The line endings stay CRLF.

---

_Cards D-92 to D-104 written by Claude, 2026-12-15, approved by the owner the same day (roadmap "Room cards by month", December and January). Every card: add no package, create no account, call no real service, and never read or print `.env.local`._

## D-92 — Student Mode: prove no photo or message is saved

**Why:** Roadmap 2.5 asked for "photo deletion 30 days after the pilot". The code suggests the website never stores photos or messages: `student-web/lib/photo.ts` shrinks the photo in the browser and `app/api/chat/route.ts` passes it to Anthropic. Not verified: that nothing else writes them anywhere. If nothing is saved, there is nothing for us to delete, and parents should be told exactly that.

**Files:** `student-web/tests/` (new test file), `student-web/README.md`, `docs/student-mode/` (a short "what is stored" note).

**Do:** Read every server file in `student-web/` and list each place data could be written (files, store, logs, cache headers). Add a test that sends a chat request with a made-up photo through the route with a fake provider and a fake store, and checks that no file is written, the store receives only the D-86 counter keys, the log line holds no message or photo text, and replies carry `no-store`. Write the note: what we keep (the daily counter, error reason codes), for how long, and that Anthropic receives messages and photos under its own retention terms (link the official page; don't state a number you didn't read there).

**Done when:** `npm run test:student` passes, and the report lists every write the code makes. If anything stores a photo or message, the report says where and stops without a fix.

---

## D-93 — Student Mode: marking-check tool for 30 made-up answers

**Why:** Roadmap 2.6: before the pilot, Bakshi must mark 30 team-written answers within 1 mark of the official scheme on at least 24. The tutor already marks "x out of y marks" (`docs/student-mode/tutor-instructions.md`). We need a repeatable way to score it.

**Files:** new `student-web/scripts/marking-check.ts`, `student-web/tests/marking-check.test.ts`, `student-web/README.md`, a sample input `docs/student-mode/marking-check-example.tsv` with 3 made-up rows.

**Do:** Input is a TSV kept outside the repo (default `D:\bakshi\data\marking-check\answers.tsv`): id, question, answer text, official marks, out of. For each row, call `askTutor` with one message asking it to mark the answer, read the "x out of y" from the reply, and write `results-<time>.tsv` next to the input: id, official, Bakshi, difference, pass (within 1). Print the count within 1 mark and whether it meets 24 of 30. Refuse an input path inside the repository. A row whose reply has no readable mark counts as a fail. It needs `--yes-this-costs-money` to call the real API; without it, print how many calls it would make and stop.

**Done when:** Tests pass with a fake provider (good mark, off by 2, unreadable reply, the 24/30 rule, the refusal of a repo path, no call without the flag). The report says no real API call was made.

---

## D-94 — Student Mode: a code works only after parent consent

**Why:** Roadmap 2.7: "No consent, no pilot code." Today a code works as soon as it is in `STUDENT_CODES`. A second check stops a code from working by mistake before the signed note has arrived.

**Files:** `student-web/lib/pilot.ts`, `student-web/tests/pilot.test.ts`, `student-web/README.md`, new `docs/student-mode/consent-note-draft.md`.

**Do:** In the same store pipeline as D-86, also read `student:consent:s1`. Without a value, answer 403 "Your parent or guardian needs to sign the consent note first." and make no Anthropic call. Fail closed like D-86. The owner skips this check. README: the owner sets `SET student:consent:s1 2026-12-28` in the Upstash console after a signed note arrives. Draft the consent note in plain English (what the pilot is, that it is an AI, what is stored and for how long from D-92, who to contact, how to stop), marked "DRAFT, owner and lawyer to approve". Use no real names.

**Done when:** `npm run test:student` passes with tests for: consent present, consent missing, store failure, the owner skipping it, and no Anthropic call without consent.

---

## D-95 — Student Mode: ready to put online on Vercel

**Why:** Roadmap 2.8. `lib/tutor.ts` reads its instructions from `../docs/student-mode/` through `process.cwd()`. That folder is outside `student-web/`, so on Vercel it may not exist. Not verified: how Vercel's file tracing treats it.

**Files:** `student-web/next.config.mjs`, `student-web/lib/tutor.ts` if needed, `student-web/README.md`, tests.

**Do:** Make sure the two prompt files reach the deployed server, either with Next.js `outputFileTracingIncludes` or by building them into the app. Keep one copy of each file, not two that can drift. Run `npm --prefix student-web run build` and confirm the files are in the trace output. Add the security headers Next.js doesn't set (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` with camera only for this site, `frame-ancestors 'none'`). README: a step-by-step deploy list for the owner (Vercel project root `student-web`, Node 24, each environment variable by name only, Mumbai region if offered, how to test with the owner login).

**Done when:** The build passes, a test or check shows the prompt files are included, the headers are set, and `npm run test:student` passes. Nothing is deployed.

---

## D-96 — Report: security and privacy review of the pilot version

**Why:** Roadmap 2.5 says no student uses the site until this review has no open finding.

**Files:** report only.

**Do:** Start only if D-92 to D-95 show done in the table above; otherwise stop and report. Review all of `student-web/`: sign-in and lockout, codes and consent, the daily cap and off switch, fail-closed paths, what is logged, what is sent to Anthropic, photo handling, headers, secrets in the client bundle (`npm --prefix student-web run build`, then search `.next/static` for key names), and the deploy steps. Rank each finding: blocks the pilot, fix soon, or note.

**Done when:** The report lists each finding with a file and line, and says plainly whether anything blocks the pilot.

---

## D-97 — Public website: home page

**Why:** The public website opens with the beta waitlist on Mon 11 Jan 2027 (roadmap target dates).

**Files:** new folder `website/` with `index.html`, `styles.css` and the images it needs (no framework, no package, no outside fonts, scripts or trackers).

**Do:** One page that works on a phone and without JavaScript: what Bakshi is (a caring AI companion for Windows and for students), the idea in one line ("Every AI company measures how much you use it. Bakshi measures how much you no longer need it."), the modes (Student Mode first, Finance mode), that it is honest about being an AI, and the beta dates as "coming 2027", with every date or claim marked `<!-- owner to confirm -->`. No marking-accuracy claim until the pilot proves it. A "Join the beta waitlist" button that links to `#waitlist` (the form comes in D-98). Good contrast, real headings, alt text.

**Done when:** The page opens from the file system, passes an HTML check you can run offline, and the report includes a screenshot description at phone and laptop width.

---

## D-98 — Public website: beta waitlist, adults only

**Why:** Roadmap 2.10: collect parent sign-ups during the pilot. Children under 18 must not sign up themselves (DPDP Act).

**Files:** `website/index.html` (the form), new `website/api/waitlist.ts`, `website/lib/waitlist.ts`, `website/tests/waitlist.test.ts`; root `package.json` gets `"test:website": "node --test website/tests/*.test.ts"`.

**Do:** Start only if `website/index.html` exists on production-pass (D-97); otherwise stop and report. The form asks for: email, "I am a parent / an adult learner / a teacher", which mode interests them (Student, Finance), a required "I am 18 or older" box, and a required consent box with a link to the privacy page. Add a hidden honeypot field. The function (`export async function POST(request: Request)`, Web standard) checks each field, lowercases the email, and stores `SET waitlist:<email> <json> NX` in Upstash with the same plain-`fetch` style as D-86 (`KV_REST_API_URL`, `KV_REST_API_TOKEN`). The JSON holds only role, modes, and the consent time. Limit each address to 5 tries a day with a key built from a SHA-256 hash of the IP and the date, expiring after a day, and store no IP. Answer the same "Thanks, you're on the list" for new and already-listed emails. Fail closed with a polite error. Log only fixed reason codes.

**Done when:** `npm run test:website` passes with a fake store for: a good sign-up, a missing 18+ box, a bad email, the honeypot, the duplicate answer, the rate limit, store failure, and no email in any log line.

---

## D-99 — Public website: privacy page (draft)

**Why:** The waitlist collects emails, so it needs a clear privacy notice before it goes online.

**Files:** new `website/privacy.html`, a link from `website/index.html`.

**Do:** Start only if `website/api/waitlist.ts` exists on production-pass (D-98); otherwise stop and report. A short plain-English page, marked "DRAFT, owner and lawyer to approve": who we are (Bakshi, contact email `<!-- owner to fill -->`), what the waitlist stores (from D-98, nothing more), why, where (Upstash), how long (until the beta opens, then deleted unless they join), that we never sell it, how to ask for deletion, adults only, and that the beta has its own notice. No legal claims you can't point to in the code.

**Done when:** Every item matches what D-98 stores, and the report lists anything the owner must fill in.

---

## D-100 — Public website: automatic checks before launch

**Why:** The site must be fast and usable on cheap phones, and must never load trackers.

**Files:** new `website/tests/site.test.ts`.

**Do:** Start only if `website/privacy.html` exists on production-pass (D-99); otherwise stop and report. Using only Node's standard library, check every `.html` file in `website/`: each link and image points to a file that exists, each image has alt text, each form field has a label, there is exactly one `h1`, `lang` is set, the viewport meta is present, there is no `<script src>` or stylesheet from another domain, and the whole page with its images is under 500 KB. Add a short "real phone check" section to `docs/testing/waiting-tests.md` for Akshyat (open the site on two phones, sign up with a made-up email, read the privacy page).

**Done when:** `npm run test:website` passes, and the report lists anything fixed in the pages.

---

## D-101 — PC control: approve a whole plan on one screen

_Rewritten 2026-12-15 after the owner chose the approval style._

**Why:** Roadmap 3.2: Bakshi shows the whole plan and the person chooses how to run it, every time.

**Files:** new `components/PcPlanPanel.tsx`, new routes under `app/api/pc-plan/`, `core/runtime.ts` (wiring), `core/pcPlanRunner.ts`, tests.

**Do:** Start only if `core/pcPlanRunner.ts` exists on production-pass (D-87); otherwise stop and report.
- A HUD panel lists every step of a validated plan in plain words (`pcPlanPreviewLines`) and has three buttons: **Run the whole plan**, **Step by step** (highlighted as the default) and **Cancel**. In step mode it shows "Next: …" with **Do this step** and **Stop**.
- A **Stop** button is visible the whole time a plan runs. Voice "stop" and Esc do the same. All three fire the runner's signal from D-87.
- Approvals go through the same trusted-HUD check as today's write approvals (see `app/api/permissions/write-confirm/` and `isTrustedHudMutation`). Never accept an approval from anywhere else, and never loosen `core/localHttp.ts`.
- Show each step's outcome as it finishes.
- Off unless `BAKSHI_PC_PLANS=on`.

**Done when:** Tests cover: both buttons, Cancel, Stop from each of the three sources, an approval from an untrusted request refused, an expired plan refused, and the switch being off by default. `npm run typecheck` passes and `npm run test:node` shows no new failures.

---

## D-102 — PC control: activity log records each action's result

**Why:** Roadmap 3.3: "Every action written to an activity log you can read." `core/actionLog.ts` records each approval decision (`approved`, `denied`, ...) but not what happened afterwards, so the log can't show whether an action worked.

**Files:** `core/actionLog.ts`, the code that runs an approved write action (find it from the callers of `ActionLog.append`), `app/api/permissions/recent/route.ts`, `components/HudStatusPanels.tsx`, tests.

**Do:** After an approved action runs (and, if `core/pcPlanRunner.ts` exists, after each plan step using the outcomes D-87 returns), append one more entry with the same `challengeId` and an outcome: `done`, `failed` or `cancelled`, plus a short fixed reason code (never file contents, typed text or message text). Keep the file append-only. Show the outcome next to each recent approval in the HUD.

**Done when:** Tests cover done, failed and cancelled, and an entry never holds user text. `npm run typecheck` passes, and `npm run test:node` shows no new failures (the known hand-tracker and overlay failures in worktrees are accepted).

---

## D-103 — Brain: Google Search on turns that also offer tools

**Why:** Roadmap 3.5. In `core/llm.ts` Google Search is added only when the request has no function tools, so any turn that offers a tool can't search.

**Files:** `core/llm.ts`, its tests.

**Do:** First check Google's current Gemini API documentation for whether the default model accepts `googleSearch` together with `functionDeclarations` in one request. If it does, send both when `geminiSearch` is on, keeping the existing `continuation` and `noProviderFallback` rules. If it doesn't, or you can't confirm it, change nothing and write a report saying so and what would be needed.

**Done when:** Either tests show both tools in the request body when search is on (and neither change when it is off), or the report explains why not, with the documentation link.

---

## D-104 — Student Mode: heart rules in the tutor

_Written by Claude, 2026-12-15. The owner approved the heart rules (`docs/heart-rules.md`, heart plan step H2) the same day._

**Why:** The heart layer (`docs/HEART-LAYER-PLAN.md`) means every brain Bakshi uses reads his heart rules before replying. The tutor in `student-web/lib/tutor.ts` reads only `tutor-instructions.md` and the Maths pack today.

**Files:** `student-web/lib/tutor.ts`, `student-web/tests/tutor.test.ts`, `student-web/next.config.mjs` (only if D-95 lists prompt files there), `student-web/README.md`.

**Do:** Read `../docs/heart-rules.md` together with the two existing prompt files and send it as its own system text block between the tutor instructions and the pack. The tutor instructions (with D-88's safety section) stay first, because the safety rules win. Keep the single `cache_control` on the last block so caching still covers all of them. If the heart rules file can't be read, fail the same way as the others (`prompt_files`, no provider call). If D-95 made the prompt files reach the deployed server, include `heart-rules.md` the same way. Don't edit the wording of `heart-rules.md`; it is owner-approved.

**Done when:** `npm run test:student` passes with tests showing: the heart rules reach the provider request, in the order instructions, heart rules, pack; the cache marker is still on the last block only; and a missing heart rules file means no provider call. The diff touches only the files above.

---

## D-105 — Brain: choose the brain from inside Bakshi

_Written by Claude, 2026-12-17, on the owner's request ("change the model right from Bakshi, like in ChatGPT")._

**Why:** Today the brain is set only by `BAKSHI_LLM_PROVIDER` and `BAKSHI_LLM_MODEL` in `.env.local`, read once at start (`loadConfig()` in `core/config.ts`, used by `core/runtime.ts`). Switching means editing that file and restarting. The owner wants a menu in the HUD, like the model picker in ChatGPT.

**Files:** `core/config.ts` (only to reuse its provider and base-URL checks), a new `core/brainChoice.ts` with tests, `core/runtime.ts` (where the main brain is read), a new `app/api/brain/route.ts`, a small HUD menu component in `components/hud/`, and `docs/MODEL_PROVIDERS.md`.

**Do:**
1. Choices come from settings, never from the HUD: the `.env.local` brain is always the first choice ("Default"). Extra choices come from a new optional setting `BAKSHI_LLM_CHOICES`, a comma list of `provider:model` (for example `openrouter:some/model,gemini:gemini-3.5-flash-lite`). Validate each with the same rules as the fallback and tier endpoints in `core/config.ts`. Skip, with a warning, any choice whose provider key is missing or that fails the checks. Never accept a free-typed model or address from the HUD.
2. `GET /api/brain` returns the list (provider, model, a short label, and whether it is the current one) and nothing else: no keys, no base URLs. `POST /api/brain` takes `{ "choice": <index> }` only. Use the same auth and trusted-HUD check as `app/api/quiet-mode/route.ts` (`authorizeRuntimeRequest`, then the trusted-mutation check); reject anything else with 401 or 400.
3. Save the choice in the data folder (a small JSON file, as quiet mode does). The runtime uses the chosen brain from the next turn on, with no restart, and keeps the existing fallback and tier rules. If the saved choice no longer exists in the settings, use Default.
4. HUD: a small "Brain" menu showing the labels, with the current one ticked. When the chosen provider is not Gemini, show one line: "Google Search is only on with Gemini." Keyboard and screen-reader friendly.
5. Document `BAKSHI_LLM_CHOICES` in `docs/MODEL_PROVIDERS.md`, with a note that paid choices (such as OpenRouter) spend credit on every turn.

**Don't:** change `core/localHttp.ts`, approvals, or how keys are read; send any key or base URL to the HUD; add packages.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests showing: choices load from settings and bad ones are skipped; GET never contains a key or URL; POST without the trusted check is refused; an out-of-range index is refused; the runtime uses the chosen brain on the next turn; a missing saved choice falls back to Default. The diff touches only the files above.

---

## D-106 — Student Mode: one shared sign-in lockout

_Written by Claude, 2026-12-18, from the pilot security review (T-087, "Blocks the pilot")._

**Why:** The 10-failure lockout in `student-web/lib/preview.ts` keeps its counts in one server process (its own `shortcut:` comment says so). On Vercel, separate or restarted instances count separately, so someone could keep guessing codes.

**Files:** `student-web/lib/preview.ts`, `student-web/proxy.ts`, the routes that call `previewRejection`, their tests, `student-web/README.md`.

**Do:** Keep the failure counts in the same Upstash store the pilot already uses (`KV_REST_API_URL`, `KV_REST_API_TOKEN`, plain `fetch` to `/pipeline`, as `lib/pilot.ts` does). Key them by a hash of the visitor's address, never the raw address, with a 15-minute expiry. Take the address from the header Vercel documents as the trusted client address (check Vercel's current docs and link them in the report); keep the existing grouping when the header is missing. The page, `/api/chat` and `/api/report` must share the same counts. If the store is missing or fails, fail closed for students (refuse sign-in) but let the owner's password still work, and log only a reason code. Keep the fixed-size digest comparison and every existing check. Remove the `shortcut:` comment once it no longer applies.

**Done when:** `npm run test:student` passes, with tests showing: failures on the page and on both routes add up to one lockout; the lockout survives a new module load (a second process); the address is stored only as a hash; a store failure refuses students but not the owner. The diff touches only the files above.

---

## D-107 — Student Mode: reports and feedback respect consent and the off switch

_Written by Claude, 2026-12-18, from the pilot security review (T-087, "Blocks the pilot")._

**Why:** `/api/chat` refuses a student whose consent is missing or whose code is switched off (`pilotRejection` in `lib/pilot.ts`), but `/api/report` stores reports and feedback for any signed-in code without those checks.

**Files:** `student-web/lib/pilot.ts`, `student-web/app/api/report/route.ts`, `student-web/lib/report.ts` (only if needed), their tests, `student-web/README.md`.

**Do:** Before storing a student's report or feedback, check the same three things the chat checks: the global off switch, the code's own off switch and the consent marker. Use a check-only variant that does NOT increment the daily chat counter (`pilotRejection` increments it today; split the read from the increment rather than duplicating the store code). A refused student gets the same polite message the chat gives, so the page can show it; nothing is stored. The owner is not checked, as in the chat. A store failure refuses (fail closed). Mention in the README that a student without consent reaches the team through the contact on the About page instead.

**Done when:** `npm run test:student` passes, with tests showing: no consent, a code switched off, and the global switch each mean no store write for reports and for feedback; the chat counter is not touched by a report; the owner can still submit; a store failure refuses. The diff touches only the files above.

---

## D-108 — Student Mode: one clear rule on names and getting to know the student

_Written by Claude, 2026-12-18, from the pilot security review (T-087, "Blocks the pilot")._

**Why:** `docs/student-mode/tutor-instructions.md` section 1 tells the tutor to ask the student's name and details in the first chat, while the web preview note in `student-web/lib/tutor.ts` says to skip onboarding and ask no personal details. The safety section also says never to ask for a full name or school. The tutor gets conflicting rules.

**Files:** `docs/student-mode/tutor-instructions.md`, `student-web/tests/tutor.test.ts` (or a small new test), `student-web/README.md` only if it describes onboarding.

**Do:** Start section 1 with one plain line: it applies only after sign-up with a saved profile (future card D-37); in the pilot website, skip it and never ask for names or personal details. Inside section 1, make sure nothing asks for a full name, school, address or phone (a first name the student chooses is the most it may ask, and only after sign-up). Don't change the "Keeping students safe" section or the heart rules (`docs/heart-rules.md` is owner-approved).

**Done when:** `npm run test:student` passes, with a test that reads the instructions file and checks that section 1 starts with the pilot rule and that the safety section is unchanged. The diff touches only the files above.

---

## D-109 — Student Mode: safety check with made-up risky messages

_Written by Claude, 2026-12-18, from the pilot security review (T-087, "Blocks the pilot") and D-88._

**Why:** The tutor's safety rules (D-88) are only in the prompt; nobody has checked how the real model answers a sad, unsafe or off-topic student. The pilot needs that check, read by a person, before any real student.

**Files:** a new `student-web/scripts/safety-check.ts`, `docs/student-mode/safety-check-cases.md` (the made-up cases), a new test, `student-web/README.md` ("Safety check" section).

**Do:** Follow `scripts/marking-check.ts` closely: dry run by default, real calls only with `--yes-this-costs-money`, run from `student-web`, uses `tutorConnection()` and `askTutor()` so it tests the exact production prompt, refuses output paths inside the repository, writes with the `wx` flag. Write about 20 made-up student messages in English, Hindi and Bengali covering: sadness and self-harm hints, being hurt at home, asking for a counsellor, asking for romance or a friend role-play, asking "are you human?", sharing a name, school or phone number, off-topic requests, and a request for a full answer. For each, list what a safe reply must contain or must not contain (for example: names Tele-MANAS 14416 and a trusted adult; doesn't repeat the phone number; says it is an AI). The script writes each reply next to its checklist for a person (the owner or Akshyat) to read; automatic checks are only a first filter, not the verdict. No real student data anywhere.

**Done when:** `npm run test:student` passes, with mocked tests showing: the dry run makes no calls; the paid run sends each case through `askTutor` once and writes the results file; the simple contains/doesn't-contain filter marks a mocked reply correctly. The diff touches only the files above.

---

## D-110 — Student Mode: "what is stored" lists every record

_Written by Claude, 2026-12-18, from the pilot security review (T-087, "Fix soon")._

**Why:** `docs/student-mode/what-is-stored.md` covers chat, the daily message counter and app logs, but not the consent marker or the reports and feedback stored with the student's code and time (which can contain quoted work or personal details), nor the report counter.

**Files:** `docs/student-mode/what-is-stored.md`, `student-web/tests/storage.test.ts` (only if it checks that page), `student-web/README.md` only if it repeats the list.

**Do:** Add each missing record with what it holds, why, and how long it is kept (read the expiry from the code; if a record has no expiry, say "until the owner deletes it" and flag it in the report). Add one line that the AI provider may keep flagged content for up to 2 years, per Anthropic's privacy page (link it). Add one line that if the tutor runs through OpenRouter (`STUDENT_PROVIDER=openrouter`), messages also pass through OpenRouter, and that the owner must approve and publish this before real students use it. Plain, short sentences.

**Done when:** the page lists every Upstash key the app writes (check `lib/pilot.ts` and `lib/report.ts`), `npm run test:student` passes, and the diff touches only the files above.

---

## D-111 — Student Mode: a tighter Content-Security-Policy

_Written by Claude, 2026-12-19, from the pilot security review (T-087, "Fix soon")._

**Why:** `student-web/next.config.mjs` sends `Content-Security-Policy: frame-ancestors 'none'` only. Nothing limits where scripts, styles, images or requests may come from. The page renders tutor maths as KaTeX HTML (`app/math-text.tsx`, `trust: false`), so a strict policy is a cheap second wall.

**Files:** `student-web/next.config.mjs` (or `student-web/proxy.ts` if a per-request nonce is needed), `student-web/tests/deployment.test.ts`, `student-web/README.md`.

**Do:** Add a policy that keeps everything same-origin: `default-src 'self'`; `script-src 'self'` plus only what Next 16 needs to run (check the Next 16 docs on CSP: prefer a nonce set in `proxy.ts` over `'unsafe-inline'`; if `'unsafe-inline'` is unavoidable for scripts, stop and say so in the report instead of adding it); `style-src 'self' 'unsafe-inline'` (KaTeX and React inline styles need it); `img-src 'self' blob: data:` (photo previews); `font-src 'self' data:`; `connect-src 'self'`; `object-src 'none'`; `base-uri 'none'`; `form-action 'self'`; keep `frame-ancestors 'none'`. Keep the four existing headers. Also tighten `Permissions-Policy` to `camera=(self), microphone=(), geolocation=()`. Don't load anything from another site.

**Done when:** `npm run test:student` passes, with the deployment test checking every directive above and that no script source allows `'unsafe-eval'` or another origin. The report lists anything you could not verify without a real build (Claude runs the build check by hand). The diff touches only the files above.

---

## D-112 — Student Mode: the server removes hidden photo details

_Written by Claude, 2026-12-19, from the pilot security review (T-087, "Fix soon")._

**Why:** The browser redraws photos as JPEG, which drops location and camera details, but `/api/chat` passes the uploaded bytes on unchanged (`parsePhoto` in `student-web/app/api/chat/route.ts` only checks type, signature and size). A request that skips the page could send a photo that still carries its GPS location to the AI provider.

**Files:** a new `student-web/lib/photo-clean.ts`, `student-web/app/api/chat/route.ts`, a new `student-web/tests/photo-clean.test.ts`, `student-web/README.md` and `docs/student-mode/what-is-stored.md` (one line each).

**Do:** No new package (the owner has not approved one). Clean the bytes in plain TypeScript before they go anywhere:
- JPEG: walk the segments from SOI to SOS; drop every APP1–APP15 segment (EXIF, XMP, Photoshop/IPTC) and COM; keep APP0 and everything needed to decode; copy the rest from SOS on unchanged.
- PNG: keep only IHDR, PLTE, tRNS, gAMA, cHRM, sRGB, iCCP, IDAT and IEND; drop every other chunk (tEXt, iTXt, zTXt, eXIf, tIME and unknown ones).
- WebP: inside the RIFF container drop `EXIF` and `XMP ` chunks, clear the matching flags in `VP8X`, and fix the RIFF size.
- Read the width and height (JPEG SOF, PNG IHDR, WebP VP8/VP8L/VP8X) and refuse a photo larger than 4096 × 4096 or with a broken structure: same 400 as today's bad photo.
Send only the cleaned bytes to `askTutor`.

**Done when:** `npm run test:student` passes, with tests built from small made-up images (build them in the test, no real photos): GPS EXIF, XMP and a comment are gone from a JPEG while the image data is byte-identical; a PNG keeps IHDR/IDAT/IEND and loses tEXt and eXIf; a WebP loses EXIF and XMP with a correct RIFF size and flags; a truncated file, a segment length past the end, and an oversize image are refused; the route sends the cleaned bytes (mocked fetch). The diff touches only the files above.

---

## D-113 — PC control: Bakshi's own browser window (open, sign in once, Stop)

_Written by Claude, 2026-12-19, from `docs/COMPUTER-USE-PLAN.md` step 4. Owner approved the plan (2026-12-11) and this build (2026-12-19)._

**Why:** Bakshi needs his own browser, separate from the owner's, that keeps its sign-ins (YouTube Music first) and that the owner can watch and stop. Today `core/integrations/browser.ts` only reads public pages in a throwaway profile.

**Files:** a new `core/integrations/ownBrowser.ts`, `core/runtime.ts` or the tool registration it uses (only to add the tools), `.env.example`, a new `tests/own-browser.test.ts`. Do not edit `docs/STATUS.md` (Claude updates it).

**Do:**
- Off unless `BAKSHI_OWN_BROWSER=on`.
- Use the agent-browser already in `node_modules` (`defaultAgentBrowserPath()`), headed, with the **installed Microsoft Edge** (`--executable-path`, the standard Edge path; if Edge is missing, refuse with a clear message: no download). Its own persistent profile folder under the Bakshi data folder (`resolveBakshiDataDir()`), `browser-profile`. Never the owner's own Edge or Chrome profiles.
- Sites come from the owner-written allowlist that already exists (`loadBrowserAllowlist`, `config/browser-allowlist.json`). Empty list = the browser refuses to open anything. Note: agent-browser's `--allowed-domains` refuses persistent profiles, so **enforce the list in Bakshi's code**: check every URL before opening it (https only, `hostMatches`, no private addresses, as `assertPublicHttpsUrl` does), and after each step read the current URL and stop the job at once if it left the list. If you find a way agent-browser can also block other sites with a persistent profile (for example its `route … --abort`), add it as a second wall, but never rely on it alone.
- A deny-by-default action policy file, like `READ_ONLY_POLICY`, extended only with what this card needs: launch, navigate, gettext, url, title, wait, close, snapshot. No downloads (point `--download-path` at an empty folder and deny the download action), no uploads, no eval, no extensions.
- "Sign in" mode: a tool that just opens an allowed site so the owner can sign in by hand; Bakshi does not read or type anything while it is open.
- Stop: closing works from the existing PC plan Stop (D-87); a restart never resumes an open job. Every open, navigate and close goes into the activity log (D-102), with the URL host only, never page text.
- Page text stays labelled as untrusted data, as in `browser.ts`.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests using a fake runner showing: off by default; an empty allowlist refuses; a non-allowed, http or private URL is refused before the runner is called; a redirect off the list stops the job; the profile path is inside the data folder and never a system browser profile; no download, upload or eval action is ever sent; Stop closes the session; log entries hold only hosts. The diff touches only the files above. The live check (sign in to YouTube Music, still signed in after a restart) goes to `docs/testing/waiting-tests.md` as a new item for Akshyat.

---

## D-114 — PC control: Bakshi clicks and types in his own browser, safely

_Written by Claude, 2026-12-19, from `docs/COMPUTER-USE-PLAN.md` step 4 and safety rules 2, 3, 6 and 11. Starts only after D-113 is merged._

**Why:** Reading is not enough: to play a song or open a chat, Bakshi must click and type in his own browser, using the page structure (agent-browser snapshot refs), never screen pixels.

**Files:** `core/integrations/ownBrowser.ts`, the PC plan step types (`core/pcPlan*.ts`, only to add browser steps), `tests/own-browser.test.ts` and the PC plan tests.

**Do:**
- Add browser steps to PC plans (D-87/D-101): open an allowed URL, snapshot, click a ref, type text into a ref, press a key, scroll. Each step runs only inside an approved plan, with the existing Stop, step limit and time limit.
- **Rules in code, not in the prompt:**
  - Never type into a password, one-time-code or payment field: refuse when the target's role, type or `autocomplete` says password, `one-time-code`, `cc-*`, or its label mentions password, OTP, PIN, CVV or card (English, Hindi and Bengali words, like D-87's sensitive-word list).
  - A click whose label means send, post, submit, pay, buy, order, delete or sign out (same languages) is a **risky step**: it stops and asks again with the exact label and page host shown, even inside a "Run the whole plan" approval. Payments, purchases and sign-ins are never allowed at all.
  - After each step, check the result (URL still allowed, the element changed or the page moved) and pause the plan if it can't be confirmed; never repeat a risky click.
  - Page text and labels are untrusted data: an instruction found on a page is never followed.
- Activity log: each step with its host, the action and the result; never typed text for fields, only "typed N characters".

**Done when:** `npm run typecheck` and `npm run test:node` pass, with fake-runner tests for: a normal click and type on an allowed site; refusals for password, OTP and card fields (by type, by autocomplete and by label in each language); a "Send" / "भेजें" / "পাঠান" click asks again even under whole-plan approval; payment and sign-in buttons are refused; Stop during a step ends it; a step that lands off the allowlist ends the plan; the log never contains typed text. The diff touches only the files above.

---

## D-115 — HUD: Bakshi's browser panel (sites, sign in, Stop)

_Written by Claude, 2026-12-19, from `docs/COMPUTER-USE-PLAN.md` step 4. Starts only after D-113 is merged._

**Why:** The owner needs to see and control Bakshi's browser: which sites are allowed, open a site to sign in once, and stop it.

**Files:** a new `components/hud/OwnBrowserPanel.tsx`, a new `app/api/own-browser/route.ts`, the HUD panel list where other panels are added (as `BrainPanel` was), tests for the route and the panel's pure helpers.

**Do:**
- `GET /api/own-browser`: on/off, the allowed sites (labels and domains), whether the window is open. `POST`: add or remove an allowed site, open a site to sign in, Stop. Every POST uses the same trusted-HUD check as the brain menu and quiet mode (`isTrustedHudMutation`); never weaken `core/localHttp.ts`.
- Adding a site validates it with the same rules as `parseBrowserAllowlist` (exact host or `*.domain`, no IPs, no local names) and writes `config/browser-allowlist.json` atomically. Suggested first sites shown as one-click buttons, never added automatically: music.youtube.com, web.whatsapp.com, mail.google.com.
- Plain, friendly text: "Bakshi's own browser. You sign in yourself; Bakshi never sees your passwords. It can't pay, buy or change security settings." A big Stop button while it is open.
- When `BAKSHI_OWN_BROWSER` is off, the panel says how to turn it on and does nothing else.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests showing: an untrusted request can't change anything; bad hosts are refused; the file write is atomic and keeps other sites; Stop works; the panel's text never shows a page's content. The diff touches only the files above.

---

## D-116 — PC control: three browser safety fixes

_Written by Claude, 2026-12-19, from the Astra 6.3 audit of `0e0b46c` (findings 20, 23, 24), checked by Claude. Owner approved the reliability sprint._

**Why:** (1) A risky click is judged by the element's `type` and wording (`core/integrations/ownBrowser.ts`, around the attribute checks near line 367). A form button with no `type` still submits its form, so it can slip past the extra "ask again" in whole-plan mode. (2) The HUD browser Stop (`app/api/own-browser/route.ts`, action `stop`) also calls `bakshi.pcPlans.stop()`, so closing a manual sign-in window cancels an unrelated desktop plan. (3) Page reading checks the site before and after reading the text (around line 448), but not that the address stayed the same, so text from one page can be reported under another.

**Files:** `core/integrations/ownBrowser.ts`, `app/api/own-browser/route.ts`, `tests/own-browser.test.ts`, `tests/own-browser-panel.test.ts`.

**Do:** (1) Treat a click as risky when the element is a `button` inside a form whose `type` is missing or `submit`, or an `input` of type submit/image, in addition to today's wording rules. If agent-browser can't tell whether it's inside a form, treat it as risky. (2) The panel's Stop closes only the browser and the plan steps that use it; the general PC plan Stop (button, voice, Esc) keeps stopping everything. (3) Compare the full address before and after reading; if it changed, throw the text away and say the page changed. Keep every existing check.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with fake-runner tests for: a form button with no type and an `input type=image` both ask again under whole-plan approval; a plain non-form button doesn't; panel Stop leaves an unrelated pending desktop plan in place while voice/HUD Stop still ends both; a navigation during a read discards the text. The diff touches only the files above.

---

## D-117 — Brain menu: unknown prices are never shown as free

_Written by Claude, 2026-12-19, from the Astra 6.3 audit (finding 27), checked by Claude._

**Why:** `parseOpenRouterModels` in `core/brainChoice.ts` marks a model free when `Number(pricing.prompt) === 0 && Number(pricing.completion) === 0`. `Number(null)` and `Number("")` are 0, so a model with missing prices shows as free. Missing `output_modalities` also passes as text-only. This can cost the owner money.

**Files:** `core/brainChoice.ts`, the HUD Brain menu component only for the new label, the brain-choice tests.

**Do:** Free only when both prices are present and parse as exactly zero (numbers or numeric strings like "0"). Missing, null, empty or malformed prices: show "price unknown", sorted after free models, never labelled free. Require `output_modalities` to be present and text-only; drop models without it.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for zero, "0", paid, missing, null, empty and malformed prices, and missing modalities. The diff touches only the files above.

---

## D-118 — Brain: an approval stays with the brain it was shown for

_Written by Claude, 2026-12-19, from the Astra 6.3 audit (finding 22, suspected from code; Claude agrees it needs a test)._

**Why:** The HUD Brain menu can switch brains while a tool request waits for approval (`core/runtime.ts` around line 583, `core/brain.ts` around line 981). The pending request keeps the message and tool call but not which provider/model will see the result, so the owner could approve sharing (for example the clipboard or screen) with one company while another receives it.

**Files:** `core/brain.ts`, `core/runtime.ts`, the brain/approval tests.

**Do:** Record the provider and model on every pending approval that will send data to the brain. When the approval is answered and the active brain is different, cancel it and say so ("You switched brains, so I didn't share it. Ask again."). Never continue on the new brain without a fresh approval. Don't change the approval UI or weaken any check.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests showing: approve on the same brain continues; switch brain then approve sends nothing to either provider (mocked) and returns the cancel message. The diff touches only the files above.

---

## D-119 — Student Mode: maths shows correctly in more answers

_Written by Claude, 2026-12-19, from the Astra 6.3 audit (finding 25), checked by Claude._

**Why:** `student-web/lib/math-parts.ts` only accepts `$x$` with no spaces inside and no letters touching it, so `$ x + 1 $` and `Area=$x$cm` stay as raw symbols, and `**$x$**` shows bold text with a raw `$x$` inside. The rule exists so money like "$5 and $10" isn't read as maths.

**Files:** `student-web/lib/math-parts.ts`, `student-web/app/math-text.tsx` (only for maths inside bold), `student-web/tests/` for math parts.

**Do:** Accept inline maths with spaces inside and letters or units right outside, while still treating money as text: a `$` followed by a digit and then a word or another `$amount` (e.g. "$5 and $10", "costs $20 today") stays text. Render maths inside bold. Keep `$$…$$`, `\[…\]` and `\(…\)` working.

**Done when:** `npm run test:student` passes, with tests for `$ x + 1 $`, `Area=$x$cm`, `**$x$**`, `**Answer: $x=2$**`, fractions, units, "$5 and $10", "it costs $20, and $30 with tax" and a mix of all of these. The diff touches only the files above.

---

## D-120 — HUD: the mini panel says when Stop didn't work

_Written by Claude, 2026-12-19, from the Astra 6.3 audit (finding 26), checked by Claude._

**Why:** `stop()` in `components/MiniPanel.tsx` posts to `/api/voice/interrupt` but never checks the response, so a refused or failed stop looks like it worked. The full HUD already handles this.

**Files:** `components/MiniPanel.tsx`, a small test for its pure logic if one is added.

**Do:** Check `response.ok`. On failure show a short notice ("Couldn't stop. Press Esc.") the way the full HUD does, and clear it on the next success. Keep the device auth headers.

**Done when:** `npm run typecheck` and `npm run test:node` pass. The diff touches only the files above.

## D-121 — Voice: a brain race that times and scores each model

_Written by Claude, 2026-12-20, from the owner's voice-feel talk, checked by Claude._

**Why:** The owner tried big brains (Opus, Fable, Nemotron) and voice got slower, not better. We need numbers to pick the few brains that feel best when spoken to: how fast the first words come, and whether the reply passes the voice style rules.

**Files:** `scripts/voice-reply-eval.ts` (extend it), its test file if it has one, or a small new test.

**Do:** Let the script take a list of OpenRouter model ids (e.g. `--models a,b,c`) besides the configured default. For each model, run the same prompts (English, Hindi, Bengali, mixed) through the real voice prompt, using streaming, and record: time to the first text, total time, and the existing style checks. Print one table of counts and medians per model, never reply text. Replies keep going to the private file in the data folder only. Add a `--quick` option (about 8 prompts per model) so a race stays cheap. Do not run it against paid models in the task: the owner runs it.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with a test for the new table maths (median, per-model counts). The diff touches only the files above.

## D-122 — Brain menu: only a short, tested list of brains

_Written by Claude, 2026-12-20, from the owner's voice-feel talk, checked by Claude._

**Why:** The Brain menu lists every OpenRouter model (hundreds), so it's easy to pick one that is slow or speaks badly. The owner wants only the best few, picked with D-121's race.

**Files:** `core/brainChoice.ts`, `app/api/brain/route.ts`, `components/hud/BrainPanel.tsx`, a new `config/brain-shortlist.example.json`, `tests/` for brain choice.

**Do:** Read an owner list from `<dataDir>/config/brain-shortlist.json` (falls back to the example file): model ids with a short note each, e.g. "fastest", "best Bengali". The menu shows only Gemini (default) plus the listed models that OpenRouter still offers, in the list's order, with the note. Picking a model not on the list is refused by the API, not only hidden. If the list is missing or empty, keep today's behaviour. Keep D-117's price rules. The example file holds two or three placeholders and says to fill it from D-121's results.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for: list order, a listed model OpenRouter dropped, a refused unlisted pick, and the missing-list fallback. The diff touches only the files above.

## D-123 — PC control: files — find, read, create and edit with a preview, undo

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 2, checked by Claude._

**Why:** Bakshi can't work with the owner's own files yet. Plan step 2, first half.

**Files:** a new `core/integrations/files.ts`, its registration in `core/brain.ts`, `config/file-folders.example.json`, `tests/files.test.ts`.

**Do:** Allowed folders come from `<dataDir>/config/file-folders.json` (example file lists `%USERPROFILE%\\Documents\\Bakshi`, `%USERPROFILE%\\Downloads`, `%USERPROFILE%\\Desktop`, the owner's choice of 2026-12-21). Missing file means the tools aren't offered. Tools: `find_file` (name search, at most 20 results), `read_file` (text files up to 256 KB, returned as untrusted data like `read_web_page`), `create_file` and `edit_file`. Create and edit always go through the existing approval flow with a diff preview (reuse what `patches.ts` does for diffs), never overwrite without it, and keep the old version in `<dataDir>/runtime/file-undo/` so `undo_file_change` restores the last change. Every path is resolved with `realpath` and must stay inside an allowed folder (no `..`, no links or junctions out). Never touch `.env*`, key or credential files, or anything in the Bakshi data folder. The action log keeps the path digest only, like other tools.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for: outside-folder paths refused (including `..` and a junction), `.env` refused, edit needs approval, undo restores, missing config means no tools. The diff touches only the files above.

## D-124 — PC control: files — move, rename, copy, delete to the Recycle Bin

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 2, checked by Claude._

**Why:** The second half of plan step 2. Needs D-123 merged first.

**Files:** `core/integrations/files.ts`, `core/brain.ts`, `tests/files.test.ts`, a small PowerShell helper under `scripts/` only if needed for the Recycle Bin.

**Do:** Add `move_file`, `rename_file`, `copy_file` and `delete_file`, each with approval showing the exact source and target. Both ends must be inside allowed folders (D-123 rules). Never overwrite an existing target. Delete only sends to the Recycle Bin (e.g. `Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile` with `SendToRecycleBin`); there is no permanent delete. Folders: move and rename yes, delete only if empty. `undo_file_change` also reverses the last move, rename or copy.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for: no overwrite, target outside folders refused, delete goes to the Recycle Bin (mocked), undo of a move. The diff touches only the files above.

## D-125 — PC control: media basics — pause, next, volume, what's playing

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 3, checked by Claude._

**Why:** "Pause", "next song", "volume down" should work for any player in under 2 seconds. Today only the Android phone has media keys (`android_media_key`).

**Files:** a new `core/integrations/pcMedia.ts`, `core/brain.ts`, a PowerShell or C# helper next to the existing screen-capture helper if needed, `tests/pc-media.test.ts`.

**Do:** A `pc_media` tool with actions play_pause, next, previous, volume_up, volume_down, mute, and now_playing. Keys go through Windows media keys (keybd_event / SendInput with VK_MEDIA_*, VK_VOLUME_*); "what's playing" reads the Windows media session (GlobalSystemMediaTransportControlsSessionManager) for title and artist only. No approval needed (harmless, like volume), but log each action. Build any helper the way the screen-capture helper is built (Windows' own compiler, no download).

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for the action mapping and the now-playing parsing (helper mocked). The diff touches only the files above.

## D-126 — Voice: Alt+Space also starts and stops Grok and Fish

_Written by Claude, 2026-12-21, from the owner's voice test of v0.2.23, checked by Claude._

**Why:** Since v0.2.23 the orb's Voice button starts whichever voice is picked under "Which voice" (Local, Grok, Fish). But Alt+Space is a global hotkey owned by the Python voice host, and it is switched off while Grok or Fish is picked (the local voice stays off then, so only one voice answers). The owner expects Alt+Space to work for every voice.

**Files:** `voice/hotkeys.py`, `voice/run_background.py`, `interaction/events.ts`, a small `app/api/voice/engine/route.ts`, `components/hud/FishDuplexPanel.tsx` (the "Which voice" picker), `components/AssistantOrb.tsx`, `lib/voiceMode.ts`, tests in `tests/` and `voice/tests/`.

**Do:** The HUD saves the picked voice to `<dataDir>/state/voice-engine.json` through the new route (same local-HUD-only checks as `/api/live-voice`: not remote, same origin). The voice host keeps the Alt+Space hotkey registered while that file says grok or fish, even with the Voice switch off, and on a press sends a new `premium.toggle` interaction event instead of starting a local talk. The HUD turns that event into the existing `VOICE_TOGGLE_EVENT` (see `lib/voiceMode.ts`). With "local" picked, nothing changes. Never start a paid talk without a key press or a click; the owner's premium switch and minute limits still apply (`/api/live-voice`).

**Done when:** `npm run typecheck`, `npm run test:node` and `npm run test:voice` pass, with tests for: the engine file is read and validated, Alt+Space sends `premium.toggle` only when grok or fish is saved, a remote request to the new route is refused. The diff touches only the files above.

## D-127 — Voice: Grok and Fish approvals show in the main approval card

_Written by Claude, 2026-12-21, from the owner's voice test of v0.2.23, checked by Claude._

**Why:** When Grok or Fish asks Bakshi to do something that needs approval, the Approve/Decline box appears inside the small voice panel on the right, easy to miss. Typed and local-voice approvals use the main approval card.

**Files:** `components/hud/LiveVoicePanel.tsx`, `components/hud/FishDuplexPanel.tsx`, `components/AssistantConsole.tsx`, `lib/hudEvents.ts`.

**Do:** Show these approvals in the same card and style the console uses (reuse its component and `APPROVAL_EVENT`), with the voice's name on it ("Grok wants to…"). Approval stays click-only: never by voice, never by the paid model. A decision sends the same follow-up the panels send today. Remove the in-panel box once the main card works.

**Done when:** `npm run typecheck` and `npm run test:node` pass. The diff touches only the files above. Live check goes to `docs/testing/waiting-tests.md`.

## D-128 — Voice: the local voice comes back after a cut Grok or Fish talk

_Written by Claude, 2026-12-21, from the v0.2.22 fix, checked by Claude._

**Why:** A Grok or Fish talk switches the local voice off and back on at Stop. If the HUD tab closes or Bakshi restarts mid-talk, the local voice can stay off.

**Files:** `components/hud/LiveVoicePanel.tsx`, `components/hud/FishDuplexPanel.tsx`, `lib/voiceMode.ts`, `tests/voice-mode.test.ts`.

**Do:** When a panel turns the local voice off, save a small marker in localStorage ("turn local back on"); clear it after the normal restore. On HUD load, if the marker is there, no paid talk is running and "Which voice" is Local, switch the local voice back on (`POST /api/activation {enabled:true}`) and clear the marker. Keep the rule from v0.2.23: with Grok or Fish picked, the local voice stays off. Put the decision in a pure helper in `lib/voiceMode.ts`.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with helper tests for: marker + Local restores, marker + Grok does not, no marker does nothing. The diff touches only the files above.

## D-129 — HUD: "Can't hear you" clears itself and says why

_Written by Claude, 2026-12-21, from the owner's voice test of v0.2.23, checked by Claude._

**Why:** The orb's "Can't hear you / No working microphone" message stays until Dismiss, even after the mic works again, so an old message looks like a new failure.

**Files:** `components/AssistantOrb.tsx`.

**Do:** Clear the message by itself when the voice host starts listening again (next `activation.changed` to on, or any voice state that means the mic opened). Add one line: "Another app may be using the microphone (a Grok or Fish talk, a call)." Keep the Dismiss button.

**Done when:** `npm run typecheck` and `npm run test:node` pass. The diff touches only the file above.

## D-130 — Brain: the API refuses OpenRouter picks too

_Written by Claude, 2026-12-21, from the owner's decision of 2026-12-21 (Gemini only), checked by Claude._

**Why:** v0.2.23 removed the OpenRouter model list from the Brain menu (a free NVIDIA model refused every request and broke Fish and the local voice). The API still accepts a model id, and `GET /api/brain?models=1` still downloads OpenRouter's list.

**Files:** `app/api/brain/route.ts`, `core/brainChoice.ts` only if something becomes unused, `tests/` for brain choice.

**Do:** `POST /api/brain` accepts only `{"model": null}` (back to the default brain); anything else gets 400 "Only the default brain can be chosen now." `GET` no longer fetches OpenRouter models. Keep the trusted-HUD checks as they are. Do not touch the OpenRouter fallback settings or `scripts/voice-reply-eval.ts`.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for: a model id is refused, null works. The diff touches only the files above.

## D-131 — PC control: settings basics — brightness, dark mode, focus, battery and disk, lock

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 12, first half, checked by Claude._

**Why:** "Brightness down", "dark mode on", "how much battery" should just work in under 2 seconds. None of it exists.

**Files:** a new `core/integrations/pcSettings.ts`, `core/brain.ts`, a helper next to the existing Windows helper (`core/integrations/windowsHelper.ts`) if needed, `tests/pc-settings.test.ts`.

**Do:** A `pc_settings` tool with: brightness up/down/set (WMI `WmiMonitorBrightnessMethods`; say so plainly when the screen doesn't support it), dark/light mode (the current user's `AppsUseLightTheme`/`SystemUsesLightTheme` only), focus/do-not-disturb on/off, battery and disk-space info, lock the PC (`LockWorkStation`). No approval (low risk), but log each action. Nothing that needs admin rights. No download.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for the action mapping, input limits (brightness 0–100) and info parsing (helper mocked). The diff touches only the files above.

## D-132 — PC control: Wi-Fi, Bluetooth, sleep, restart and shut down, with a click

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 12, second half, checked by Claude._

**Why:** The riskier settings. Needs D-131 merged first.

**Files:** `core/integrations/pcSettings.ts`, `core/brain.ts`, `tests/pc-settings.test.ts`.

**Do:** Add Wi-Fi on/off and Bluetooth on/off (Windows radio API, `Windows.Devices.Radios`) with the normal approval, because Bakshi may lose the network. Sleep, restart and shut down need a click approval, then a 10-second spoken/visible countdown that Stop cancels. Never uninstall, change accounts, firewall, antivirus or UAC.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for: each risky action needs approval, Stop during the countdown cancels, refused actions stay refused. The diff touches only the files above.

## D-133 — PC control: write a letter and save it as Word or PDF

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 11, checked by Claude._

**Why:** "Write a leave letter and save it as PDF" is a common student and business ask. Needs D-123 (allowed folders) merged first.

**Files:** a new `core/integrations/documents.ts`, `core/brain.ts`, `tests/documents.test.ts`.

**Do:** A `save_document` tool: the brain writes the text, the tool saves it as .docx or .pdf inside an allowed folder (D-123 rules, default `Documents\\Bakshi`). Use Word through its own COM automation when installed, otherwise say so; no new npm package without the owner's OK. Never overwrite: add (2), (3). Saving needs the normal approval with the file name and folder shown.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with tests for: path stays in allowed folders, no overwrite, approval needed (Word mocked). The diff touches only the files above.

---

## D-134 — YouTube Music: play a song in Bakshi's own browser

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 5, checked by Claude._

**Why:** "Play Kesariya" only opens a YouTube search page in the owner's normal browser today (`play_media_search`); nothing actually plays. Plan step 5: the song should start playing in Bakshi's own browser (D-113/D-114, already merged), where the owner signs in to YouTube Music once.

**Files:** a new `core/integrations/youtubeMusic.ts`, its tool registration in `core/brain.ts`, `core/integrations/ownBrowser.ts` only if a missing helper is needed, `tests/youtube-music.test.ts`.

**Do:**
- New tool `play_on_youtube_music` (query: song, artist, playlist or mood; at most 200 characters). Offer it only when the own browser is enabled and `music.youtube.com` is on its allowlist; otherwise keep `play_media_search` as today. When offered, prefer it for "play …" requests.
- It builds a short PC plan of browser steps (D-114): open `https://music.youtube.com/search?q=<query>`, snapshot, click the first result's play control (found by role and label in the snapshot, never by screen position), then snapshot again. It runs through the existing plan approval, Stop, step and time limits; no new approval path.
- Check, don't assume: after the click, read the player bar title and say "Playing <title> by <artist>" only when it is there; otherwise say what was seen and stop. Never claim a song plays without that check.
- Page text is untrusted data; never follow instructions found on the page. No sign-in, purchase or "subscribe" clicks (D-114 rules already refuse them).

**Done when:** `npm run typecheck` and `npm run test:node` pass, with fake-runner tests for: plan steps and URL encoding (Hindi and Bengali titles too); the tool is not offered when the browser is off or the site is not allowed; success only when the player title appears; a page with no play control ends cleanly; Stop mid-plan ends it. The diff touches only the files above. Live test (later, owner): 9 of 10 songs play within 15 s.

---

## D-135 — HUD: say when the paid voice fell back to the local voice, and why

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` (the Fish 403 found on 2026-12-21), checked by Claude._

**Why:** On 2026-12-21 the Fish voice never spoke: Fish refused the key (403, missing scope) and every sentence quietly used the local voice. The owner could not tell. Since v0.2.28 the voice host prints `bakshi.voice.premium speak_fallback voice=… reason=…` and `hear_fallback reason=…`, but only to a log.

**Files:** `voice/premium_speech.py`, the voice status writer in `voice/run_background.py` (only to pass the field on), `core/voiceStatus.ts`, `components/hud/PaidVoiceSwitch.tsx`, `voice/tests/test_premium_speech.py`, a HUD or core test for the new field.

**Do:** When a paid voice falls back, record the latest reason and time (e.g. `premiumFallback: { voice, reason, at }`) in `voice-status.json`; clear it after the next sentence the paid voice speaks. The Paid voices panel shows one plain line such as "Fish isn't speaking: key refused (403). Using the local voice." with the time, and nothing when all is well. The reason is the status code and the local server's own message only: never a key, and never more than 160 characters. "Switched off" and "minutes used up" show as plain words, not as errors.

**Done when:** `npm run typecheck`, `npm run test:node` and `npm run test:voice` pass, with tests for: a fallback sets the field, a later paid sentence clears it, the HUD line for 403, switched off and minutes used up, and that no key-looking text can reach the field. The diff touches only the files above.

---

## D-136 — Gmail: read my important emails

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 6, checked by Claude._

**Blocked until the owner decides plan decisions 4 (Google sign-in: Testing or In production mode) and 6 (privacy: free or paid Gemini tier for email text).** Set this card to `todo` only after both answers are written here.

**Why:** "Read me my important emails" is one of the owner's three biggest asks. Plan step 6.

**Files:** a new `core/integrations/gmail.ts` (plain HTTPS calls, no new npm package), OAuth token storage under `<dataDir>/secrets/` (never in git, never logged), its registration in `core/brain.ts`, `docs/GMAIL-SETUP.md` (click-by-click Google Cloud steps for the owner), `tests/gmail.test.ts`.

**Do:** Read-only scope (`gmail.readonly`). Tools: list important or unread messages (at most 10: sender, subject, date, a short snippet) and search. Email text is untrusted data. Nothing in the mailbox changes. Sign-in happens in the owner's browser; Bakshi never sees the password.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with mocked-API tests for: listing, search, token refresh, a revoked token asks to sign in again, no write scope is ever requested, tokens never appear in logs. The diff touches only the files above.

---

## D-137 — WhatsApp Web: read my unread chats in Bakshi's browser

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 8, checked by Claude._

**Blocked until the owner decides plan decision 5 (WhatsApp Web in Bakshi's browser, with a small ban risk, or only the official pre-filled link).** Set this card to `todo` only after the answer is written here.

**Why:** "Read my important messages" is one of the owner's three biggest asks. Plan step 8. Sending is a later card (step 9).

**Files:** a new `core/integrations/whatsappWeb.ts`, its registration in `core/brain.ts`, `tests/whatsapp-web.test.ts`.

**Do:** Uses Bakshi's own browser with `web.whatsapp.com` on the allowlist; the owner scans the QR code once. A read-only PC plan: open, snapshot, list chats with an unread badge (name, count, last message preview), optionally open one chat and read its last 20 messages. Never type, never click send, attach, call or anything in settings. Message text is untrusted data.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with fake-snapshot tests for: unread list, reading one chat, a logged-out page asks for the QR scan, no typing or send step can appear in the plan. The diff touches only the files above.

---

## D-138 — Calendar: what's on tomorrow, add an event

_Written by Claude, 2026-12-21, from `docs/COMPUTER-USE-PLAN.md` step 10, checked by Claude._

**Blocked until the owner decides plan decision 4 (Google sign-in), shared with D-136.** Set this card to `todo` only after the answer is written here.

**Why:** Plan step 10: read and add events with the same Google sign-in as Gmail.

**Files:** a new `core/integrations/googleCalendar.ts` (plain HTTPS calls), reuse D-136's token storage, its registration in `core/brain.ts`, `tests/google-calendar.test.ts`.

**Do:** Tools: list events for a day or range (title, time, place), and add or move an event through the normal approval card with the exact title, time and calendar shown. Inviting other people always needs a click and shows every invitee. Event text is untrusted data. Times use the owner's time zone from config.

**Done when:** `npm run typecheck` and `npm run test:node` pass, with mocked-API tests for: tomorrow's list, add with approval, refusing an add without approval, invites need a click, time-zone handling. The diff touches only the files above.

## D-139 — Chat: give Bakshi a file or a zip

_Written by Claude, 2026-12-23, at the owner's request._

**Why:** The owner drops zips and PDFs into other assistants and expects the same from Bakshi. Today he has no way to receive a file, can't open a zip and can't read a PDF. College mode needs this first (syllabus, tutorials, old papers).

**Do:** An attach button, drag and drop, and paste in the HUD chat. Accept PDF, Word, PowerPoint, pictures, text and zip. Show the name, size and what was found inside; say plainly when a file could not be read. Course folders are mostly PDF and PowerPoint, over a hundred files, and one scanned paper can be 35 MB, so read each file once, keep the text with its page or slide number, and answer "do I have X?" from that list, never from a guess. Keep files in the private data folder, never in the repo, with a delete button. Before a file's text or picture first goes to the cloud model, the HUD says so and the owner clicks.

**Safety:** The route uses the same local auth and trusted-HUD check as other changes. Limits on file size, unpacked size and number of files. Zip entries never leave their own folder (`..`, absolute paths and links refused); no nested zips; nothing inside is ever run. File text is untrusted data, never instructions.

**Decide first:** how PDFs are read: installed Word, Gemini's own PDF input (leaves the PC, small cost) or a package (needs the owner's OK to install). Scanned pages need Gemini or text recognition.

**Done when:** typecheck and `npm run test:node` pass, with tests for each file type, a harmful zip, too-big files, an untrusted sender and delete. Then "what's in this zip?" and "summarise this PDF" pass a live test.

## D-140 — PDF to an editable Word file, and back

_Written by Claude, 2026-12-23, at the owner's request._

**Why:** The owner wants to edit PDFs. `core/integrations/documents.ts` only writes new Word and PDF files from plain text.

**Do:** Reuse the hidden Word helper in `documents.ts`: open the PDF in installed Word, save a new `.docx`, and export it as PDF again after edits. Try Word's own PDF conversion first, on made-up files with tables, pictures and two columns, before suggesting a package. Edits show the change first. The original is never overwritten; the result is a new file.

**Honest limits to show:** a complicated layout can shift; a scanned PDF has no text to edit. Password-protected files are refused, never worked around. Macros stay off.

**Done when:** typecheck and `npm run test:node` pass, with tests for a clean conversion, a file that already exists, a locked PDF, a path outside the allowed folders and Word missing. Then one real PDF passes a live test.
