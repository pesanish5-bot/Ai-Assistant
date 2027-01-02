# Bakshi status — where we are

Updated 2026-12-28. Keep this to one page; replace old lines instead of
adding history (history lives in CHANGELOG.md and git).

## Versions

- **v0.2.137** (2 Jan 2027, D-197): two faults from the full run of the 12 jobs: "read my file and save it as a PDF" now puts the file's own text in the PDF instead of an AI's retelling, and the same press on a page that did not change is not asked or made twice. Tested with a pretend AI; the real run was on 0.2.136 (docs/PC-JOBS.md).
- **v0.2.136** (2027-01-02, D-197): a plan that forgets the folder he named is sent back too, and "the file does not say that" is said as such.
- **v0.2.135** (2027-01-02, D-197): "copy it to Applications" had become a file Applications.txt and the original was renamed; a folder in the wrong field is now still that folder. When he answers in words instead of starting the job, he gets one more try.
- **v0.2.134** (2027-01-02, D-197): six other sentences, tried with the real AI, found four more causes: a folder the model made up ("Documents\Bakshi") no longer stops a job, a guessed ending neither; he no longer asks for paths; Hindi, Bengali and mixed sentences about files get the planner; a short answer to "which one do you mean?" goes back to it. Folders can be renamed and moved by name too.
- **v0.2.133** (2027-01-02, D-197): the first real run of the planner did 3 of the 4 file jobs; in the fourth the model left the file out of its plan, and the checked yes covered half the wish. Code now holds the plan against the sentence (named files, "save it in a file") and sends it back before the owner is asked. A whole file goes into another format directly, not through the AI.
- **v0.2.132** (2027-01-02, D-197): plan, do, check, step 2: the planner (`core/pcJob.ts`, tool `do_pc_job`). One sentence becomes a plan of up to six steps (website, read, new file, convert, rename, move, copy, open). Code finds the exact files by name before it asks, the card shows every step and the whole text, one Yes, each step is checked, and the first one that is not surely done ends the plan with what was left out. Stop works by button and by voice. It never overwrites, deletes or edits; a website step still asks before it sends, and never gets what was read from a file. Not built: repair, a new plan by itself, spoken progress.
- **v0.2.131** (2027-01-02, D-196): the check works a comparison out before it judges, and a doubt keeps the answer ("I think it is..."); in the first real run it doubted a right answer and left it out.
- **v0.2.130** (2027-01-02, D-196): plan, do, check, steps 0 and 1. Twelve fixed jobs with their score in `docs/PC-JOBS.md` (0.2.129: 4 of 12 done, one false "done"). A website job is now checked by a second request that never sees the doer's reasons and can press nothing (`check` in `core/browserJob.ts`): "done" needs its yes and a proof that code finds on a page; otherwise Bakshi says what was not done or could not be seen. One more request per job. Jobs with files are not checked yet; they come with the planner (step 2).
- **v0.2.129** (2027-01-02, D-195): "when does India play cricket next?" gets the lookup too (it only knew the word match), and a match question asks the source about twice instead of five times and keeps the answer for ten minutes.
- **v0.2.128** (2027-01-02, D-195): a team is found by its short name too ("India national cricket team", "FC Barcelona" gave nothing), and a fact is searched with its year ("last year" had brought the winner of 2022).
- **v0.2.127** (2027-01-02, D-195): the first real try of 0.2.126 refused the next Barcelona match, because the note "live web search is switched off" stood beside the free lookup; the note now speaks only of what the lookup has no kind for.
- **v0.2.126** (2027-01-02, D-195): weather, a team's next match, today's headlines and general facts come straight from free sources without a key (`core/liveFacts.ts`: Open-Meteo, TheSportsDB, BBC, Wikipedia), tool `look_up_live`. Before, "what's the weather" clicked through Wikipedia for 31 s and failed. Only the place, team or topic is sent. "Again" works for five minutes after. TheSportsDB gives next matches only, no scores, and allows few questions a minute. Before money or a public release, check each source's terms (Open-Meteo is free for non-commercial use).
- **v0.2.125** (2027-01-01, D-194): the owner's final green glass logo is the icon of the window, the taskbar and the desktop shortcut (`app/icon1.png`, `app/icon2.png`, `public/bakshi.ico` with nine sizes, flat up to 48 px and glass above). Sources in `D:\bakshi\design-concepts\logo-final`. Not beside the orb, and not on the website yet.
- **v0.2.124** (2027-01-01, D-193): in small talk the notebook's lines about studies stay out unless his last three messages touch them (`note(said)` in `core/heart.ts`); due plans, other notes and every lesson keep the whole notebook. He no longer repeats an example of the talking rules, and clear words about harm always get "are you safe right now".
- **v0.2.123** (2027-01-01, D-193): ordinary talk has rules of its own (`core/chatting.ts`, every answer that is not a lesson or study mode, also Grok's voice): answer first, match the size, no question at the end by habit, no turning back to the exam, a view of his own, garbled words are not sadness. Written from the owner's own chats; the model itself is not trained. The website's teacher can use the same file; it does not yet.
- **v0.2.122** (2026-12-31, D-192): the code editor runs Python 3.14 and SQL (Pyodide 314.0.8 in `public/python`, 13 MB, owner's OK for the download), TypeScript with its type errors (`core/typescriptCheck.ts`: a process of its own that may read only the packages and never runs the code), JavaScript and web pages. All of it runs in the sealed frame without network. C, C++ and Java can be written and shown, not run. The first Python run takes a few seconds, later ones a moment; packages such as numpy are not in it.
- **v0.2.121** (2026-12-31, D-191): every link in an answer is held against the links he was really given (`core/links.ts`): a misspelled one becomes the right one, also while the answer is still being written, and one from memory is named as "not checked". Nothing is opened to find out. Code is left alone.
- **v0.2.120** (2026-12-31, D-190): from the first real try of 0.2.119: "what should I do next on my path?" is answered from the path, not with today's plan, and hackathons are no longer called unpaid.
- **v0.2.119** (2026-12-31, D-190): the four open parts of the path, on the PC. Open internships and hackathons come from Unstop's public list (`core/openings.ts`; only a field is sent), and "keep me posted on internships" looks once a week by day and tells at most three new ones; "help me write my resume" uses only what they really made; "let a teacher check my path" makes a sheet for a person of the field, whose answer then stands before the list; a small editor beside the chat during "coach me while I code" (`lib/codeBoard.ts`, `components/hud/CodeView.tsx`): JavaScript and web pages run in a sealed frame without network, stopped after 5 seconds. Python does not run in it (that needs a download).
- **v0.2.118** (2026-12-31, D-189): the first real try of 0.2.117 answered "no live search" for internships and pay; he now looks them up in his own browser (Internshala, Unstop, AmbitionBox; one click for a new site), and no longer says that a college list has no pay.
- **v0.2.117** (2026-12-31, D-189): the open parts of the career mentor, on the PC. `core/colleges.ts` reads the official NIRF ranking live (11 lists, by state or by name) and the median pay of placed graduates that each named college reported, with year and link; "help me choose a college" with the official counselling pages; pay for a job, internships and hackathons are looked up in his own browser in that talk; "coach me while I code" (they write, he guides). Not built: an editor of his own, news that comes by itself, a judge from each field.
- **v0.2.116** (2026-12-31, D-188): on the path the real stage comes back the moment a direction is saved, and he names no salary without a source (the first real try made up a stage, a page and a salary range).
- **v0.2.115** (2026-12-31, D-188): hand gestures work with an ordinary open hand (the limits were measured with the real hand model: a flat hand with the fingers together was never seen before), shorter swipes and pulls count, and the camera window opens at once and always says what it saw, also when there is nothing to stop or turn. "Show my path" is for every course now: 32 directions with stages that end in something made, pages opened on that day, one step a week he asks about a week later, and the official pages for GATE, internships and competitions. Not checked: his own hands; the pages outside software were judged by nobody from the field.
- **v0.2.114** (2026-12-31, D-187): an answer in normal talk that Google breaks off in the middle of a sentence is finished with a second request (before, only lessons did that); "what can you do?" in the middle of a lesson is about Bakshi, not the lesson; today's features are on the worksheet in Checks.
- **v0.2.113** (2026-12-31, D-187): real answers showed that exam morning called today the exam day when it was not and made up old mistakes; it now gets the exam, the finished topics and the saved mistakes from the plan, and leaves out what is not there. "What can you do?" names three things that fit, with the words to start them.
- **v0.2.112** (2026-12-31, D-187): the plan of 31 Dec, on the PC only. (1) Ways to talk, started by saying it (`core/ways.ts`): teach it back, pass it on (Bakshi plays the junior), exam morning, old mistakes, rehearsal, help me decide, read this bill, who could I ask, empty my head, skill ladder, fix it yourself, a question for an older person, and the path after college (`core/paths.ts`, computer science only, pages opened 2026-12-31; the team should still review the picks). (2) Kept on this PC and never given to a model (`core/together.ts`): a letter to future me, a message until morning, his day off; plus one evening question and one tip a day. (3) A topic solved alone three times with three days between is "finished", said by code, and taken back when an answer has to be shown; mistakes are kept and shown once solved alone. (4) Hands: open hand stops him, swipe turns the page, pinch turns the calendar, pinch down or up in the chat asks for more or less help (keys H, A, arrows). No gesture approves anything. Not built: passing on and studying with real other people. Gestures not yet tried with a real hand.
- **Website** (2026-12-30): online with v0.2.109 (whole-subject PDF fix, D-184) as 20261230-021407; 0.2.110 and 0.2.111 are PC only.
- **v0.2.111** (2026-12-30, D-186): when no answer comes, Bakshi says in plain words what happened and what to do ("Google is busy right now... Wait a minute and ask me again"), naming the company in use, instead of "model provider", "billing" or "server log". The window's own notices too. Wording in core/brainFailure.ts.
- **v0.2.110** (2026-12-30, D-185): the PC now says where questions go: under the chat box ("Goes to Google, where people may read it. Bakshi can make mistakes.") and longer in Menu, Brain; the words follow the brain in use. When Bakshi is worried about someone he asks how they are once a day, not in every answer.
- **v0.2.108** (2026-12-30, D-184): a PDF waits 20, 40 and 60 s when Google breaks off, not only when it says "busy". On the website a PDF that failed because the model did not answer no longer uses up one of the three.
- **v0.2.109** (2026-12-30, D-184): a PDF of a whole subject used only the first 90 pages, which was 3 of 31 files when they are slides. Typed pages now count by their letters (240,000), only scans by the page. A formula or revision sheet has each topic once.
- **v0.2.107** (2026-12-29, D-183): when Google breaks off in the middle it is asked again now, after 3 s and after 7 s more. If it stays too busy, the answer ends with "This answer is not complete", never with half a table that looks whole.
- **v0.2.106** (2026-12-29, D-183): "yes, start" under an overview was still taken for small talk, because the overview opens no file; Bakshi now knows a lesson has begun. Long table cells keep a readable width on a phone. "Let's start, you know what is done, so plan" gets the whole page too, also when one topic is noted as started.
- **v0.2.105** (2026-12-29, D-183): when Google says it is too busy (503/429) before an answer begins, the PC waits 2.7 s and asks once more, as the website already did.
- **v0.2.104** (2026-12-29, D-183): "yes, start" under an overview brought a question on something never taught; it now begins the lesson of that topic (`startsPlan`). The broken streams are Google's `UNAVAILABLE` in the middle of an answer (seen in the log); the second request brought the whole page.
- **v0.2.103** (2026-12-29, D-183): the plan under an overview ("How we go on", total, where to begin) is built from the two tables, so it can no longer begin with a covered topic. In Hindi and Bengali the model's own words stay.
- **v0.2.102** (2026-12-29, D-183): Google's stream sometimes closes in the middle of an answer without a finish reason; the half was then shown as the answer. It is now fetched once more in one piece (`generateInPieces`), and the log says `answer.broke` with the reason.
- **v0.2.101** (2026-12-29, D-183): the first full overview had 0 topics covered and every topic "Very high". `fairOverview` now builds both tables itself: what a class test of this term asked (by the date printed on it) counts as covered, with that reason beside it; "Very high" needs two final papers or 10 marks in one. A stream that closes without a finish reason counts as cut. v0.2.100 was shipped with one new test failing (the test was wrong, not the code); fixed here.
- **v0.2.99** (2026-12-29, D-183): "tomorrow is X: how many topics, how many done, where do I start?" got five broad areas and no count, while GPT gave a whole overview. Such a question (`asksOverview`) now gets one page: progress bar, covered, still to do in order, what the old papers tell, how to go on (`subjectPage`). He sees the titles of all slides of that subject, every old paper and the questions that came back (`StudyFiles.overview`). Counted in code (`fairOverview`): numbers, progress, total time, priority, and a paper that never mentions a topic is struck from "Asked in". Known limit: the question number itself is not checked.
- **v0.2.100** (2026-12-29, D-183): the first real overview broke off in its second sentence. Pages with study files now get 8,192 tokens instead of the usual limit (thinking counts too), a cut answer or one without its tables is written once more, and the log says `answer.cut` with the reason, never the text.
- **v0.2.98** (2026-12-29, D-182): the chat is "Dive", picked by the owner from five filmed looks. No box, no bubbles: the question is the title, a typed answer opens one depth after the other ("Go deeper", "Show it all"), the water darkens and the orb sinks a little. `depths()` in `lib/dive.ts` cuts an answer at its own headings, never inside a board or drawing; a spoken question and older answers stay whole. Search, Vault, Access, help and Clear are behind "Tools". The orb and the home screen are unchanged.
- **v0.2.97** (2026-12-29, D-181): the owner found the flat yellow buttons cheap-looking and picked "Heart light" from three looks: dark glass with a warm light inside, like the orb (`--lit`, `--lit-strong` in `Hud.module.css`; also the pop-up's Allow, the calendar and drawings). Look only. The website keeps its own gold until it defines `--lit`.
- **v0.2.96** (2026-12-28, D-180): a question with parts (i), (ii), (iii) is solved with all of them; an answer that leaves one out is written again (`partsLeft`).
- **v0.2.95** (2026-12-28, D-180), after "lets go to unit 1" got only question 1 while GPT made a plan: opening a unit (`opensUnit`, `unitPage`) now looks through the exercise sheet and the old papers and writes one page: a plan (kinds of questions, asked in which paper, priority, time), formulas, one solved question. Priority and total are worked out in code (`fairPlan`). "Next" leaves the next question to the student (`saysNext`). "unit one" is unit 1. "Unit 1 of dbms" without files no longer gets the sheet of the lesson before.
- **v0.2.94** (2026-12-28, D-179): a quote written with "> >" no longer shows a stray ">".
- **v0.2.93** (2026-12-28, D-179): "Q3: the median of the upper half, which is 11.5" (and 12.5 in a note behind it) is found by the quartile check too; before, only "Q3 = 11.5" was.
- **v0.2.92** (2026-12-28, D-179): the real model boxed "6 Σd₂" and then worked with d²; `squares()` corrects such a formula in code, on the PC and the website. r_s gets a small s, "6^th" is 6th.
- **v0.2.91** (2026-12-28, D-179): the first real lesson on v0.2.90 still showed the formula as plain text (typed answers were cleaned a second time in `replyStream`) and the question's table without lines (an old rule asked for spaces); both fixed, seen in the window.
- **v0.2.90** (2026-12-28, D-179), after a real test lesson had Q3 = 9 instead of 12.5 and the owner showed how a good explanation looks: (1) the quartile check gave up in silence when the five numbers stood in the same answer; it now checks them too; (2) the second try gets the whole right working (`quartileSteps`), and when it is wrong again, the right steps stand on top and the drawing is made from the values (`withRightSum`); (3) a typed topic is **one clean page** (`LAYOUT`): definition, formula in a box, every letter, then the tutorial's own question solved in steps with tables; (4) the chat window draws formulas on their own line (`plainWords`, `mathml`); a voice still gets plain words.
- **v0.2.89** (2026-12-28, D-177), from the owner's audit of the whole project: (1) **a long answer is asked for once**: a question that brings tools along was sent up to three times while Google was still writing, because only the whole answer counted as an answer (an answer of 4 to 7 s: 3 requests before, 1 now; it also used up the shared limit of 15 a minute); (2) **typed chats show the answer while it is written** (`onDraft`, `ReplyNews`): the first words after about a second instead of at the end; the checked answer then takes the draft's place; spoken answers wait for the checked one as before; (3) this page was 62 KB: older versions are in [STATUS-HISTORY.md](STATUS-HISTORY.md); (4) GitHub's check was red on every push looked at since 24 December and is green again: its temp folder has a shortened name that the file tools refuse on purpose, and its Windows reads a printed page a little differently. A red run now names the test.
- **Agent Room, no new version** (2026-12-27): **Ask both** (`tools/agent-room/debate.cjs`, `Ask Both.cmd`): Claude and Astra argue over one question and give one checked result; tried with two real questions.
- **v0.2.74** (2026-12-27, D-170), after he asked for question 3 and got it solved: (1) a question asked for comes alone, and an "answer" no longer brings the next question with it (`rushed`, one second try; in 239 real replies the old way did it about 16 times); moving on is the student's decision (teaching rules, now for everyone); (2) a topic is saved as done only on the student's own word; (3) the pages of their own notes lie next to the tutorial, so the class method is used (quartiles at (n + 1)/4); (4) Gemini answers that come in pieces no longer break a line in the middle of a sentence. The website has the same rules as starting rules a student can change. (5) Drawings (D-171, `core/drawing.ts`, `components/drawing`): box plots, bars, the bell curve, scatter plots with their line, and processes; built up step by step, the values can be pulled, all numbers are worked out in code. A drawing told in words, or an answer that corrects itself in the middle, is asked for again (`unclear`). The PC window shows bold text, lists and quotes instead of their signs. (6) A lesson by voice is a talk (D-172, `TALK`, `readsLikeAPage`, `talkAndShow` in `core/studyLesson.ts`): one idea in 40 to 100 words is said; question, formula and steps stand on the screen (```show) and are not read. "You can read the rest on screen" is gone: past 1200 characters he offers to go on, and "go on" begins where the voice stopped. (7) PDFs (D-173, `chaptersIn` in `core/studyPapers.ts`): a formula sheet whose chapters had ordinary headings was thrown away ("Nothing useful came back"); every usual form is read now, and an empty answer is asked for once more. (8) Found with the real model after v0.2.74 went live (D-174, v0.2.75): a sheet from the paperclip opens in a new chat by the subject on its first page, a made-up question under the name of slides is caught, PDF headings lost the file name, a formula that is only a picture on a slide is written with a note; a quartile that does not follow (n + 1)/4 is worked out by the app and sent back; a real question with its working below is no longer called made up; a box plot is drawn from the question's values, so outliers get their dot (v0.2.77). (9) From a real lesson on the website (D-175): a named sheet that is not among the files is said to be missing instead of an empty question from another unit; Tutorial-5 and -6 are only on the owner's PC until he shares them (shared as text on 2026-12-27, with both model papers). The quartile check also uses values from the messages before, and no longer calls "Q1 = 14.5 and Q3 = 27" in one sentence wrong (v0.2.79). (10) "Is this important, is it asked?" in a lesson (D-176): all old papers of that subject are opened with the question (`papersOn`, `whatMatters`), and the answer is a table: what, how important, when to write it, which paper and question asked it (v0.2.88; on the study website since 2026-12-27 23:14). Known: a cell can still name a paper wrongly or miss one.
- **v0.2.73** (2026-12-27, D-169), after a lesson on Range jumped to Covariance: (1) the open exercise sheet follows the file he cites, not the unit number he wrote above it (`StudyFiles.lesson`); (2) a question quoted below the board is checked too, and so are lists of whole numbers (`inventedQuestion`); replayed over 224 real replies: 3 more made-up questions found, no false alarm; (3) after more than 45 minutes "next", "questions" or an answer opens the lesson again when his last replies worked from a file, so "next" skips no song (`resumeLesson`); (4) "done" finishes one question, not the topic (an instruction to the model, not enforced by code).
- **v0.2.72** (2026-12-26, D-168): "Forget the rule about …" is found in code (`rulesToForget`), because the real model went on with the lesson instead; then the two warnings as before.
- **v0.2.71** (2026-12-26, D-168): while a change waits for the two yeses, sentences like "Done, I have removed it" are cut from the answer (`withoutClaims`). Tried with the real model: warning, last check, "no", and the saved file stayed the same.
- **v0.2.70** (2026-12-26, D-168), after Bakshi said "Rule saved" twice in a lesson and had saved nothing: (1) a sentence that asks to remember something is saved by the code when the model did not do it, and the reply shows it ("Remembered for every lesson: …"); (2) before a saved rule, exam, topic, subject or mark is deleted or replaced, he warns twice and waits for two plain yeses; anything else changes nothing. The forget buttons ask twice too. `core/remember.ts`, shared with the website; `StudyPlan.loses()`. The warnings are in English only. Tried with a pretend model, not with the real one.
- **v0.2.69** (2026-12-26, D-167), after "make the web version and my PC the same": **Menu, Calendar** on the PC, the website's 3D calendar (`components/calendar`, `lib/calendarScene.ts`, shared by both). The days come from the saved exams and topics without a model (`StudyPlan.calendar()`, `core/dayPlan.ts`); a topic said not to come takes no day. "Start with this" only writes the question into the message box. Free days and hours a day are asked only on the website. Sums with bold numbers or two divisions are read too (`core/sums.ts`).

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
- V3 free parts measured 2026-12-18, none worth shipping (0.5 s answer,
  shorter first phrase, Whisper beam 1: each saves ≤ 0.1 s or hears worse).
  The 3.3 s reply is 0.9 s hearing + 1.4 s Gemini + 0.85 s voice. The
  speculative Gemini start would save ~0 s (the words are only ready 0.22 s
  after the end of turn), so it was not built. The 1.4 s words → Gemini is
  ~1.2 s Gemini itself plus ~0.1 s connection: only a faster model (owner's
  choice) would cut it.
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
- `npm run test:node` can crash whole test files with "VirtualAlloc failed"
  when the PC is low on RAM; rerun those files with `--test-concurrency=1`.
- DeepSeek worked in `D:\bakshi\Ai-Assistant` instead of its own clone; it
  should use `D:\bakshi\Bakshi-DeepSeek`. Its sandbox can't run
  `test:launcher` (Start-Process denied) and needs `--test-concurrency=2`
  for `test:node` when RAM is low.

## Owner decisions waiting

- **Private alpha for college friends (asked 2026-12-24).** Proposal: an
  invite-only website for studying (chat, files, PDFs, search, history), adults
  only, with the Windows app as an optional extra later. `student-web/` already has the
  tutor, codes, daily limit and off switch; login, saved history, files and PDFs are
  missing. The PDF engine can be reused; reading scans and printing need a
  Linux version (both use Windows today). Never host it on the owner's PC. Cost sums: `founder/alpha-cost.mjs`
  (private). Waiting for the owner's yes and the accounts.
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
