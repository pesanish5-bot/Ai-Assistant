# Bakshi Student Mode — web app plan

Written by Claude, 2026-12-05, from the owner's direction. Cards D-32 to D-41
in [../agent-tasks.md](../agent-tasks.md) build this, one piece at a time.

## What it is

A website students open on a phone or a low-end PC. Nothing to install.
It is **separate from desktop Bakshi**: desktop Bakshi controls a PC and only
trusts loopback/Tailscale. Student Mode is on the public internet, so it must
never get PC-control features, and desktop Bakshi's auth rules
(`core/localHttp.ts`) are not changed for it.

Phase 0 (now): a Gemini Gem with the files in this folder.
Phase 1 (this plan): the same tutor as a real web app with accounts, memory
in a database, an owner-only admin panel, and Bakshi researching new subjects
by itself (owner approves before students see them).
Later: other users (finance, business, environment) reuse the same
"knowledge pack + research + approval" system.

## Stack

| Part | Choice | Why |
| --- | --- | --- |
| Web app | Next.js (like the HUD), KaTeX for maths | The team already knows it |
| Hosting | Vercel | Free to start, works on phones |
| Database, login, file storage | Supabase (Postgres + Auth + Storage) | One free service for all three, with row-level security |
| AI | Gemini API, called only from the server | The key never reaches the browser |

Owner decisions before any build card starts (marked `needs owner input`):
- Where the code lives: a folder `student-web/` in this repo (recommended, so
  the Agent Room can work on it) or a separate repo.
- Create the Supabase project, the Vercel project and a Gemini API key, and
  put the keys only in Vercel/Supabase settings and a local `.env.local`.
  No agent ever sees or commits a key.
- OK the `npm install` of Next.js, Supabase and KaTeX packages.
- Costs: Supabase and Vercel free tiers are enough for testing. Vercel's free
  plan is for non-commercial use; if Bakshi ever charges students it needs a
  paid plan. On the Gemini API free tier Google may use prompts to improve
  its products; for children's data the paid tier is safer. Owner decides.

## Accounts and roles

- **Student:** signs up with Google or an email link (no passwords to
  forget). First login starts the get-to-know-you chat, which fills the
  profile (same questions as the Gem's STUDENT CARD).
- **Guardian:** a parent or older-sibling account linked to a student. Sees the
  student's progress and session summaries, not private chats unless the
  student agrees.
- **Admin:** the owner only. The admin role is set by hand in the database,
  never through any page. Every admin page checks it on the server.

Under-18 students: India's data law (DPDP Act) needs a parent's consent. A
student under 18 can only start after a guardian account confirms the link.
Collect the minimum: first name, class, board, subjects, exam dates,
preferences. No surname, phone, address, school name or face photos.
Photos of written work are kept only as long as needed (e.g. 30 days).

## Database (main tables)

- `profiles` — user id, role, first name, class, board, language, learning
  preferences, created/consent dates.
- `guardian_links` — guardian, student, status (pending/confirmed).
- `subject_packs` — subject, class, board, code, version, status
  (`draft` → `in review` → `approved` → `retired`), the pack text, sources,
  who approved it and when. Students only ever see `approved` packs.
- `questions` — pack, chapter, label (VERIFIED PYQ / OFFICIAL SQP /
  PYQ-BASED / EXPECTED / PRACTICE), source reference, marks, text, and the
  answer in a column students can't read.
- `sessions`, `attempts` — what was taught, scores, mistake types.
- `chapter_status`, `revision_due` — Grey/Red/Yellow/Green and +1/+3/+7/+14
  revision dates.
- `subject_requests` — "student asked for Science" (feeds the research queue).
- `usage` — AI calls and cost per day, for the admin cost meter.

Row-level security on every table: a student reads only their own rows, a
guardian only their confirmed students, the admin everything.

## Admin panel (owner only, `/admin`)

- Users and guardian links (approve, disable).
- Subject requests: what students asked for, how many times.
- **Research queue:** start research for a subject, read the draft pack,
  approve or send back with a note.
- Packs: live packs, versions, retire one.
- Cost meter and a kill switch that pauses AI calls.
- Flagged answers: when a student or guardian reports a wrong answer.

## Bakshi researches a new subject by itself

What Codex did for Maths, as a repeatable pipeline:

1. **Trigger:** the owner presses "Research" in the admin panel (later: auto
   after N student requests, still waiting for approval).
2. **Gather:** fetch only from an allowlist of official sources
   (cbseacademic.nic.in, cbse.gov.in, ncert.nic.in, and later each board's
   own site): current syllabus, sample paper, marking scheme, recent papers.
   Save the source files and their links.
3. **Draft:** build a pack in the same shape as
   `class10-maths-knowledge.md`: scope, exam pattern, chapter priorities,
   plans, teaching notes, key facts/formulas, labelled questions with source
   references. Answers go in the hidden column only.
4. **Verify:** a second, separate check: every question label must match a
   saved source file; every maths/science answer is re-solved; the pack must
   pass the pack validator (card D-32). Anything unverified is labelled
   PRACTICE or removed.
5. **Owner review:** the draft shows in the admin panel with the validator
   result and the sources. Nothing reaches students until the owner approves.
6. **Live:** students who asked for that subject are told it's ready. Until
   then they get "I can't teach that yet; it will be added in the future."

This is why it can't be fully automatic on day one: wrong syllabus years and
made-up "past paper" questions are the most common AI mistakes, and a student
can't spot them. The owner's approval is the safety step.

## Build order (cards)

| Card | What | Needs first |
| --- | --- | --- |
| D-32 | Pack format + validator script (Node, no installs) | — |
| D-33 | Research brief + source allowlist (docs) | — |
| D-34 | Database schema and security rules (SQL file) | — |
| D-35 | Owner setup: code location, accounts, keys, installs | Owner |
| D-36 | Web app skeleton + Maths tutor chat (server-side Gemini) | D-35 |
| D-37 | Sign-up, onboarding chat, guardian consent | D-34, D-36 |
| D-38 | Admin panel (owner only) | D-37 |
| D-39 | Import Class 10 Maths as the first approved pack | D-32, D-34, D-36 |
| D-40 | Research pipeline: draft + verify + approval queue | D-32, D-33, D-38 |
| D-41 | Security and privacy review before real students | D-37, D-38, D-40 |
