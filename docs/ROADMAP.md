# Bakshi roadmap — the full plan, one step at a time

Updated 2026-12-14 (this week's plan and the OpenClaw note added). This is every feature we have talked about, in the order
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

## This week — Tue 15 to Fri 18 Dec 2026

| Day | Room (type `continue`) | Owner | Claude |
| --- | --- | --- | --- |
| Tue 15 | D-81 password limit, D-82 error log (D-80 phone photos merged Mon 14) | Free space on C:; Anthropic account, $5, monthly limit, key in `.env.local` (2.1) | Review both; voice V2, smarter end of turn (1.2) |
| Wed 16 | D-85 switch to Anthropic, D-83 PC benchmark | Ask three Maths teachers | Review D-85; draft the safeguards wording (D-88); voice V2 |
| Thu 17 | D-84 PC plan checks | Tutor test call with Akshyat (2.2, needs the $5); approve the D-88 wording | Complete D-86 (codes, daily cap, off switch) |
| Fri 18 | D-86, D-88 | Team call; one batched live test of v0.2.3 (0.1) | Score the week; prepare the marking check (2.6) |

Next gate: pilot go/no-go on Wed 23 Dec.

**OpenClaw (checked 2026-12-14).** A free, open-source general assistant that
already does most of Phases 3 and 4 (apps, browser, WhatsApp, email triggers,
schedules). Bakshi should not race it there. Claude's suggestion, owner to decide: keep PC
control to steps 0–5 of the computer-use plan for now, put Student Mode
marking first, and decide "build or connect to something existing" before
starting email, WhatsApp and calendar.

---

## Target dates (set 2026-12-15, Claude's estimate; owner to confirm)

| Milestone | Target |
| --- | --- |
| Phase 0 done (Akshyat's voice test, old F: copy deleted) | Fri 18 Dec 2026 |
| Heart plan approved (5.1) | Fri 18 Dec 2026 |
| Maths pilot go/no-go | Wed 23 Dec 2026 |
| Maths pilot starts (2B), after consent and teachers | Mon 4 Jan 2027 |
| Owner records the last 5 Hindi benchmark lines, hi-06 to hi-10 (65 of 70 done 2026-12-10) | Fri 18 Dec 2026 |
| Voice V2 end of turn, V3 faster first word, V4 Bengali hearing (Claude) | Thu 31 Dec 2026, ships Mon 4 Jan |
| Voice V5 Bengali speech, V6 "mm-hmm", V7 reply style, V8 interrupting; owner picks a voice | Fri 29 Jan 2027, ships Mon 1 Feb |
| Heart rules wording (5.2); DPDP lawyer found | Sun 31 Jan 2027 |
| PC control steps 0–5 (D-87 onwards) | Sun 31 Jan 2027 |
| Name decided: company name, product name, trademark check (bakshi.in, .co.in, .com taken on 2026-12-15) | Thu 24 Dec 2026 |
| Domain bought (owner, costs money) | Mon 28 Dec 2026 |
| Co-founder agreement signed; company registration started with a CA | Sun 10 Jan 2027 |
| **Public website with beta waitlist** (parents and adults only) | **Mon 11 Jan 2027** |
| Private Limited company registered; then DPIIT recognition | Sun 31 Jan 2027 |
| Database: Supabase in Mumbai (schema ready in `docs/student-mode/schema.sql`), for sign-up D-37 | Mon 15 Feb 2027 |
| Pilot day-30 review (2.11) | Wed 3 Feb 2027 |
| **Finance mode beta** (adults; if Amit confirms and the SEBI check passes) | **Mon 1 Mar 2027** |
| Class 10 Maths early access for pilot families (2C) | Mon 5 Apr 2027 |
| Heart layer H3–H5c built and tested | Fri 30 Apr 2027 |
| Yes-man test (5.6) | Mon 31 May 2027 |
| **Student Mode beta: CBSE Class 6–12, all subjects** | **Mon 5 Jul 2027** (needs about 2 packs approved a week from Feb) |
| Daily-life helper (Phase 4), build or connect decided first | Aug–Oct 2027 |
| **Final release, v1.0** (both modes, before board-exam revision season) | **Mon 1 Nov 2027** |
| Open-source PC release; Play Store app (Phase 6) | Mon 6 Dec 2027 |

**Monthly releases.** A release on the first Monday of each month. Weeks
1–3: build and review. Week 4: freeze, Akshyat's batched live test, fixes
only. Anything not ready waits for next month; the date never moves. No
release with a failing test or an open safety finding. The previous version
stays installable as a way back. Safety fixes can ship any day. A plain-words
changelog goes out with each release, and a short update goes to
supporters/investors.

**Room cards by month (planned 2026-12-15; cards are written into
`docs/agent-tasks.md` only on the owner's yes, numbers may shift).** The room
finishes a card in 5–50 minutes; the real limits are reviews, owner decisions
and live tests.

| Month | Cards | What |
| --- | --- | --- |
| Dec 2026 | ~8 | D-91 sync; D-88 under-18 safeguards; D-87 run approved PC plan; photo deletion; marking-check tool; consent step; Vercel readiness; pilot security review |
| Jan 2027 | ~8 | Public site: home, waitlist (18+), privacy page, phone tests (by 11 Jan); PC plan approval screen, activity log, 30-command benchmark; heart rules wired in |
| Feb | ~5 | Finance mode in the mode switch, education-only rules, beta invites; Maths pack (D-39); sign-up with guardian consent (D-37) |
| Mar | ~9 | Admin panel (D-38); full security review (D-41); pack drafting (D-40); first pack cards |
| Apr–Jun | ~40 | Heart layer H3–H6 (8 cards); about 30 subject pack cards; load and cost tests; beta invites; security review |
| Jul–Oct | ~20 | Beta fixes; payments; CI; installer; safety gate for many users |
| Nov–Dec | ~6 | v1.0 freeze fixes; open-source release; Android app |

**Money plan:** private, in `founder/money-plan.md` (never committed).

---

## Phase 0 — Finish what is already in flight

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 0.1 | Live test of v0.2.3: conversation mode, no filler for "hi", screen, varied fillers, "mm-hmm", Bengali, speed | Akshyat, on their own PC | Part C of `docs/testing/waiting-tests.md` is scored |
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
| 1.8 | Optional **premium live voice** (Grok Voice, OpenAI Realtime or Gemini Live; local stays default), "ask a stronger brain" tool, Student Pack. Plan: `docs/PREMIUM-VOICE-PLAN.md` (2026-12-20) | Owner decides (costs money; audio leaves the PC) | Owner plans to buy Grok voice credit 2026-12-21; step 0 checks first |
| 1.9 | Hindi / Bengali / English / mixed speech check on the owner's mic | Owner records, Claude measures | Each language understood well, or a fix planned |

## Phase 2 — Student Mode website, the first launch (Room)

Goal: prove that Bakshi marks Class 10 Maths answers like a teacher does, in a
free pilot with 5–10 real students. Accounts, payments and more subjects come
only after that proof. Background: `docs/student-mode/PLAN.md`; where it
differs (Gemini, the order of the cards), this file wins.

**Rule: no student uses Student Mode while it runs on Gemini**, the paid tier
included. The founder check (2026-12-11) found that Google's API terms don't
allow services likely to be used by under-18s. This covers the owner's brother
too. Desktop Bakshi for adults can stay on Gemini.

### 2A — Before the pilot

Target start: Mon 28 Dec 2026. Fallback: Mon 4 Jan 2027. The owner decides at
the go/no-go on Wed 23 Dec. Room cards: 2.3 is D-85, 2.4 is D-80, 2.5 is D-81, D-82, D-86 and D-88 (safeguards for under-18s).

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 2.1 | Provider chosen 2026-12-14: Anthropic, Haiku 5.5 first, Sonnet 5.5 if Haiku fails the marking check (2.6). Create the account and key | Owner (costs money) | Provider chosen, key in `student-web/.env.local` (never in git), monthly spend limit set |
| 2.2 | D-36 live check with made-up questions: run the Maths tutor preview, try it on a phone | Akshyat, on a call with the owner | Part A of `docs/testing/waiting-tests.md` is scored; no key in the network tab |
| 2.3 | Switch Student Mode to that provider, with no fallback to Gemini; the screen says "this is an AI" | Room + Claude review | No Gemini call left in `student-web/`, tests pass |
| 2.4 | **Photo answers**: upload works in code up to 2 MB, never tried live; D-80 makes normal phone photos fit | Room + Claude review | Works on a real phone with a made-up answer |
| 2.5 | Pilot safety: one code per student, daily spend cap, off switch, password rate limit, error log, photo deletion 30 days after the pilot | Room + Claude review | Each one tested, and Claude's security and privacy review of the pilot version has no open finding |
| 2.6 | Marking check on 30 answers written by the team, no student data | Owner + Dutta | Within 1 mark of the official scheme on at least 24 of 30; otherwise fix the marking and repeat |
| 2.7 | Three Maths teachers agree to mark the same answers; parents sign the consent note | Amit + Owner | 3 teachers, at least 5 signed notes. No consent, no pilot code |
| 2.8 | Put the website online (Vercel) and test it on real phones | Owner + Akshyat | Opening the link to first marked answer takes under 10 minutes |

### 2B — The pilot (4 weeks)

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 2.9 | Free pilot with 5–10 Class 10 students; the brother can be one of them, with consent | All | At least 30 answers compared, Bakshi within 1 mark of the teacher on 80% or more. Below 70%: stop all marking claims and fix it first |
| 2.10 | Parent waitlist with the planned price; nobody pays | Owner + Amit | 100 parent sign-ups, 30 of them reserving a seat |
| 2.11 | Day-30 review: real AI cost per student, phone or laptop, what went wrong | Owner | Owner decides: go, fix the offer, or fix the marking |

### 2C — Only if the pilot says go

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 2.12 | D-39: load Class 10 Maths as the first approved knowledge pack; create the Supabase (Mumbai) account if it isn't there yet | Room + Owner | Maths answers come from the approved pack |
| 2.13 | D-37: sign-up, a getting-to-know-you chat, guardian consent | Room | A made-up student can sign up end to end |
| 2.14 | D-38: admin panel, owner only | Room | Owner sees students and packs; nobody else can |
| 2.15 | D-41: full security and privacy review | Room (report) + Claude | Every finding fixed or accepted by the owner |
| 2.16 | Payments and the paid opening for the April 2027 batch; domain if the owner buys it | Owner | Owner approves each step |
| 2.17 | D-40: Bakshi researches a new subject (draft, check against official sources, owner approves) | Room | A second subject added with the owner's approval |
| 2.18 | **Smart allowance, behind the scenes** (owner idea, 2026-12-16): a student never hits a wall. Bakshi picks the model for each question (a small one for easy work, a bigger one for hard questions and marking), plans the month's allowance around exam dates, and when a student uses a lot it quietly moves to the small model instead of stopping. Students never see tokens, models or limits; at most "Quick answer" / "Think harder". A fair-use ceiling far above normal use protects against abuse. Ask the DPDP lawyer whether planning from usage counts as monitoring a child | Room + Claude | No student is ever cut off in a test month, and average AI cost per student stays inside the plan's budget |
| 2.19 | **Study roadmap and study pages** (owner idea, 2026-12-16): after the getting-to-know-you chat (school, class, board, subjects, exam dates, how they like to learn), Bakshi makes a realistic study roadmap as a PDF, plus the pages the student likes: colourful chapter explanations, formula sheets, mind maps, revision sheets, in their language. Planned together with the roadmap, one chapter at a time. Written from approved knowledge packs in Bakshi's own words, never copied from textbooks | Room + Claude | A made-up Class 10 student gets a roadmap PDF and three page types, each checked against the approved pack |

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

## Phase 5 — The heart layer (needed for the 2027 beta)

Goal: Bakshi really cares about the person and the world, like a good parent
or teacher, and measures success by how much you need him **less** (the
Independence Score). Full plan: `docs/HEART-LAYER-PLAN.md`. Owned by Anish
and Claude (Amit is on Finance mode).

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| 5.1 | Approve the heart layer plan | Owner | Approved |
| 5.2 | Heart rules and the before/after-reply checks | Claude | Owner approves the wording |
| 5.3 | Student care memory (parents see progress, feelings stay private, safety exception) | Room + Claude | Tests pass |
| 5.4 | Independence Score for students and parents | Room + Claude | Tests pass |
| 5.5 | Realistic plans and honest follow-up when a plan slips | Room + Claude | Tests pass |
| 5.6 | Yes-man test and with/without comparison | Akshyat | Scores posted |
| 5.7 | The same layer for PC Bakshi | Room + Claude | Owner live test |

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
**College Student Mode (owner, 2026-12-24; first, before the career mentor).** State and
next steps: `docs/COLLEGE-STUDENT-MODE.md`. Done in v0.2.53: exam PDFs, lasting
conversation, study view. In this order next: the owner's check with real pages,
subject spaces, weakness pack, diagrams and merging, then shared knowledge with
sources for many students, college portals, gestures. The Class 10 pilot (Phase 2)
keeps its place and needs consent and teachers first.

**Built 2026-12-31 (v0.2.115, D-188), "show my path":** points 3, 4, 5, 6, 8, 9 and
"every branch": 32 directions in `core/paths.ts`, one step a week that he asks about
later. **v0.2.117, D-189:** 1 (official ranking and median pay, `core/colleges.ts`), 2
("help me choose a college"), 7 when they ask, 10 as a talk ("coach me while I code").
Built in v0.2.119: news that comes by itself, resume help, a small editor, a sheet for a teacher to check. v0.2.122: Python, SQL and TypeScript in the editor. Open: a real person from each field who checks the list; numpy and pandas, C and Java in the editor.

**College students: career mentor (owner and Amit, 2026-12-16).** Not a
tutor for each college's syllabus. Like a skills course (frontend, backend, AI),
but free to follow. Bakshi asks what the student wants (for example "I know
nothing and I'm starting CSE"), then:
1. Shows the careers, honest current salary ranges and the best colleges for
   that path, with sources and dates.
2. If they have no college yet: suggests options and walks them through
   counselling and forms; the student fills and submits everything themselves.
3. Gives a step-by-step roadmap (Git and GitHub, the basics a software engineer
   needs, then the chosen track), using hand-picked free resources such as
   YouTube courses, linked, never copied.
4. Checks they are really learning: small tasks, explain-back, projects on
   GitHub (the heart rules: hint first, aim to be needed less).
5. Plans ahead: placements and interviews, or MTech, MBA and other study.
6. Project-first: every roadmap stage ends with a real project on GitHub that
   Bakshi reviews, so final year brings a portfolio. Ideas are made for each
   student (their interests, city, problems they see), so two students asking
   the same question get different projects, not a stock list.
7. Keeps them posted on internships and hackathons that fit their level and
   track, with dates and links checked; plus resume help and mock interviews.
8. Asks the career goal first: cloud, security, data science, AI and ML, web,
   mobile, DevOps, fintech, game development, embedded, UI/UX and more. Students
   who do not know yet try a small taste of a few tracks before choosing. The
   roadmap and the certificates follow the goal (for example AWS for cloud).
9. Guidance, not more content: the team hand-picks a short trusted list of
   free videos and courses for each track ("watch this next, build this, then
   move on"). Bakshi's own browser (roadmap 3.4) keeps it fresh and looks up
   live facts (internships, hackathon dates, salaries, certificate prices) on
   trusted sites, showing the link and date, and filters out fake internships.
10. **Coach coding mode** (owner, 2026-12-16): Bakshi's own CLI and editor for
    students, like Claude Code or Codex, but it teaches instead of building.
    Asked to "make me X", Bakshi plans it with the student and guides each
    step; the student writes the code. Hints first, full code only when they
    are truly stuck, then an explain-back (heart rule 3). Goal: students who
    can code without AI, not students who depend on it.
Ideas to discuss: first open-source pull request and programmes like Google
Summer of Code; small study groups of students on the same track; a short
daily coding problem for placement practice, hints only.
**Every branch, not only CSE** (owner, 2026-12-16): the same mentor steps work
for all engineering branches, each with its own tracks, projects, certificates
and competitions. Examples: mechanical (CAD, design, manufacturing, EVs),
electrical (power systems, embedded, chip design), automobile (EVs, vehicle
design; student contests like SAE BAJA), civil, electronics, chemical and more.
Hands-on branches need lab and workshop projects, not only code, and GATE or
PSU jobs are a common path to plan for. Start with CSE, then add one branch at
a time, each with its own hand-picked resource list.
Open questions: how to keep salary and college data fresh and honest; how
resources are chosen and checked; a business or advertising tie-in with any
course company only if clearly disclosed. Comes after the school beta.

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
