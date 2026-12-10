# Bakshi roadmap — the full plan, one step at a time

Updated 2026-12-10. This is every feature we have talked about, in the order
we build it. Each step says **who** does it and **when it counts as done**.
`docs/STATUS.md` says where we are today; this file says where we are going.

**Who does what**

- **Room**: the Agent Room (Codex / DeepSeek) works through cards in
  `docs/agent-tasks.md`. Type `/continue`; it asks before each card.
- **Claude**: built in a Claude session (voice and other delicate work).
- **Owner**: only you can do it (accounts, money, live tests, decisions).

**How we move**

- Two tracks run side by side: the **room** builds the Student Mode website
  (Phase 2) while **Claude** works on voice (Phase 1). Everything else waits
  its turn. **Bakshi Lab** (research towards learning systems) is a third,
  separate track in its own project and its own Claude session.
- Every phase ends with **one batched live test** by the owner. A phase is
  done only when that test passes.
- New room cards for a phase are written when the phase before it is nearly
  done, and added only on the owner's yes.
- Anything that costs money, downloads something, or sends data off the PC
  waits for the owner's OK.

---

## Phase 0 — Finish what is already in flight (this week)

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 0.1 | Live test of v0.2.3: conversation mode, no filler for "hi", screen, varied fillers, "mm-hmm", Bengali, speed | Owner | Owner reports what worked and what didn't |
| 0.2 | D-57: written safety design for multi-step PC control | Room (T-044, running) | Report reviewed by Claude, approved by the owner |
| 0.3 | D-49: missing changelog lines | Claude (done 2026-12-10) | Merged |
| 0.4 | Finish the move: rename `F:\ultron`, run Ollama from D:, clean the PATH | Claude, with the owner's OK | `F:\ultron-old-2026-12-09` exists, nothing runs from F: |
| 0.5 | Google Search (D-56, built): check Google's price page, then turn it on | Owner | `BAKSHI_GEMINI_SEARCH=on` and "what's the score?" answers live |
| 0.6 | Push `production-pass` to GitHub so the team gets the new work | Owner says when | Pushed |

## Phase 1 — A voice that feels like ChatGPT (Claude)

Goal: talk to Bakshi like a person. No wake word every turn, no cut-off
sentences, fast and natural replies.

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 1.1 | Conversation mode (v0.2.3) | Claude | Shipped; owner confirms in 0.1 |
| 1.2 | **Smarter end-of-turn**: wait longer when a sentence sounds unfinished ("and…", "because…", a short pause mid-thought), answer fast when it is clearly finished | Claude | Owner can pause mid-sentence without being cut off; replies still start quickly |
| 1.3 | **Faster first word**: start speaking on the first short phrase, keep the voice engine warm, re-measure (target: speech starts under 1.5 s after you stop) | Claude | Measured in the live test |
| 1.4 | **Interrupting works every time**: talk over Bakshi and he stops at once; he never answers his own voice | Claude | Live test on speakers and headphones |
| 1.5 | **Less robotic**: try the other English voices and speeds, better pauses between sentences, shorter spoken answers (details on screen) | Claude + owner picks | Owner picks a voice they like |
| 1.6 | D-24: natural backchannel ("mm-hmm" at the right moments) | Claude | After 1.2 and 1.4 pass |
| 1.7 | Tongue-click sound | Owner records a sample, Claude plays it | Owner likes it |
| 1.8 | Optional **paid live voice** (Gemini Live speech-to-speech) as a setting | Owner decides (costs money; audio leaves the PC) | Only if the owner says yes |
| 1.9 | Hindi / Bengali / English / mixed speech check on the owner's mic | Owner records, Claude measures | Each language understood well, or a fix planned |

## Phase 2 — Student Mode website, the first launch (Room)

Goal: the owner's brother (Class 10 CBSE) uses the real Bakshi link for Maths,
then any subject. Plan: `docs/student-mode/PLAN.md`.

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 2.1 | D-35: create the Gemini key, Supabase (Mumbai) and Vercel accounts | Owner | Keys in `student-web/.env.local` (never in git) |
| 2.2 | D-36 live check: run the Maths tutor preview, try it on a phone | Owner | Works on the phone, no key in the network tab |
| 2.3 | D-39: load Class 10 Maths as the first approved knowledge pack | Room | Maths answers come from the approved pack |
| 2.4 | D-37: sign-up, a getting-to-know-you chat, guardian consent | Room | A made-up student can sign up end to end |
| 2.5 | D-38: admin panel, owner only | Room | Owner sees students and packs; nobody else can |
| 2.6 | D-40: Bakshi researches a new subject (draft, check against official sources, owner approves) | Room | A second subject added with the owner's approval |
| 2.7 | D-41: security and privacy review | Room (report) + Claude | Every finding fixed or accepted by the owner |
| 2.8 | Before any real student: paid Gemini (children's data), password rate limit, error logging | Owner + Room | All three done |
| 2.9 | First real student: the brother | Owner | He uses it for a week; feedback goes into D-08 |
| 2.10 | Beta for more students; domain (e.g. bakshi.ai) if the owner buys it | Owner | Beta link shared |

## Phase 3 — Hands: full PC control with approvals (Room + Claude)

Goal: Bakshi does multi-step jobs on the PC ("open the project, run the tests,
tell me what failed") with the owner in control. Starts after D-57 is approved.

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 3.1 | D-57 design approved (what he may do, how each step is approved, how to stop him) | Owner | Approved |
| 3.2 | Multi-step plans: Bakshi shows the whole plan, you approve, each risky step asks again, a **Stop** button always works | Room cards from D-57 | Works on a test folder |
| 3.3 | Every action written to an activity log you can read | Room | Log shows each step and result |
| 3.4 | **Bakshi's own browser**: a separate, locked-down browser he can read and click in on sites you allow; never passwords, payments or posting | Room cards + Claude review | Works on two allowed sites |
| 3.5 | Google Search also on turns that use another tool (small gap in D-56) | Room | Merged |
| 3.6 | Live test on a test workspace | Owner | Passes |

## Phase 4 — A helper for daily life (Room + Claude)

These continue the six increments from the first roadmap (2026-12-04).

| # | Step | Who | Status now |
| --- | --- | --- | --- |
| 4.1 | Email: connect Gmail/Outlook properly (OAuth), show the full mail before sending, send only on approval. WhatsApp only through an allowed route | Room + Owner signs in | Drafts work; sending not built |
| 4.2 | Scheduled jobs with progress updates and a cancel button ("every morning, check X") | Room | Timers and reminders work; jobs not built |
| 4.3 | Project memory: per project, the next goal, blocker and last checked state; Bakshi resumes the right one | Room | Vault notes exist; resume not built |
| 4.4 | Android without a cable: wireless build, install (approved), quick test, logs; later a phone companion app | Room + owner's phone | Device actions work; build/install not built |
| 4.5 | Multilingual voices: good Hindi and Bengali speech | Claude | Hindi opt-in, Bengali voice in v0.2.2 |

## Phase 5 — The heart layer

Goal: Bakshi notices how you feel and lets that shape what he says, like a
person, not only a brain.

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 5.1 | Research: what "feelings" means for an assistant, examples | Amit | Findings shared in `docs/TEAM.md` |
| 5.2 | Written plan with privacy rules: you can see and delete anything he notices, no hidden profiling, extra care for students under 18 | Claude + Amit | Owner approves |
| 5.3 | Room cards, then an opt-in first version (mood from words and tone of voice changes his replies) | Room + Claude | Owner live test |

## Phase 6 — Ready for other people

| # | Step | Who |
| --- | --- | --- |
| 6.1 | Fresh-PC install test by the co-founder (`docs/BETA.md`) | Co-founder |
| 6.2 | CI (automatic tests on GitHub) runs on `production-pass`, not only the old `main` | Room |
| 6.3 | Simple installer and uninstaller | Room |
| 6.4 | Safety gate before sharing: each person has their own login and data, keys stored encrypted, a network security review, recovery when a service fails, trials on other hardware | Room + Claude review |
| 6.5 | Open-source PC release on GitHub | Owner |
| 6.6 | Android app on the Play Store (Student Mode first) | Room + Owner (Play account) |

## Phase 7 — More audiences

Students first, then versions for business people, environmentalists, finance
people and others. Same Bakshi, different **knowledge packs** and modes (the
pack format is already general). One audience at a time, each with its own
plan and cards when its turn comes.

## Research track — Bakshi Lab (runs beside all phases)

Goal: find out, with honest experiments, whether a small system on this laptop
can **learn new skills over time, keep them, combine them and use them on
unfamiliar problems**, better than the plain model with the same compute.
This is the "towards AGI" work, done the scientific way: no big architecture
built on hope, no AGI claims, only measured results.

- **Separate project:** `D:\bakshi\bakshi-lab` (own git repo, local only). It
  uses no Bakshi code, user data or keys, and makes no calls outside the PC.
  Bakshi is the product; the Lab is research.
- **Spec:** `D:\bakshi\bakshi-lab\E0-SPEC.md` (2026-12-09, written by Claude,
  reviewed by ChatGPT). Uses the models already installed (`gemma4:e2b`,
  `qwen3.5:4b`) on the lab's own Ollama; no downloads.

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| R.0 | Agree the E0 spec (paths updated for D:, 360 status re-checked) | Owner (+ ChatGPT review) | Owner says go |
| R.1 | **E0, the measuring instrument**: puzzle generator with normal and invented rules, safe code checker, baselines A (one try) and B (best of 8), statistics, 9 safety and fairness tests, test puzzles sealed away | Claude in a Lab session; laptop plugged in, ~2 h of model runs | All 9 tests pass, honest A/B scores, seal hashes committed, tagged `freeze-e0` |
| R.2 | **E1, does it learn?** Memory (C) and a verified skill library (D) vs B at equal total compute, written down in `PREREG.md` before running | Claude + owner | Result reported either way, with the numbers |
| R.3 | E2 and later: only if E1 shows real learning (harder worlds, longer streams) | Decided after E1 | — |
| R.4 | **Into Bakshi:** a Lab result reaches the product only when proven, e.g. a verified skill library for Phase 3 PC jobs | Claude + Room cards | Owner approves |

Lab runs use the GPU, so they don't run at the same time as the Agent Room's
local model.

## Housekeeping (any quiet moment)

- Owner: delete `F:\ultron-old-2026-12-09` after 2026-12-16 if nothing broke;
  move `%APPDATA%` (Roaming) off the F: USB drive; Defender full scan;
  `gh auth login`.
- Disk clean-up (~3 GB of unused models and merged worktrees), on the owner's OK.

---

## What should always be true of Bakshi

- Honest about what he can do: connected, set up, unavailable, or waiting for
  your approval.
- Short, useful updates based on real results, never invented ones.
- Memory you can read, edit and delete; your voice login kept separate.
- Preview and approval before anything that sends, changes or deletes; undo
  where possible.
- Audio and camera stay on the PC; cloud sharing only when you choose it.
- Windows unlock stays with Windows: no password typing or unlock tricks.
