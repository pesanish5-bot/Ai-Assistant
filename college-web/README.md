# Bakshi for college (invite-only test website)

A private study website for a few invited friends (18+). Separate from the PC app and from `student-web/` (the school version). It reuses Bakshi's own PDF maker, file reader and teaching rules from `core/`.

**Try it on this PC, without a key and without spending anything:** `npm run try`, then open the link it prints. A pretend model answers, and the data goes to a throwaway folder.

## How it works

- One small server with a disk. Accounts, chats and limits are in one SQLite file (built into Node 24); each student has one folder, `students/<id>/`, for files and PDFs.
- The student always comes from the sign-in cookie, never from the request. Passwords, sessions and invite links are kept only as fingerprints.
- `lib/model.ts` is the only place that asks the model. It sets the most a call can cost aside first (`Db.hold`), so the caps hold also when many ask at once.
- The owner's page (`/admin`) shows use, cost, problems and feedback, never chats, file names or PDFs. Whoever runs the server could open the disk; the invite page says so.
- **The AI:** Gemini 3.5 Flash-Lite, the PC's model, for the test (owner, 2026-12-24); Claude Haiku 5.5 when only an Anthropic key is set. `GEMINI_PLAN` must say `free` or `paid`. On the free plan Google may use and read what is sent (the invite page says so), there is no internet search, and one daily limit counts for everybody together; Google shows its size only in AI Studio. Changing the company or the plan later means asking the students again.
- Students see what is left today beside their chats and under the message box.
- Settings: `.env.example`.

## Talking

`app/voice.ts` listens and speaks by turns with the browser's own speech (Chrome, Edge, Safari; not Brave or Firefox), so it costs nothing and needs no graphics card. It is not the voice of the PC app: how it sounds, and whether there is a Hindi or Bengali voice, depends on the device. `app/aloud.ts` decides what is read; formulas, tables and code on their own lines are only shown. A tap interrupts. The microphone closes when nobody speaks.

**The public page** (`/`, also `/welcome` when signed in): the idea, study mode, what works and what comes later, and a form to ask for an invite (`app/landing.tsx`, `/api/ask`). Requests are on `/admin` under "Who wants in": **Invite** makes a link and opens WhatsApp or mail with the message ready, the owner presses send; **No** deletes the details. "Alert me when someone asks" makes that phone or PC show a notification (`lib/alerts.ts`, `public/alerts.js`; the push service gets an empty message, never a name). "Who has an invite" shows asked, invited, joined and last used. Unanswered requests and unused invites are deleted after 30 days, a joined person's contact with their account (`/privacy`).

Friends send feedback, ideas and offers to help under "Tell us"; the owner reads them on `/admin`. Not tried: a real microphone, a phone, a real model's spoken answers.

## The same menu as on the PC

Today, Voice, Brain, Features and Browser stand first, in the PC's order (`app/panels.tsx`). They show only what a website can do:

- **Voice:** the language, one of the device's own voices, the speed, and a test.
- **Brain:** which model answers and who may read it, and the way to what is remembered.
- **Features:** `lib/features.ts` is one list for the page and for the model, so Bakshi knows what he can do. Two switches: hand gestures (the PC's tracker, about 20 MB, loaded only when switched on; the picture stays in the browser) and study mode (`app/stay.ts`: three calls when the page is left for more than a minute; it cannot know where the student went).
- **Browser:** a public web page named in a question is read by the server with the PC's own reader (`core/integrations/web.ts`: https only, no address inside the server's network, 12,000 letters) and goes along as data. No videos, nothing behind a sign-in. The search buttons open Google or YouTube in a new tab.

**Not possible on a website:** opening apps, seeing the screen, clicking in other programs, files of the computer, "Hey Bakshi". **Not tried:** real hands in front of a real camera, a phone, how the real model uses a page.

## Memory and exam plan

Under "Exams" a student sees their exams, a plan for each day, and everything Bakshi remembers; each thing can be changed or deleted, and all of it at once.

- **What:** course and semester, subjects, exams (date, what they count, marks), topics (to do, started, hard, done), earlier marks, and up to twelve things they asked him to remember, 300 letters each. Four starting rules for good lessons (`STARTING_RULES`) are there from the first day, shown in the same list; the student's own come after them and win. It is the PC's own `core/studyPlan.ts`, one per student, in `students/<id>/study/plan.json`. It goes with the account. The owner's page never shows it.
- **From a chat, without a second request:** Bakshi ends his answer with hidden lines (`NOTING` in `lib/memory.ts`). The server takes them out while the answer is written, so they are never shown, read aloud or saved with the chat. A bad line is dropped; the answer stays. Under the answer stands what was kept, or that something could not be noted.
- **Only the student's own words:** pages from files come with the same question, so the model is not trusted. A name, date, number or mark is kept only if it is in the newest message or the one before it; "done", "hard" and deleting need such a word in the newest message; a rule is kept as the student's own sentence, also when the model forgets the hidden line but the student clearly asked to remember something (`asksToRemember` in `core/remember.ts`). So dates on a photo or in a file have to be typed. A file could still make the model misread the student's own words; what was kept is shown at once.
- **Two warnings before a change:** when a chat would delete or replace something saved, the warning stands under the answer, the first yes brings a last check, the second does it. The server answers the yes itself (`AskTwice`): no model, no question used. A no, another chat or any other message leaves everything as it was. A wish for one time only changes nothing. The buttons under Exams ask twice too. A restart of the server forgets an open warning, never a rule.
- **Every question** takes at most 6,000 letters of it along, rules and the nearest exam first.
- **The plan** (`core/dayPlan.ts`) is worked out without the model, from today, each time it is opened: nearest exam first, hard topics first, two topics a day (three when time is short), the last one or two days before an exam to revise. What does not fit is said. It keeps to the student's own time: hours a day, weekdays and single days without studying (one topic counts as an hour and a half). Asked for a plan in a chat, Bakshi asks for what is missing; the server, not the model, puts the days under his answer, and the plan counts as agreed only after the student's own yes. Another exam or other hours ask again.
- **The calendar** (`components/calendar`, `lib/calendarScene.ts`, shared with the PC) shows the same plan in 3D around the orb: a spiral to pull (one round is one week) or the month. It opens from the start page and from Exams. Every day is a real button, so keys and screen readers work; without WebGL the days are a plain month. "Start with this" puts the day's first task in the question box and sends nothing by itself.
- **Not kept:** contacts, and sentences with words about health, family, religion or money. This is a word list in English, Hindi and Bengali and not perfect; the invite page asks students to leave such things out.

**Not tested:** whether the real Gemini writes the hidden lines well, above all in Hindi and Bengali or after speech recognition (a subject said in one script and saved in another is not recognised as the same); a real phone.

## What keeps coming back

`core/studyRepeats.ts` (shared with the PC) compares the questions of a student's own old papers, and of the class's papers subject by subject, and shows those that were asked again, each in its own words. Only words are compared: no model, no cost, nothing predicted. A paper is known by its file name or its `papers` folder. Tried on 35 real papers of six subjects on 2026-12-26: 48 groups. Read by hand, a few only sound alike (a 4:2 encoder and a 2:4 decoder), and badly read scans can hide a question. A student's own papers are not yet compared with the class's.

## Class files

Course files of the owner's class that every student can ask about and make PDFs from. Only their text is shared, nobody can download them, and student numbers, email addresses and phone numbers are taken out. They live in `data/class`, never in git:

`node server/class-files.mjs "<Bakshi data>/study" "<folder inside the course files>" "Old folder name=Subject name"`

`npm run try` and the next `server/send.ps1` take them along. Each folder is a subject. Run it again after his Bakshi has read more pages: pages that are only pictures, or whose letters were lost, have the rough text of the owner's PC until his Bakshi has looked at them once; the answer then says that symbols may be wrong. For a subject without files Bakshi says so once, asks for the student's PDFs, and starts teaching from what he knows at once (owner, 2026-12-26). Asked for all files of a subject, he lists every one.

**Checked before it is kept.** `lib/check.ts` looks at every finished answer: a question quoted with `Ref: FILE, page N` must be in that file, and every "sum = number" must be right. If not, the page shows "Checking that again" and the answer is written once more (it costs money or free requests like any call, but none of the student's daily questions). If the second is wrong too, a note under it says what. Sums in code, with letters, or about a student's own mistake are not checked.

**How well does he teach?** `npm run teaching` asks the real model the 20 questions of `tests/teaching-cases.ts`, twice each, scores the answers by fixed checks and saves them all in `data/teaching`. `npm run teaching -- guess-first` puts the rules with one change next to it. The score only says what broke; read the answers before a change goes into `lib/teacher.ts`. It uses the key's daily limit, never students' data.

## Putting it online (Azure for Students)

Only with the owner's OK. The owner signs up, types the model key and gives the invites; nobody else sees the key.

1. **Account:** sign up for Azure for Students with the college email.
2. **Key on the PC** (once): `ssh-keygen -t ed25519 -f "$HOME\.ssh\bakshi_college"`. Show the public half: `Get-Content "$HOME\.ssh\bakshi_college.pub"`.
3. **Server:** open Cloud Shell on portal.azure.com (Bash), upload `server/azure.sh`, then `bash azure.sh <name> "<public key>"`. It shows the price and waits for a yes. The name becomes the public web address, so no real names in it.
4. **Website:** on the PC, `powershell -ExecutionPolicy Bypass -File server/send.ps1 -Address <name>.indiasouthcentral.cloudapp.azure.com`. The first time it asks for the model key, and at the end it prints the link for the owner's account.
5. **Check before inviting anyone:** one scan, one PDF with formulas and Hindi or Bengali text, one real question, the cost on the owner's page.

Every new version is step 4 again. Another Gemini key: `server/key.ps1` with the same address; it checks the key with Google first. If it does not start, the version before runs on. Settings on the server: `sudo nano /etc/bakshi-college.env`, then `sudo systemctl restart bakshi-college`. Problems: `sudo journalctl -u bakshi-college`.

The class files are other people's work (teachers, the college): share the site only with classmates who have these files anyway.

`server/setup.sh` works on any Debian 13 server (x86_64, 2 GB memory or more), so another company only needs another user name in step 4 (`-User`). It installs Chromium, poppler, fonts, Caddy (HTTPS) and Node, and keeps a copy of the data for three days on the same server.

**Tested so far** (2026-12-24, in a temporary Debian 13 on the owner's PC, with a pretend model): `setup.sh` as a first install and as an update, a broken update going back to the old version by itself, HTTPS, reading a scanned PDF, PDFs with maths, Hindi and Bengali, a 38 MB upload, the daily copy, and 20 students asking at once (all answered, slowest first words 2.2 s, at most 713 MB of memory). It found one real mistake: root signs were missing in PDFs, because Debian's STIX fonts have no layout data for maths; now Latin Modern Math is installed and named in the page. **Not tested:** a real Gemini key, Azure itself, `azure.sh` and `send.ps1`, a real Android phone.

## Known limits

- The Gemini key must come from its own Google project, not from the owner's Bakshi: limits count per project, so friends would use up his.
- A PDF being made is lost when the server restarts; its place in today's limit stays used.
- Someone who knows a friend's name can block sign-in with that name for 15 minutes at a time.
- No subject spaces yet.
