# Bakshi status — where we are

Updated 2026-12-26. Keep this to one page; replace old lines instead of
adding history (history lives in CHANGELOG.md and git).

## Versions

- **Website, public page and invite requests** (2026-12-26): built in the orb design he chose, on this PC only; NOT online until he says so. Words: the idea first, study mode as its test, the PC version "coming soon". Form, owner's list, WhatsApp or mail with the text ready, privacy page. Not there: a notice to the owner when somebody asks, a contact address for privacy questions, a look by a lawyer.
- **Website online, invite-only** (2026-12-26): a small Azure server in Hyderabad (1 processor, 2 GB) from the owner's student credit; `college-web/server/azure.sh` and `send.ps1` worked for real. The key and the owner's account are in. Tried there with the real model in a throwaway copy: a lesson, remembering and forgetting, a photo (5 s), a PDF (16 s, answers as on the sheet), eight questions and a PDF at once (first words after 2 to 5 s). Found and fixed: "forget the rule" was ignored; a short "busy" from Google ended the question. Same evening, from the first person who tried it: he answers every subject and class from what he knows (he had refused with "I focus on engineering"; the prompt is changed and `lib/check.ts` asks again when it happens), and an invite link that was used opens the sign-in or, when signed in, the chat. Google search is refused on the free plan (tried once, 429): it needs the paid plan, the owner's decision. Known: a PDF on one topic took the first questions of the unit instead of that topic's. Still open: the real monthly cost (estimate 23 to 28 dollars), the free plan's daily limit with a whole class, a real phone. No student invited yet. "Not online" in the lines below was true when they were written.
- **Website, remembering like the PC** (2026-12-26, branch `claude/college-web`, not online): what a student asks to be remembered is kept in their own words also when the model forgets to note it; up to 12 rules of 300 letters; four starting rules for good lessons (`STARTING_RULES` in `college-web/lib/memory.ts`) hold until the student changes them; two warnings before anything remembered is changed or deleted, in the chat and under Exams. Pretend model only.
- **Website, the PC's menu** (2026-12-26, branch `claude/college-web`, not online): Voice, Brain, Features and Browser are on the website too, with what a website can really do: reading a public page by its address, voice and speed, hand gestures, study mode (`college-web/README.md`, "The same menu as on the PC"). Pretend model only; no real hands, phone or real model tried.
- **Website, checked answers** (2026-12-26, branch `claude/college-web`, not online): what D-166 gave the PC. The unit's exercise sheets come with every turn; a question said to be from a file is held against that file and every sum is worked out (`college-web/lib/check.ts`); a wrong answer is replaced once ("Checking that again"), and marked if it stays wrong. Class files rebuilt with the pages the PC has read again; 49 pages with lost letters are still rough. Pretend model only: the teaching test should run once more. Also: the calendar is in the menu, shows without an exam, and the month is readable in a low window.
- **Website, memory and exam plan** (2026-12-25, branch `claude/vibrant-archimedes-fgnjd8`, not merged): Bakshi remembers each student's studies between chats, and "Exams" shows a plan for each day; see `college-web/README.md`. Pretend model only.
- **Website, talking and "Tell us"** (2026-12-25, same branch, local only): friends talk with Bakshi by turns through the browser's own free speech (English, Hindi, Bengali), and send feedback, ideas or an offer to help; the owner reads them on his page. Checked with a pretend microphone only.
- **Website, class files** (2026-12-24, branch `claude/college-web` only): course files the owner shares with every invited student, as text without personal numbers (`college-web/server/class-files.mjs`, kept in the git-ignored `data/class`); other subjects are taught without asking for files. The package with them was installed on the temporary Debian on 2026-12-25 and a signed-in student saw all 122. Not tried: Azure, a real model.
- **Not released: the invite-only study website** (2026-12-24, D-157, folder `college-web/`, branch `claude/college-web`; read its README). Built and tried on this PC only, with a pretend model: sign-in by single-use invite, private chats, files (PDF, Word, PowerPoint, photos) and PDFs per student, internet search as a tick box, daily limits, a spending cap for the whole site, an owner page with use, cost, problems and feedback. One small server with a disk and SQLite instead of Supabase, so that what is tested here is what runs. 13 tests, among them one student trying another's chats, files and PDFs with the right ids; production build clean. The core got two small openings so that reading and printing can run outside Windows. **Not checked:** real model answers and their cost, a Linux server, many people at once. Nothing is online or bought. Later the same day: it answers with Gemini on the free plan for the test (owner's choice; Claude stays possible), students see what is left today, and `server/` makes one package and sets up a Debian 13 server (Azure for Students first, else DigitalOcean); not yet run on Linux or with a real key. 17 tests. Same evening: tested on a temporary Debian 13 (see its README; missing root signs in PDFs fixed), and it now has the look of the owner's Bakshi (the real 3D orb, `lib/orbScene.ts`, with the menu as a ring around it); pictures in `D:\bakshi\design-concepts\college-web\new-look`, his yes on the look is open.
- **v0.2.72** (2026-12-26, D-168): "Forget the rule about …" is found in code (`rulesToForget`), because the real model went on with the lesson instead; then the two warnings as before.
- **v0.2.71** (2026-12-26, D-168): while a change waits for the two yeses, sentences like "Done, I have removed it" are cut from the answer (`withoutClaims`). Tried with the real model: warning, last check, "no", and the saved file stayed the same.
- **v0.2.70** (2026-12-26, D-168), after Bakshi said "Rule saved" twice in a lesson and had saved nothing: (1) a sentence that asks to remember something is saved by the code when the model did not do it, and the reply shows it ("Remembered for every lesson: …"); (2) before a saved rule, exam, topic, subject or mark is deleted or replaced, he warns twice and waits for two plain yeses; anything else changes nothing. The forget buttons ask twice too. `core/remember.ts`, shared with the website; `StudyPlan.loses()`. The warnings are in English only. Tried with a pretend model, not with the real one.
- **v0.2.69** (2026-12-26, D-167), after "make the web version and my PC the same": **Menu, Calendar** on the PC, the website's 3D calendar (`components/calendar`, `lib/calendarScene.ts`, shared by both). The days come from the saved exams and topics without a model (`StudyPlan.calendar()`, `core/dayPlan.ts`); a topic said not to come takes no day. "Start with this" only writes the question into the message box. Free days and hours a day are asked only on the website. Sums with bold numbers or two divisions are read too (`core/sums.ts`).
- **v0.2.62 to v0.2.68** (2026-12-26, D-166; v0.2.68: every "sum = number" in a lesson is worked out by the PC (`core/sums.ts`), a wrong one is answered again before the owner sees it; v0.2.67: a two-way table keeps which name is on the rows; v0.2.66: "one more" belongs to the lesson, and tables on such pages are written out; v0.2.64: a made-up question with few numbers is found by its wording; v0.2.65: he then has to answer again from the sheet before the owner sees anything, and pages whose formulas lost their letters are read once from their picture), after a long lesson in which "tutorial questions" were made up and the course files vanished: (1) **Real questions only.** What a tool read is gone by the next message, so "one more question" was answered from memory, with page numbers the tutorial does not have. Now every study turn brings the exercise sheets of that unit whole (`lesson()` in `core/studyFiles.ts`, up to 24,000 characters, so more Gemini use in lessons), and a question whose page or numbers are not in the file it names gets a plain warning under it (`core/studyLesson.ts`; it compares numbers, so a made-up question without numbers and with a real page is not caught, nor one from a scan). The unit comes from the message, his last replies, or the topic last saved (v0.2.63). (2) **Delete asks first**: one click on Delete beside "Added in the chat" erased 135 files. (3) A file that is gone is said to be gone, not "never uploaded"; files just added are named to him. (4) A lesson stays open 45 minutes (was 10), so "next" after a long sum is the next topic, not the next song. (5) "attandance" counts as attendance. (6) **The portal was signed in, and he said "signed out"**: any password box on a page counted as a login page, also a hidden "change password" form on the student home page. Now a box must be visible and the page must have no way to sign out (`checkSite` in `core/integrations/ownBrowser.ts`; tried with real Edge on made-up pages, and the real portal is now read as signed in). 823 Node tests pass; replayed on that morning's real chat: 3 real questions left alone, all 8 invented ones found.
- **v0.2.61** (2026-12-26, D-165), after "check my portal, I signed in" ended in "you are signed out" twice: (1) **A sign-in now survives closing the window with its X.** Edge threw short-lived logins away then (with Stop it kept them). Before the first sign-in window Bakshi switches on Edge's own "open tabs from the previous session" in his own profile only, in a separate session that may do nothing else (`keepLogins` in `core/integrations/ownBrowser.ts`). Tried with real Edge. (2) A portal whose front page always shows the login is read from the page the owner had open last. (3) **"Check it again"** within ten minutes really looks again; before, he repeated the old answer. Not yet tried on the real portal: that needs one more sign-in by the owner. 816 Node tests pass.
- **v0.2.60** (2026-12-26, D-164): (1) **What keeps coming back**: the paperclip card lists the questions that came in more than one old paper of a subject, with every paper's wording and a Practise it button; or ask him ("what keeps coming back in Logic Design?", `study_files` action `asked_again`). `core/studyRepeats.ts` only compares words on the PC: no model, no prediction; a few pairs only sound alike. (2) Fix: loose photos beside a semester folder hid the subjects inside it, so the whole semester was one subject for search, old papers and PDFs (`all()` in `core/studyFiles.ts`). 813 Node tests pass; tried in the HUD on a copy of the real library; not yet asked by voice or with the real Gemini.
- **v0.2.59** (2026-12-25, D-163): Bakshi can act in the owner's own open tabs through a small extension (`browser-helper/`, `core/ownerTab.ts`, guide `docs/BROWSER-HELPER.md`); 809 Node tests pass on the PC; tried only on made-up pages, not yet with the real WhatsApp Web, Brave or voice. Built in the cloud, reviewed here.
- **v0.2.58** (2026-12-24, D-162): a lesson rule said as "Remember, after each topic …" went to the notes, not to the lessons; now it reaches the study plan.
- **v0.2.57** (2026-12-24, D-160 to D-162), after "open YouTube Music in Brave" opened his own browser: (1) **The owner's own apps** (`core/integrations/openOnPc.ts`, tool `open_on_pc`): any app in the Start menu, or a page in the owner's own Brave, Edge or Chrome where they are signed in, up to four side by side on the main screen. One click the first time for each app and each site per browser, kept in the data folder's `state/desktop-allowed.json`. It cannot see or press anything inside them. (2) **After a robot check**: the job keeps its page open, never touches the check, and `continue_on_website` looks again when the owner says it is done; until then he may not say what the page shows. Plain lookups stay off search engines. (3) **Lesson rules** ("after every topic we solve its tutorial") are saved word for word (`rule` in `core/studyPlan.ts`), come with every lesson and show under the paperclip; before, only a topic called "Tutorial workflow rule" was saved.
- **v0.2.56** (2026-12-24, D-159), course-file search: "unit 4" now means files named "Unit IV" or "Unit_4" (before, any 4 on any page counted, so "unit 4 tutorial" gave the Unit I tutorial first); a file added twice no longer takes two of the six results; "chi" in chi-square is not read as chapter 1; a search that names a unit also lists every file named for it (v0.2.55 still answered with the notes only).
- **v0.2.54** (2026-12-24, D-158), fix: "do I have a tutorial for unit 4?" ended twice with "The conversational brain could not complete this request". Listing the files worked; Gemini's next request for them was not in the exact form, and one such request ended the whole answer. Now the course-file, study-note and study-PDF tools tell Gemini what was wrong and it tries again (nothing runs before it is right; all other tools still stop the turn), a file can be opened by its name, and such questions get two more steps. The log now says why an answer failed (`reason` in `brain.failed`); the exact request of that evening was not logged, so the cause is worked out from the timing and a test, not read from the log.
- **v0.2.53** (2026-12-24, D-153 to D-156), from the owner's College Student Mode requirements (`docs/COLLEGE-STUDENT-MODE.md` has the honest state): (1) **Real exam PDFs** (`core/studyPapers.ts`, `core/studyPage.ts`, `core/integrations/pdfPrinter.ts`, brain tool `make_study_pdf`): "solve these photos and make a PDF", important questions, formula sheet, notes, revision, guide, mock exam, one per unit. Made in the background, every answer worked out twice, doubts printed as red notes, printed by Edge (nothing installed), kept under the paperclip, one answer can be corrected. Real tokens are stored per PDF. (2) **Nothing disappears**: the conversation stays until Clear, also after a restart; Show earlier, Search, times; the model still gets only the newest 24 messages. (3) **Study view**: the lesson opens beside the orb when study mode starts; a PDF opens on the left; Wide. (4) Screen talk takes no picture of chats, mail, bank or sign-in pages it knows by their name. (5) Lessons: idea in words before the formula also after "next", easier when stuck, no useless board, progress saved per topic. (6) If Google refuses the live search, the next question goes to his own browser for an hour; a live match can be looked up while studying. typecheck clean, test:node 780/780, test:voice 493/493. **Not checked with the real Gemini**: answer quality, speed and price of a PDF, and (5).
- **v0.2.52** (2026-12-24): the Checks panel starts with 12 tests for today's work (voice look, lessons, study mode, screen, pop-out), in the order to try them; the 25 older ones are under Earlier checks. None of these is marked by the owner yet.
- **v0.2.51** (2026-12-24, D-152): **Fixes from an independent review** of v0.2.49 and v0.2.50 (a fresh Claude that had not built them; two rounds, 18 findings, all fixed, most now tests). Maths: fractions with Greek letters, bars and hats come out right, prices and program code are left alone, a price no longer stalls the voice. Study mode: everyday sentences no longer start, pause or end it, "स्टडी मोड बंद करो" ends it, a glance at the notes does not end a slip (one minute back at work does), lessons on YouTube are recognised by site name, subject and Hindi or Bengali words. His call-backs are no longer sent to the model with the history and expire after 90 seconds. Talking over a lesson keeps the board. Study mode no longer keeps the screen awake. Known limits: single Reddit posts are not recognised; a page opened halfway through loading saves a too short loading time. test:node 760/760, test:voice 493/493; not yet tried with the real Gemini and voice.
- **v0.2.50** (2026-12-24, D-151): **The voice switch in the middle** (owner's idea). Voice off: the orb sleeps, small and grey, with one big "Turn on voice" button. While the voice loads the orb is pink with "Waking up", a bar and the seconds left; the bar goes by the time the last load took on this PC (15 s the first time), because the voice program does not report progress. Then the orb opens in its normal colours. If loading fails the middle says so instead of "Say Hey Bakshi". Typing works in every state. Checked in the preview with pretend voice states, laptop and phone size; test:node 753/753.
- **v0.2.49** (2026-12-24, D-150): **Lessons that teach first, and study mode**. After the owner's first real lesson: Bakshi asked an exam question on a topic he had not taught, read maths code aloud ("dollar"), and kept a wrong exam date. Now `core/studyPlan.ts` gives a fixed order (where we are, teach with a solved example, ask if clear, one exam question, feedback, full answer, next), taken from how the owner asked his earlier teacher; that teacher's own answers are not in the files we have. Working goes on a board (``` lines): shown in the window, not read aloud (`without_board` in `voice/speech_text.py`). `core/plainMath.ts` turns LaTeX into plain signs, streamed answers too. An exam date saved in the wrong field is repaired when the plan is opened; topics can be marked revise. **Study mode** (`core/studyMode.ts`): "let's start studying" or "study mode" starts it; the window helper reports only the name of the window in front, on this PC, and he calls the student back from YouTube, social media and games after 20 s, 2 min, then every 5 min, six times at most. Teaching videos and pages about their subjects are left alone. A break pauses it; Stop on the sign, "stop study mode", a locked PC or 5 hours end it. It cannot block sites and does not see a phone. test:node 753/753, test:voice 492/492; the helper ran on this PC; the lessons are not yet tried with the real Gemini.
- **v0.2.48** (2026-12-24, D-149): **Live talk about the screen** (step 2 of `docs/LIVE-SCREEN-PLAN.md`). "Look at my screen with me" and one Yes let Bakshi see one window (the one in front, or a named one) for up to an hour or 60 pictures. He takes a picture only when the owner asks something, and it goes inside that same question to Google Gemini (`picture` in `core/llm.ts`), also when another brain is chosen; nothing goes out by itself. The picture is untrusted, so it never goes with tools or Google Search: a command ("remind me in 5 minutes") works as usual and sends no picture. Questions that used to start another tool ("explain this question", "which button do I press?", "read this page") are answered from the picture during a talk; mentioning files or notes still opens the course files. A covered window gives the last thing it showed and he is told so; a minimised one or a password box gives no picture. Ends with Stop on the sign, "stop looking", a closed window, a locked PC or the Screen sharing switch. Another window needs a new Yes. Tested on this PC with a test window; not yet with the real Gemini. test:node 744/744.
- **v0.2.47** (2026-12-24, D-148): **Watch this and tell me when it's done** (step 1 of `docs/LIVE-SCREEN-PLAN.md`; `core/screenWatch.ts`, `core/integrations/windowEyes.ts`, brain tools `watch_window` and `stop_watching`). The owner names a window (or none: the one in front), sees it in the approval card and says Yes once in the Windows box. A small C# program compares that window with itself every 2 s on the PC; only when it has been still for 20 s, or every 5 minutes if it never stops, one picture goes to Gemini: finished, failed, waiting for you, unsure or busy. He says the news aloud and puts the summary in the chat. The same picture is never sent twice. It ends after 30 pictures or 2 hours, when the window closes, the PC is locked, Screen sharing is turned off, Bakshi stops, or with Stop on the sign (always on top, bottom right) or "stop watching". Nothing is sent while a password box in that window has the focus, or when the window is minimised or fully covered: a covered Edge window stops drawing and gives an old picture (tested), so part of it must stay visible; he says so after 30 s. He never clicks or types. The PC stays awake meanwhile. Tested on this PC with a test window and a pretend judge; not yet with the real Gemini, a real Claude task or a locked PC. test:node 739/739, test:voice 490/490.
- **v0.2.46** (2026-12-24, D-147), fix: every question about the owner's course files failed with "Can't hear you". The `study_files` tool offered an empty choice (`enum: [""]`), and Gemini refuses the whole request for that; it first showed when files were added. "all" now stands for every subject, and a test checks every tool for empty choices. A failed answer is now spoken in a talk ("what went wrong") instead of ending it, and "Can't hear you" is shown only for a real microphone fault. test:node 729/729, test:voice 490/490; not confirmed against the real Gemini.
- **v0.2.45** (2026-12-24, D-146), after the owner's talk that morning: (1) **He knows himself**: `core/abilities.ts` is one list of his features, sent with every answer, with what is off now and how to turn it on; `tests/abilities.test.ts` fails when a tool, command, switch or menu section is added without a line there. Before, he saw only the tools that matched the question, so "do you have gestures?" got "I don't know". (2) **Live lookups**: Menu, Features, "Live Google search" is the owner's own switch (off by default; needs Gemini billing; works from the next question; if Google refuses, the answer still comes and says so). While it is off he looks live facts up in his own browser, free. (3) **He listens while he thinks** (`voice/thinking_listener.py`): the microphone was closed between the question and the answer. "Stop" or "wait" now works there, and words spoken after a pause are joined to the question, so a sentence cut in two is answered as one. A ready answer waits up to 8 s for the user to finish; noise in the room can replace a question at most 3 times in a row. Not tried live, and not with the real model. test:node 728/728, test:voice 489/489.
- **v0.2.44** (2026-12-24, D-145): **Pop-out**. (1) The full window or the pop-out was chosen once, when Bakshi was woken; minimise or leave the full window during a talk and nothing came. Now a small check during a talk (`follow` in `voice/mini_hud.py`, about every 0.3 s, only while he listens, thinks or speaks) brings it down within a second, and hides it when the full window is back; reminders he speaks show it too. (2) It always opens on the main screen; before, it followed the last used window, often on the second screen.
- **v0.2.43** (2026-12-24, D-144), after the owner's first morning with v0.2.42: (1) **Signing in by hand**: Edge remembered the place of the hidden window, so "Sign in" could open almost fully off the screen; that window now always opens on the main screen. (2) Closing it with its X counts as done (`lockfile` in the browser profile); before, Bakshi kept saying "Stop the current browser session first" and never asked about the login. (3) He no longer makes up reasons why a sign-in fails. (4) With no course files yet he says so and names the paperclip, not a "project folder". (5) Files can be pasted or dropped anywhere on the screen, also while he talks or thinks; before, only with the cursor in the message box. A folder still needs "Add a folder", and he says so. (6) Songs: the one-time "May Bakshi play songs" card (and the login question) was hidden while Chat or a menu was open; it now comes to the front, and a spoken "yes" is answered with "press the Yes button". Real song checked, muted. (7) Live search stays off: Google Search needs a Gemini key with billing (5,000 searches a month free, then $14 per 1,000; checked 2026-12-24), owner decides. Checked on real Edge with a test profile; signing in to the owner's portal itself is not tested yet. First website job with real Gemini worked on the owner's PC (Wikipedia, 13 s).
- **v0.2.42** (2026-12-24, D-143): **Jobs on any website** (`core/browserJob.ts`, `runJob` in `core/integrations/ownBrowser.ts`, brain tool `do_on_website`). "Find X on <site>" or "fill in the form on <site>": he looks at the page, does one step, checks, and repeats, at most 15 steps (= at most 15 extra Gemini requests per job), then answers in the owner's language. The first job on a site needs one Allow (`jobs` in `browser-allowlist.json`, switch in the Browser panel); a site where the owner said No to logins or jobs is refused. In code, not only in the prompt: he stays on that one site; password, code and card boxes, sign-in, sign-up, pay and order buttons are never touched; send, save, delete, start, agree, switches, form buttons that cannot be told apart, and anything the model itself calls a change wait for the owner's click in the HUD (2 minutes, then it is left). Stop (button or voice) ends it at once. A job longer than 25 s tells its result by itself. Also fixed: the browser's rights list named the "read a box back" action wrongly, so typing in an approved plan could not work on a real page. Tried with real Edge on Wikipedia and a public practice form, with a stand-in brain. **Not checked: Gemini's own choices, a real portal, voice.**
- **v0.2.41** (2026-12-23, D-142): **Heart layer on the PC** (step H7 of `docs/HEART-LAYER-PLAN.md`; `core/heart.ts`, Menu, Today, Heart). (1) The approved heart rules, in short form, are in every answer, typed or spoken, incl. both silent checks (inside the prompt, not a second model call). (2) After one Yes in the HUD he writes himself a few short notes five quiet minutes after a talk (goals, what helps, what is hard, plans, a "worry" that fades), one small extra brain request per talk; saved in the private `heart/heart.json`, each note visible and deletable, off or deleted means gone from the next answer. (3) A plan the owner says out loud gets one friendly question when it is due (at most two a day, never at night), and a slipped one is remembered with its reason. (4) Independence Score: questions solved without help, this week against the four before; he steps back when it is high. (5) A wrong lesson is admitted, saved and asked again. Tests: test:node 710 pass, launcher and typecheck clean; whole path tried in the HUD with a stand-in brain. Python not rerun (unchanged). Not checked: real Gemini judgement (C31), the yes-man test (H6). The live Grok chat has the rules but not the notebook. Also new: **Daily worksheet** at the top of the HUD's Checks panel (`WORKSHEET` in `lib/testChecklist.ts`), 22 things built on 22 and 23 December for the owner to mark; read his marks in `state/test-checklist.json`.
- **v0.2.40** (2026-12-23, D-141): **Bakshi asks, remembers and teaches**. "Help me study for my exams" makes him the student's personal teacher without any setup chat: `core/studyPlan.ts` picks one question at a time (course and year, subjects, exams, what the college gave, marks, what the teacher said, progress, how they like to learn), skips what is known, and only checks subjects it sees in the files. Nothing is fixed to one course. The brain tool `save_study` keeps the answers in the private `study/plan.json`; a study turn carries them with the exam countdown and the teaching style, incl. using marks to plan and the heart rules as far as studying goes. "Next", "done", "what's left?" work the next day; during a lesson a plain "next" is the next topic, not the next song. Shown and deleted under the paperclip. "Teach me ..." and "I studied X ..." now reach the brain instead of the old pasted-syllabus and streak commands. Tests: test:node 704 pass, launcher and typecheck clean; Python unchanged, not rerun. Not checked: a real talk through Gemini (C30).
- **v0.2.39** (2026-12-23, D-140): **PDF to editable Word, and back**. New brain tools `read_document` and `change_document` in `core/integrations/documents.ts`: a PDF becomes Word, Word becomes PDF, or words are changed and a new file is saved. Installed Microsoft Word does the work on this PC (it asks "Word will now convert your PDF" even when hidden; the helper presses OK on that box only). The original is only read, and Word gets its own copy. The approval card lists every place that will change, because "41" to "45" also changes "Line 41". The file can be in an allowed folder (Documents\Bakshi, Downloads, Desktop) or a course file, by name. **Fixed on the way:** saving any new Word or PDF file failed on the owner's PC and left a hidden Word running (a wrong quit command; the HP printer blocked PDF export, so that one Word now uses "Microsoft Print to PDF" and the Windows default stays). The HUD card now shows the exact change for files and documents, not only for code. Refused: locked files, old .doc, Word files that load something from outside, over 50 MB. Real Word took 8 to 13 seconds a file. Limits: layout can shift a little, a scan is Word's guess at the words, one changed phrase must be within a line or cell. Not checked: a real Gemini request. Live check C29.
- **v0.2.38** (2026-12-23, D-139): **Course files and exam help**. A paperclip in the chat adds a folder (read where it is), files or a zip; drag, drop and paste work too. `core/integrations/studyReader.ts` reads PDF, Word, PowerPoint, pictures, text and zip on this PC (Git's `pdftotext`, then Windows' own text recognition for scans; nothing installed); `core/studyFiles.ts` keeps the text per page in the private `study` folder and offers one brain tool, `study_files`: list, search, read, old papers. Old papers let Bakshi say which topics come back and practise in their style. Only pages that match a question go to Gemini; a scanned page is looked at once as a picture, because recognition breaks formulas. The tool is offered only on study turns, since any offered tool stops answers from streaming. Limits: a file up to 100 MB, a zip up to 600 MB unpacked, 1,000 files; old .doc/.ppt and pictures inside slides are not read. A trial on a real course (122 files, 2,144 pages) took 3 minutes once, then searches take milliseconds. Not checked: real Gemini answers and page pictures. Live check C28. Next: D-140.
- **v0.2.37** (2026-12-23): (1) **Logins with a yes per site**: after the owner signs in by hand, Bakshi asks once whether he may use that login (daily / only when asked / no); `check_my_account` reads such a page, `core/siteWatch.ts` looks once a day and tells through a reminder. He never sees or types the password. (2) **Songs**: "play X" starts the top result on YouTube Music in Bakshi's own browser after one Yes in the HUD (`playMusic` in `core/integrations/ownBrowser.ts`); no `BAKSHI_PC_PLANS`, no sign-in needed; adverts are left to run and said. Before, every search failed because the page is longer than the 12,000 characters the plan step accepted. (3) **Wake word**: the check picks only among English, Hindi and Bengali instead of all languages, and knows how the name is misheard: 82 of 88 made-up calls heard, before 54; false wakes unchanged at 5 of 40 ("Hey Sakshi" is the usual one). (4) **Stronger brain**: hard maths and "सोच के बताओ" / "ভেবে বলো" now use `BAKSHI_LLM_REASONING_*` when spoken too (also behind Grok); nothing changes until that is set. Not checked: the owner's own voice and microphone, a real signed-in portal, sound through his speaker, a real Gemini answer about an account. Live checks C25–C27.
- **v0.2.36** (2026-12-23): (1) **Bakshi's browser opens inside the HUD** (`components/hud/BrowserView.tsx`, `core/integrations/browserView.ts`): live picture, click and scroll; "Sign in myself" moves it to a normal Edge window; sign-ins stay after closing. It opens as a normal window when no HUD is on screen. (2) **Talking over him**: he learns how late and how loud his own voice comes back (needed for a Bluetooth speaker), lowers his voice when he may hear someone, and stops only if the sound stays (`voice/barge_in.py`). In simulation, with no real microphone: a voice 1.5x as loud as his echo is caught 21-24 times of 24 (before: 0), no self-stops in 144 replies; a single short word like "stop" is still mostly missed. After two false stops it pauses 5 minutes, not the whole session. (3) **Not cutting off**: 0.6 s longer wait when a sentence may not be finished, or after 8 s of talking. Not checked: his real voice and speaker (C23), sound from the inside browser, his portal (C24).
- **v0.2.35** (2026-12-23), after the owner's live talk with v0.2.34 ("he still answers slowly"; first word usually 1.3 s, but 4-8 s on about a third of the turns, all of it Gemini's side): (1) a request with no answer after 1.8 s (was 3 s) is asked again, at most three in all, first answer wins; this now also covers requests that choose a tool, which never had a second try. It sends some questions two or three times, so slightly more Gemini use. Searches and long answers without tools are still asked once. (2) A set reminder or an opened site is confirmed in fixed words in the user's language, not by a second Gemini call. (3) A pasted link alone is opened in Bakshi's browser, not offered for reading. Not changed: about 0.9 s waiting for the end of speech and 1 s to make the first sound. test:node 673/673, typecheck clean; no real Gemini run yet. Open: short Hindi is still misheard at times; he can't yet check the portal by himself.
- **v0.2.34** (2026-12-23, `2f1f988`), after the owner's live talk with v0.2.33: (1) **Talk in** (HUD Voice panel, or "talk to me in Hindi" / "auto language"): Auto, Hindi, Bengali or English; a fixed language is used for hearing and answering (`talkLanguage` in `voice-tuning.json`). (2) Auto is steadier: for 3 minutes after Hindi, an unsure turn stays Hindi instead of becoming Bengali or English; filler words keep the language before. (3) Spoken Hindi/Bengali is never asked for in Latin letters (the English voice read it out), and the rule now sits next to the question. (4) Reminders in any wording or language (`set_reminder`, up to 24 h). (5) A Browser On/Off button (`state/own-browser.json`), because an update most likely replaced the `.env.local` that had it on; when off, Bakshi says so in fixed words. test:node 671/671, test:voice 472/472, typecheck clean. Not checked with the real model or microphone: live test C22. Still open: YouTube Music playing needs `BAKSHI_PC_PLANS=on` and a sign-in, else it opens a search page.
- **Also in v0.2.34, open any website**: Bakshi's own browser opens any public https site the owner asks for. A new site needs one Allow click (click only, shows the real host) and is then remembered by the owner's own name for it ("student portal") in `browser-allowlist.json`, up to 200 sites; an allowed one opens without asking, unless the address carries a query or fragment. Still refused: http, private/local addresses, redirects to sites not allowed; sign-in by hand, no payments. PC plans still use only allowed sites. No blocklist of known bad sites. typecheck clean, wikipedia.org and python.org opened in a real Edge window. Not checked with the real model: live test C21.
- **v0.2.33** (2026-12-23, `bd7fd69`), talk fixes: (1) the own-browser and app tools tell the model what it may open, so it should ask which site instead of "I can't open a browser", and "open my student portal" offers the own browser; (2) going back from a Grok voice to a local one reloads the big Hindi/Bengali models in the background; (3) every turn says which language and script to answer in, and noise heard as one repeated letter is dropped; (4) a Gemini reply with no first word after 3 s is asked once more (3 of 17 spoken turns waited 7-9 s on 2026-12-22; cause on Gemini's side not known). typecheck clean, test:node 664/664, test:voice 469/469; 10 recorded Hindi/Bengali clips heard in 0.9-1.5 s after a switch from Grok. Not checked with the real model: live test C20.
- **v0.2.32** (2026-12-22, `40e2557`): the new look the owner chose, plus T-118 (mini panel says when Stop worked) and T-119 ("Can't hear you" clears itself). The HUD is now one living 3D orb with the last answer and the message box; Today, Voice, Brain, Features, Browser and Checks open from a ring around the orb, and the chat has its own button. The silk inside the orb changes shape: a bowl to listen, an hourglass to think, waves to speak, a golden ring for approval. UI only: `components/hud/HudShell.tsx` shows and hides the same panels, `lib/orbScene.ts` + `lib/orbShaders.ts` draw the orb, `components/hud/Hud.module.css` places everything. Plain CSS orb without WebGL. Typecheck and production build clean, test:node 660/660, test:voice 468/468, launcher suites pass. In the daily copy the page and all six menu sections open; voice was already off (owner's setting), so live voice, a real phone and camera gestures are untested (C19). Local tag, not pushed. Other designs stay on `claude/hud-blend`, `claude/hud-fable`, `claude/hud-kimi` and `codex/hud-orbit`.
- **v0.2.31** (2026-12-22, `7d74f7b`): the Paid voices panel says when a paid voice fell back to the local voice and why (T-117 / D-135), e.g. Fish's 403; merged after typecheck, test:node and test:voice passed in the room. One shared notice for speaking and hearing fallbacks; logs keep only known server messages.
- **v0.2.30** (2026-12-22, `1dda7e9`): the room's overnight PC-control batch, auto-merged: files move/rename/copy/Recycle Bin (T-109), media keys and what's playing (T-110), settings basics (T-111), Wi-Fi/Bluetooth/sleep/restart/shut down with a click (T-112), letters saved as Word or PDF (T-113), YouTube Music play in Bakshi's browser (T-116, two plan approvals: search, then the exact Play click). Fixed: the runtime's plan runner never got the own browser, so every browser plan step was refused (T-115 finding); YouTube Music connected (needs `BAKSHI_PC_PLANS=on` plus the own browser). T-117 (paid voice fallback in the HUD) held: FIX FIRST, typecheck not run by Codex. Not tried live yet. test:node 658/658.
- **v0.2.29** (2026-12-21, `b3c07f7`): Bakshi works with the owner's files (T-108 / D-123, merged `fba3e52`): find, read, create, edit with a diff preview and approval, undo; only in Documents\Bakshi, Downloads and Desktop (`D:\bakshi\data\config\file-folders.json`); `.env`, key and credential files, links and junctions refused. Also in: T-106 / D-118 (an approval stays with the brain it was shown for, `09c936b`). Room restarted (its tmux server had stopped); computer-use cards first; D-126 to D-128 dropped; D-134 to D-138 added (Gmail, WhatsApp, Calendar blocked on plan decisions 4 to 6). Not tried live yet. test:node 561/561.
- **v0.2.28** (2026-12-21, `453fee4`): a bare "play <title>" (e.g. "Play हमनवा मेरे", heard by Grok) now offers the YouTube tool; before, the brain had no tool and *claimed* it opened YouTube. Paid speak/hear fallbacks now print `bakshi.voice.premium speak_fallback|hear_fallback reason=<status> <message>` to activation.out.log (they were silent info logs). Fish cause found (test call, owner OK): `/v1/tts` answers 403 "API key ... does not have the required scope for this endpoint"; the owner's scoped FISH_API_KEY lacks the TTS scope (owner to make a key with it). FISH_VOICE_ID unset, so Fish uses its default voice. Own browser is off (`BAKSHI_OWN_BROWSER` unset; allowlist has only music.youtube.com and Google sign-in). test:voice 463/463, test:node 548/548.
- **v0.2.27** (2026-12-21, `7928db0`): a Grok voice also *hears*: the question after waking goes to `/api/voice/hear` (Grok speech-to-text, `grok-voice-transcribe-2.0`, ~$0.10/h per xAI docs); wake word, claps and the small Whisper stay local; refusals/failures hear locally. Big Hindi/Bengali models no longer preloaded with a Grok voice and freed after Grok hears: voice host 5.1 -> 3.2 GB commit, GPU 5.4 -> 3.6 GB used. Bengali is not on Grok's listed languages (unverified). Not yet heard live. test:voice 462/462, test:node 548/548.
- **v0.2.26** (2026-12-21, `f68cc75`): Alt+Space while Bakshi thinks or speaks stops that answer and keeps listening (change your question). A weak Hindi decode is re-checked as English (English was heard as Devanagari nonsense, answered in Bengali). If hearing falls back to the CPU the big Hindi/Bengali models are released. Cause found in logs: a YouTube video in the browser filled the 6 GB GPU (voice host uses ~5.4 GB of it, 5.1 GB RAM commit), Whisper fell to the CPU (63 s, then failed). Open: GPU headroom (drop the large-v3-turbo Hindi model, or browser hardware acceleration off). v0.2.25: HUD says "Voice failed to load" instead of "Loading voice" forever. test:voice 458/458.
- **v0.2.24** (2026-12-21, `e37d8e1`): Grok and Fish are now only Bakshi's *speaking voice* (owner: "only the voice should change"). Pick "Grok …" or "Fish Audio" in Bakshi's voice; wake word, claps, Alt+Space, Whisper, brain, console and orb stay Bakshi's own. Each sentence goes through `/api/voice/speak` (`core/premiumSpeech.ts`, `voice/premium_speech.py`); refused or failed sentences use the local voice. "Paid voices: On/Off" switch in the Voice section; spoken seconds count against daily minutes. The separate Grok/Fish talk panels were removed (v0.2.21–23). Brain menu is Gemini only (v0.2.23; a free NVIDIA model had broken Fish and local voice). Not yet heard live. test:voice 453/453; test:node 542 pass, 1 Windows file-lock failure in patch-tools (EBUSY, PC had 1.3 GB free).
- **v0.2.19** (2026-12-21, `e1a8cde`): live Grok voice panel in the HUD (premium voice step 1, `core/liveVoice.ts`, `components/hud/LiveVoicePanel.tsx`): Grok hears and speaks, `ask_bakshi` hands actions and hard questions to Bakshi's brain, approvals by click only, key stays on the server. test:node 526/526. Not yet tested live inside Bakshi (tool calls, approvals, system-role note). v0.2.18 shipped T-104.

- **v0.2.17** (2026-12-20, `75b77ad`): voice reliability sprint merged (16 of 17 Astra voice fixes) and shipped to the daily copy. Tests: typecheck clean, test:node 507/507, test:voice 449/449. Live checks: C17 for Akshyat. Next for voice: D-121 brain race, D-122 short Brain menu, and the premium voice plan (`docs/PREMIUM-VOICE-PLAN.md`, not built; money notes in `founder/`).

- **Founder pack** (2026-12-11, third run): results and numbers are private, in `founder/` (never committed). Student Mode moved off Gemini to Anthropic on 2026-12-14 (D-85, `c98f746`).
- **Moved to `D:\bakshi`** (2026-12-09, from `F:\ultron`): release copy is
  `Bakshi-Release`, DeepSeek clone `Bakshi-DeepSeek`, and the desktop
  shortcut points at D:. Tests on D:: typecheck clean, test:node 366 pass,
  1 fail (the reminders timing flake; 7/7 when re-run alone), 1 skipped,
  test:voice 344 OK, test:launcher all 7 suites pass, test:agents 91/91.
  Owner still to do: run `D:\bakshi-backup-2026-12-09\finish-move.ps1` with
  Claude closed (renames `F:\ultron`, env vars, TEMP, Ollama start-up), edit
  both `.env.local` files (`F:/ultron` → `D:/bakshi`), then a live test.
  Details: `docs/MOVE-TO-D-DRIVE.md`. `F:\ultron` is still not renamed (the
  Claude app keeps it open): quit Claude or restart, then run the script. D-60 (`4f5e2fe`) addressed the reminders flake.
- **Voice + screen batch** (2026-12-09): "what's on my screen" fixed — Windows Defender flagged the PowerShell
  screenshot code as a hacking tool (false positive), so capture is now a tiny
  C# helper built with the .NET compiler that comes with Windows. The thinking
  line varies (12 phrases, never the same twice in a row). Since V6
  (2026-12-19) Bakshi says a soft "mm-hmm" / "হুম" / "हाँ" only while waiting
  out a sentence that sounds unfinished, after 6 s of talk, at most every 8 s
  and 3 per turn (`BAKSHI_VOICE_BACKCHANNEL_MS=0` turns it off). Max turn length 20 s →
  45 s. Bengali voice: Mimic 3 `vits-mimic3-bn-multi_low` (16 speakers, HUD
  "Bengali voice" picker) in `D:\bakshi\models\sherpa-onnx`; licence and
  credit notes in `docs/BENGALI_TTS.md`. Shipped as **v0.2.2** to the daily
  copy (2026-12-09). Needs the owner's live test.
- **Conversation mode** (2026-12-09, `067648c`, shipped as **v0.2.3** to the
  daily copy; needs the owner's live test): after an
  answer Bakshi keeps listening, with no wake word, while you keep talking. It
  ends on "bye"/"that's all", 10 s of silence, its own reply heard back,
  40 turns or 15 min. `BAKSHI_VOICE_CONVERSATION_MODE=0` restores the old
  3 follow-ups. Small talk ("hi", "thanks", "kemon acho") waits 4.5 s
  instead of 2 s before a thinking line.
- **Google Search through Gemini** (D-56, T-043, merged 2026-12-10 `5d1e9cc`,
  not in the daily copy): `BAKSHI_GEMINI_SEARCH=on` lets Gemini check live
  facts (scores, weather, news) with Google Search. **Off by default**; it can
  cost money beyond Google's free quota, so the owner checks the pricing page
  first. Never combined with Bakshi's own tools or private turns. Small gap: a
  turn that also offers another tool gets no search. Typecheck clean,
  test:node 373/373.
- **Agent Room on D: (NTFS):** Codex's sandbox can't write a worktree's git
  index (it lives in the main `.git`), so T-043 finished but couldn't commit.
  The room now commits a finished worker's leftover changes on the task's own
  branch (only with a report, only on that branch); review and auto-merge
  checks still decide. test:agents 92/92.

- **Daily copy:** v0.2.3 in `D:\bakshi\Bakshi-Release` (067648c, updated
  2026-12-09; package.json still says 0.2.0). Tags v0.2.2/v0.2.3 are local only.
- **production-pass:** v0.1.21 + Codex batch 5 (start-up timing, `npm run
  bakshi:smoke`, Bengali TTS and wake-word research) + tester/helper docs +
  DeepSeek D-01–D-07 (merged 2026-11-29) + fix: Hindi/Bengali-script speed
  commands ("तेज़ बोलो") now change speed + Codex batch 6 (merged 2026-12-03:
  opt-in Hindi voice download `-MultiLangVoice`, clear AI-key messages, issue
  forms, doctor next steps). Tagged **v0.1.22** (e2d7a64).
- **Renamed to Bakshi** (2026-12-05, local commits, version 0.2.0 not tagged):
  code, settings (`BAKSHI_*`), npm commands (`bakshi:*`), wake word "Bakshi"
  (also बख्शी / বকশী), HUD, Agent Room, docs. Owner steps, what stays and
  live tests: `docs/RENAME-TO-BAKSHI.md`. Shipped to the daily copy as v0.2.0. Since then (not tagged): the local
  date/time goes into every turn, Hindi/Hinglish/Bengali time, screen and
  open triggers, and a clear log line when the island is blocked. 360 Total
  Security blocks `electron.exe` (island) and some process starts: owner
  finishes its uninstall (see `docs/RENAME-TO-BAKSHI.md`).
- **GitHub (public, open source):** `production-pass` is the default branch
  (2026-12-07) and pushed daily; tags v0.1.0–v0.1.21 pushed. `main` is still
  the old Nov 9 version. Team board for Amit, Akshyat and Dutta: `docs/TEAM.md`
  (daily check-ins on Slack #all-bakshi since 2026-12-12, not issue #1).

## In progress

| Who | What | Where | State |
| --- | --- | --- | --- |
| Codex | Batch 6: Hindi model download option (23), clear "AI key missing/rejected" message (24), GitHub issue forms (25), doctor "next steps" (26) | `tasks/codex-batch-6.md` | Merged 2026-12-03 (fb1ddfc); free for batch 7 |
| DeepSeek | D-01–07, D-09–23, D-25–29 done. D-30 changelog (`7992591`), D-31 doctor cache warning (`712cd1f`), D-42 sync (`e6fffc6`) and D-43 locked-auth Kokoro thread-cap test (`f2e7e9d`) merged locally. Syncs D-46, D-47, D-50 (`c6c2411`), D-51 (`6ae815e`), D-52 (`f004275`), D-54 (`5fcb2ae`), D-58 (`1122750`, T-045), D-61 (T-048), D-63 (`fc88925`, T-050), D-65 (T-052), D-67 (`adaa548`, T-054), D-69 (`3f52489`, T-056), D-70 (`4921309`, T-057), D-73 (T-060), D-74 (`3a0708d`, T-061) done. Reports D-44 (runner timeout), D-55 (T-042), D-57 (T-044), D-59 (T-046), D-62 (T-049), D-64 (T-051), D-68 (T-055) and D-71 (T-058) done. D-48 changelog audit, D-53 (Claude, 2026-12-10), D-60 clock race fix (T-047), D-66 test setup (T-053), D-72 README voice defaults (T-059), D-75 tester voice settings (`b742073`, T-062) done. D-76–D-78 done. D-08 awaits tester feedback. D-24 blocked on voice turn-taking and echo | `D:\bakshi\Bakshi-DeepSeek`, `docs/agent-tasks.md` | Room proposes next cards |
| Claude + Codex | Agent Room: `/team` roles each on their own model (`/roles`, `/model`), tmux wall (`npm --prefix D:\bakshi\Ai-Assistant run agents:wall`), `/task` board, `/review`, `/idea`, plan-limit resting + backups (`/limits`) + handover of half-done tasks (`/handover`) + free Local model (Ollama `gemma4:e2b`, last backup for every role); `tools/agent-room/README.md` | `production-pass` | Steps 1–3 merged 2026-12-01. Models in `D:\bakshi\models\ollama`. Gemma's GPU fix (`GGML_CUDA_PDL=0`, `OLLAMA_LLM_LIBRARY=cuda_v12`) saved in HKCU\Environment with `OLLAMA_MODELS`. The wall rebuilds itself when the room code changes. Agents get the whole STATUS.md + a team memory (`/memory`, `/remember`; `/done` learns a task's "Notes for next time") and no-guessing rules. Auto-merge (`/automerge`, `/merge`): finished tasks fast-forward `production-pass` when Claude says MERGE and the room's own tests pass; risky changes wait; never pushes. Open: C: down to ~1.5 GB free |
| Owner + Claude | Student Mode web app (accounts, database, owner-only admin, Bakshi researches new subjects with owner approval), cards D-32 to D-41. **Plan changed 2026-12-12:** prove the Maths marking in a free pilot first (`docs/ROADMAP.md` Phase 2) | `docs/student-mode/` (start with PLAN.md) | D-32 pack validator (`c7577c4`), D-33 research brief and source allowlist (`becf9a6`), and D-34 database schema and access rules (`fdf3e2c`) merged locally. The owner made the D-35 decisions on 2026-12-07 and will set up the accounts. D-36 Maths tutor preview merged 2026-12-09 (`132d685`, reviewed by Claude; 6/6 tests) but never run: owner does `npm install` in `student-web/`, fills `.env.local` (`ANTHROPIC_API_KEY`, strong preview password), `npm run dev`, checks it on a phone and that no key shows in the network tab. Done 2026-12-14, tests only, not tried on a phone or with a real key: phone photos (D-80), password limit (D-81), error log (D-82), Anthropic (D-85). Before any student, the brother included: codes + cap + off switch (D-86), under-18 safeguards (D-88), Vercel file paths; D-37 to D-41 wait for the pilot result |
| Co-founder + 2 new helpers | Outside installs from `docs/BETA.md` (updated for v0.2.1); jobs in `docs/HELPERS.md`: tester / "pretend student", and content builder (Science, SST, English packs). Reports as GitHub Issues, work as PRs into `production-pass` | their PCs | Need the owner's GitHub invite and a push of the current `production-pass` |

## Next

- **Agent Room upgrade (Claude, 2026-12-17, `871f960`):** continue now asks the owner "merge it now?" for waiting tasks; a failed merge check goes back to the same worker for one fix round; a card blocked by its start condition stays open. The room must be restarted to use it. D-96, D-99 and D-100 were freed (T-080, T-083, T-084 blocked).

**Ready for the room (2026-12-14):** only D-90 (reminders); D-86 merged (`7083374`,
T-072). Live tests now go to Akshyat: `docs/testing/waiting-tests.md`. D-87 and D-88 wait for the owner. `bc3fc4d` fixed the Student Mode page D-81 broke. Auto-merge now runs the Student Mode tests
and type check (`npm run test:student`) for changes in `student-web/`. This week's plan is at the
top of `docs/ROADMAP.md`.

The full plan, phase by phase (voice, Student Mode, PC control, daily life,
heart layer, release, more audiences): `docs/ROADMAP.md` (2026-12-12). Phase 0
is in flight; D-53 and D-49 done by Claude (2026-12-10; the room skipped D-49
because an old task had claimed it).

**Heart layer** (2026-12-15, owner's top priority, needed for the 2027 beta):
`docs/HEART-LAYER-PLAN.md`, waiting for the owner's approval. Bakshi cares
like a parent, disagrees kindly, and measures success by how much you need
him less (the Independence Score). Student Mode beta in 2027: CBSE Class 6–12,
all subjects; Finance mode (Amit) launches first if Student Mode isn't ready.

**Computer-use plan** (Claude, 2026-12-11, **approved by the owner
2026-12-11; start paused until Claude tokens and Codex are back**, nothing built): `docs/COMPUTER-USE-PLAN.md`: why PC control fails
today, a full feature catalogue, Bakshi's own browser, safety rules, build
steps 0–15 with tests, and 9 owner decisions. Replaces Phase 3/4.1 order once approved.

**Adaption Labs credits** (Claude, 2026-12-11, draft, nothing spent): plan in
`docs/ADAPTION-PLAN.md` (local only), waiting for Adaption's written answer on
commercial use. Budget numbers are private, in `founder/`.

**Voice plan** (owner approved 2026-12-10): `docs/VOICE-CONVERSATION-PLAN.md`,
steps V0–V8, built from the owner's ChatGPT English/Bengali reference chat.
- V1 done: Bengali and Hindi stop words and echo detection; after a
  barge-in, the core keeps only the heard part of the reply.
- V0 done: a `turn_summary` line per voice turn; `voice/replay.py` and
  `voice/record_clips.py`.
- Baseline recorded 2026-12-10: 65 of 70 lines (hi-06 to hi-10 missing),
  results in `D:\bakshi\data\voice-tests\baseline\results-20261210-191009.json`.
  Half of unfinished sentences and a third of finished ones are cut off early;
  Bengali hearing is poor with both `small` and `large-v3-turbo`.
- V2 built 2026-12-18, shipped in v0.2.4:
  when the early text ends like an unfinished thought ("and…", "मतलब…",
  "মানে…", a trailing comma), Bakshi keeps listening up to 2.5 s of silence
  (`BAKSHI_VOICE_HOLD_MS`, 0 = off). Replay on the 65 clips: unfinished lines
  cut early 9/17 → 3/17, finished 10/29 → 9/29, no extra wait on finished
  lines. Bengali gains little until V4 fixes hearing. Live test: C10 in
  `docs/testing/waiting-tests.md`. Details: `docs/VOICE-CONVERSATION-PLAN.md`.
- V3 free parts measured 2026-12-18, none worth shipping (0.5 s answer,
  shorter first phrase, Whisper beam 1: each saves ≤ 0.1 s or hears worse).
  The 3.3 s reply is 0.9 s hearing + 1.4 s Gemini + 0.85 s voice. The
  speculative Gemini start would save ~0 s (the words are only ready 0.22 s
  after the end of turn), so it was not built. The 1.4 s words → Gemini is
  ~1.2 s Gemini itself plus ~0.1 s connection: only a faster model (owner's
  choice) would cut it.
- V4 built 2026-12-18, shipped in v0.2.4: conversation turns pick only
  en/hi/bn, and Hindi/Bengali go to `large-v3-turbo` on the GPU. Replay:
  Bengali heard 4.5 → 1.1 s (median), Hindi errors 44% → 23%, mixed speech
  better, English unchanged. Live test: C11.
- Bengali model, shipped in v0.2.5 (2026-12-18, owner approved the 1.5 GB
  download): `OmiKhan/bangla-asr-whisper-medium-ct2` (Apache-2.0) takes turns
  where Bengali scores ≥ 20% of the top language. Replay: Bengali errors
  100% → 11% (median, 18/20 clips better), mixed Bengali 80% → 41%, slowest
  6.4 → 1.0 s; no clip in any language worse. Still missed: 2/20 Bengali and
  3/12 mixed clips that don't sound Bengali to the language check.
- Voice reliability sprint (2026-12-19, branch `claude/voice-reliability`, not
  merged or released): 16 of 17 review items fixed with tests (voice 449/449,
  app 458/458). Not done: P1-5 (early barge-in in the first second; only the
  first reply after start is affected) and the Bengali "one-word unit" part of
  P1-9 (needs listening). Live checks: waiting-tests C17.
- v0.2.16 (2026-12-19): barge-in echo gain may rise only 25% within a reply
  (a soft-then-loud "wait, stop" was absorbed as echo; owner's live test), and
  "remind me of N minutes" parses as "in". Owner's 8-part live test otherwise passed.
- v0.2.15 (2026-12-19): Brain menu text-only models. Owner's live check after
  v0.2.14: answer start 2.6-3.2 s (was 6-8 s), Kokoro first audio 0.6-0.9 s
  (was 2.7-5 s), 11 turns without the talk ending.
- v0.2.14 (2026-12-19): voice host opts out of Windows EcoQoS + above-normal
  priority (live Kokoro first audio 2.7-5 s vs 0.6-0.8 s alone; "voice breaking").
  Owner's tuning then: Heart, speed 0.7 (slowest), end silence 500 ms; brain Gemini.
- v0.2.13 (2026-12-19, Voice 1.5): Heart/Bella/Emma voices (default Michael;
  samples in D:\bakshi\data\voice-tests\english-voices), filler cache on a
  second Kokoro engine (background, startup unchanged), text tool-JSON from free
  brains replaced. Found: HUD Edge window and island Electron each ~1.3 cores
  at idle (cause not pinned); Kokoro ~1.5x real time on the busy CPU.
- v0.2.12 (2026-12-19, voice feel): echo/noise/unclear follow-up no longer ends
  a talk; follow-up wait 30 s; spoken reply capped ~600 chars. Owner's PC check:
  EA Desktop used ~2 cores nonstop, Kokoro first audio 1.2 s vs 0.6-0.8 s on
  12-10 (likely the "drunk" voice); free Nemotron ignores the no-lists/emoji rule.
- Akshyat's faults fixed 2026-12-19 (branch claude/student-faults, not shipped):
  Student Mode renders **bold**, \(\) and \[\] maths (#3); a tutor reply cut off
  (max_tokens), empty or busy (429/529) retries once at low effort (the stall);
  "can you / hey Bakshi / please" commands and "remind me after 5 min" route to
  skills (C8); search-off reply says BAKSHI_GEMINI_SEARCH=on (#4, still off).
- v0.2.10 (2026-12-19): emojis are never spoken (OpenRouter brains write them).
- v0.2.9 (2026-12-19): live English was routed to the Bengali model (answered in
  Bengali). English-top turns now decode in English first; Bengali model only
  if share >= 0.5 and English logprob < -0.75. Turn summary logs route=.
- v0.2.8 (2026-12-19): voice was 5 min to start and 90-145 s per Bengali turn on
  the owner's 6 GB GPU (models 4.2 GB + other apps 1.5 GB = card full). Big
  models now int8_float16: 2.65 GB, Bengali error unchanged, 0.9 s.
- D-105 brain menu built 2026-12-19 (v0.2.7, Claude, owner asked): HUD Brain
  panel picks Default or any OpenRouter model, next message, no restart.
- V5–V8 built 2026-12-19 (v0.2.6): Piper Bengali voice (owner approved the
  77 MB download; heard-back error 1–2% vs 4–11%), Bengali clock words,
  English words in Bengali said by the English voice; mm-hmm only in the
  unfinished-sentence hold, language-matched, ≤3 per turn; voice reply style
  (30-prompt check: language 26/26, low prompts 4/4); interrupt stop time
  logged. Not tuned: barge-in thresholds (only 7 live interrupts logged) and
  echo cancellation (needs a new package: owner's call). Live tests C12–C14.
  Details: `docs/VOICE-CONVERSATION-PLAN.md`.

1. Brief Codex batch 7. Since v0.1.22 (2026-12-03, not pushed): Agent Room
   `/continue` + ready DeepSeek checkouts (Codex), auto-merge copies
   `node_modules` on exFAT instead of failing, `/review` reads DeepSeek
   branches from its own clone, `/continue` moves past reviewed tasks (they
   wait for `/merge`/`/done`), wall Lead pane shows board tasks (working
   timer + log, "finished, /review T-x") and the feed pings on finish,
   `/continue` starts the auto-merge of finished tasks itself (T-006/D-12
   tester docs auto-merged be5785a), when the cards run out `/continue` has
   Claude propose new ones (added and committed only on the owner's yes),
   a room opened with older room code stops watching the board and says to reopen,
   new cards D-13–D-16,
   T-005 router tests merged, CI on Node 24
   (D-10), and
   router fix: "ताज बोलो" no longer matches "तेज़ बोलो" (vowel signs kept, nukta
   ignored).
2. D-45’s process-runner timeout fix merged 2026-12-09 (`0a05674`; tsc clean,
   test:node 367 pass 0 fail; the earlier failure was a reminders-test timing flake).
3. Owner live test of the batch (voice ready time, smoke check, Hindi, and
   say "तेज़ बोलो"/"tez bolo" — Hindi/Bengali speed commands now work typed).

## Known gaps

- Voice still feels slower and more "robotic" than ChatGPT/Claude voice
  (owner, 2026-12-09). Measured 2026-12-09: the brain step was 3 s median
  (up to 8 s for "hi") in the last live logs, all from the USB F: drive; on
  D: a full "hi" turn through the running HUD takes 0.8–1.8 s and Gemini
  alone 0.4–1.2 s (thinking level makes no clear difference). Re-measure in
  the next live test. Smarter end-of-turn is V2 (above). Still open:
  a paid live speech-to-speech mode (owner's call: costs money,
  audio leaves the PC). Tongue-click sound would need a recorded sample.
- `F:\ultron` still not renamed and the PATH still has `F:\ultron\ollama`:
  Ollama runs from `F:\ultron\ollama` (started by a `cmd /C set PATH=…`
  launcher not found in Startup, Run keys or tasks), and seven old Claude
  sessions still have F:\ultron as their folder.

- F: (USB exFAT HDD, dirty, 231 disk errors in November) still holds %APPDATA% (Roaming), a junction to `F:\RelocatedCaches\Apps\ClaudeRoaming`. Owner: run `chkdsk F: /f` at a restart, then move Roaming back to C: or D: (all apps closed). F: becomes the backup drive.
- Reply time ~3.4–3.7 s median (target 3.0); biggest part is Kokoro on CPU.
  Kokoro now uses at most 4 threads (Agent Room T-001: 4 threads 1.95 s vs
  8 threads 2.66 s to first audio on the owner's i7-13650HX); live reply time
  not re-measured yet.
- Fixed 2026-12-04 (T-014/D-20, T-015/D-21; checked outside the agent sandbox):
  `tests/setup-scripts.test.ps1` 187/187 with probes run from the project root;
  `tests/windows-helper.test.ts` 6/6 with a separate 30 s PowerShell start-up
  limit before the request timer. Codex's sandbox can't run PowerShell, so
  its reviews say FIX FIRST for these; check them on the owner's PC.
- Fresh-PC install never tested before the co-founder's run.
- CI (`.github/workflows/ci.yml`) runs only on pushes/PRs to `main`, which is
  still the Nov 9 version, so it doesn't test `production-pass` yet.
- `npm run test:node` can crash whole test files with "VirtualAlloc failed"
  when the PC is low on RAM; rerun those files with `--test-concurrency=1`.
- DeepSeek worked in `D:\bakshi\Ai-Assistant` instead of its own clone; it
  should use `D:\bakshi\Bakshi-DeepSeek`. Its sandbox can't run
  `test:launcher` (Start-Process denied) and needs `--test-concurrency=2`
  for `test:node` when RAM is low.

## Owner decisions waiting

- **Private alpha for college friends (approved 2026-12-24, built, not online).**
  `college-web/` on branch `claude/college-web`; steps in its README. The owner
  signs up for Azure for Students, makes a Gemini key in its own Google project,
  and says who is invited (18+). Before that: a test on a throwaway Debian. Cost
  sums: `founder/alpha-cost.mjs` (private).
- **Logo:** six concepts in `D:\bakshi\design-concepts\logo-2`; Claude's pick is
  1, "the meeting". Nothing in the app is changed until the owner chooses, then
  a trademark check.
- Student Mode: Anthropic chosen (2026-12-14; Haiku 5.5 first, Sonnet 5.5 if it
  fails the marking check). Account and key made 2026-12-15, no credit yet. Owner: buy $5, ask three Maths teachers.
  When the site goes online: add Upstash Redis (free plan, Mumbai) in Vercel for D-86.
- Pair the phone again if not done since the rename (`docs/RENAME-TO-BAKSHI.md`).
- Delete `F:\ultron-old-2026-12-09` after a week with no problems (2026-12-16 or later).
- Bengali voice: approve a ~76 MB offline evaluation (`docs/BENGALI_TTS.md`)?
- Disk clean-up (~3 GB: unused Whisper large-v3-turbo, int8 Kokoro,
  `_downloads`, merged Codex worktrees)?
- Weekly Fable 5.2 API review with a monthly spend limit?
