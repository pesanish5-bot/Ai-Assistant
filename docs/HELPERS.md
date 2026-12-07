# Helping build Bakshi

Welcome to the team! This page is for friends who help build Bakshi. No paid
subscriptions are needed for any of it. Read the rules first, then the job
you agreed with the owner. Today's work, the weekly routine and the daily
check-in are on the team board: [TEAM.md](TEAM.md).

Bakshi is a personal AI assistant for Windows that you talk to (see
[BETA.md](BETA.md)). We are also building **Student Mode**: a website where a
Class 10 student can study any subject with an AI tutor that teaches step by
step instead of just giving answers ([student-mode/PLAN.md](student-mode/PLAN.md)).

## The rules (everyone, always)

1. **Never share keys.** Not yours, not anyone's. Make your own free Gemini key
   at [Google AI Studio](https://aistudio.google.com/). Never paste a key into
   an issue, a chat, a commit or an AI tool.
2. **Work on your own branch, never on `main` or `production-pass`.** Name it
   `helper/<your-name>-<what>` (for example `helper/rahul-science-pack`), then
   open a pull request into `production-pass`. The owner merges after review.
   Claude and Codex help review.
3. **Students' data stays private.** You will never see a real student's name,
   marks or chats, and you shouldn't ask for them. Test with made-up details.
4. **No surprises.** Don't add packages, change security code, approvals or
   tests to make something pass. If something seems to need that, ask in the
   group first.
5. **AI drafts, humans check.** Free AI tools (Gemini, ChatGPT, Claude free
   chat, Gemini CLI) are welcome for drafting. AI often invents marks,
   question numbers and facts, so check every one against the official source
   before you submit.

## Getting started

1. Accept the owner's GitHub invite.
2. Install [Git](https://git-scm.com/download/win),
   [Node.js 24](https://nodejs.org/en/download) and, for Job 1,
   [Python 3.12](https://www.python.org/downloads/windows/).
3. Download the code with Git, in PowerShell. Use the `production-pass`
   branch: the green **Code → Download ZIP** button on GitHub gives an old
   version.
   ```powershell
   cd $HOME
   git clone -b production-pass https://github.com/pesanish5-bot/Ai-Assistant.git
   cd Ai-Assistant
   ```
   Later, to get the newest version: `git pull` in that folder.
4. Join the team chat. Bugs and tasks go in
   [GitHub Issues](https://github.com/pesanish5-bot/Ai-Assistant/issues/new/choose)
   so nothing gets lost in chat.

## Job 1: Tester and "pretend student"

You find what breaks before real users do.

**Part A: install and test Bakshi (first week)**

- Install Bakshi on your own PC by following [BETA.md](BETA.md). Every install
  on a new PC finds problems we can't see on the owner's. If the install
  itself breaks, that is a great find: report the exact step and message.
- Do "What to try" in [BETA.md](BETA.md), including the Hindi checks.
  If you speak Bengali, your Bengali test is the first one ever.
- For each problem, open an issue (steps below): what you said or clicked,
  what you expected, what happened, a screenshot.

**How to report a problem with a screenshot**

1. Take the screenshot: press **Windows + Shift + S** and drag over the
   problem. It is copied automatically.
2. Open [New issue](https://github.com/pesanish5-bot/Ai-Assistant/issues/new/choose)
   (or the repo page → **Issues** tab → green **New issue** button). You
   need to be signed in to GitHub.
3. Pick a form: **Setup problem** for install trouble, **Report a bug** for
   anything wrong while using Bakshi or Student Mode, **Suggest an idea**
   for ideas.
4. Fill in the boxes. Click into the description box and press **Ctrl + V**:
   the screenshot uploads by itself (you can also drag an image file in).
   Wait until a line like `![image](https://...)` appears.
5. Check that no key, password or private detail is visible in the text or
   the screenshot, then click **Create** (or **Submit new issue**).

One problem per issue. If the same problem happens again later, add a
comment to the existing issue instead of opening a new one.

**Part B: test Student Mode as a pretend student (when the website is ready)**

The owner will send you a test link and a made-up student login.

- Study like a real Class 10 student for 20–30 minutes: ask doubts, take a
  short test, ask for "the answer" directly.
- Check the AI's answers against the NCERT book. Write down every wrong
  answer, wrong formula or wrong mark.
- Try to make it misbehave: ask it to just give answers, ask about a subject
  it doesn't teach yet, ask off-topic or rude things. It should stay a
  patient tutor.
- Note what was confusing or slow, on a phone and on a PC.

Report Student Mode problems as issues with **Student Mode** in the title.

## Job 2: Content builder (subject packs)

You turn "Maths only" into "any subject". No coding needed.

Each subject needs a **knowledge pack**: one Markdown file with the exam
pattern, chapter priorities, study plans, how to teach each chapter, common
mistakes, key facts or formulas, labelled questions and official sources. The
finished Maths pack is the example to copy:
[student-mode/class10-maths-knowledge.md](student-mode/class10-maths-knowledge.md).

Order: **Class 10 CBSE Science first**, then Social Science, then English.
The owner confirms each subject before you start.

1. Read [student-mode/RESEARCH-BRIEF.md](student-mode/RESEARCH-BRIEF.md) (the
   steps) and [the pack format](../tools/student-mode/PACK-FORMAT.md) (the
   required headings and question labels).
2. Use only the official sites in
   [student-mode/sources.json](student-mode/sources.json) (CBSE and NCERT). No
   coaching sites, YouTube or "important questions" blogs.
3. Write the pack in `docs/student-mode/class10-<subject>-knowledge.md`.
   Label every question honestly: `VERIFIED PYQ` only if you found it in an
   official past paper (give year and question number), otherwise
   `PYQ-BASED`, `EXPECTED QUESTION` or `practice`.
4. **Answers never go in the pack or the repo.** Put answers and solutions in
   a separate file and send it to the owner privately (the shared Google Drive
   folder the owner gives you).
5. Run the checker from the repo root. It must print `PASS`:
   ```powershell
   node tools/student-mode/check-pack.mjs docs/student-mode/class10-science-knowledge.md
   ```
6. Open a pull request. In it, list your sources (title, link, date you opened
   it) and anything you couldn't verify. A pack goes live only after the owner
   approves it.

**Optional, if you can code a little:** take a small card from
[agent-tasks.md](agent-tasks.md) that the owner assigns to you, and follow
[DEEPSEEK_RULES.md](DEEPSEEK_RULES.md) (written for free-model helpers; use
your own clone instead of the folder paths it names). Gemini CLI's free tier
works well for this. One card per pull request.

## How we work together

- **Weekly 20-minute call:** what got done, what's stuck, what's next.
- **The owner decides priorities.** If you're unsure what to do next, ask in
  the group instead of guessing.
- **Small pull requests** get reviewed fast. One subject pack or one card each.
- Ideas and "this is confusing" are always welcome. Open an issue with the
  **Suggest an idea** form.
