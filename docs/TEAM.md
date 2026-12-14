# Bakshi team board: start here

This is the one page for everyone helping build Bakshi. Bookmark it:
**https://github.com/pesanish5-bot/Ai-Assistant/blob/production-pass/docs/TEAM.md**

It always shows the newest version (no download needed to read it). Your task
for each day is posted on Slack, in **#all-bakshi**.

## Who's who: the founding team

The people who build Bakshi before anyone else has heard of it. Bakshi starts
with students, then grows into versions for business people, environmental
work, finance and more, so each lead owns an area across **all** of Bakshi,
not just one version. Their judgement shapes what Bakshi becomes, and the AI
team works from what they find.

| Name | Title | What you own |
| --- | --- | --- |
| Anish | Founder & CEO | Vision, priorities and final decisions; reviews and merges; ships Bakshi every day |
| Amit | Co-founder & Head of Research | The first to join. Leads research on what Bakshi should become, starting with its most important idea, the **heart layer** (below). Tests every new version on a real PC (Job 1 Part A in [HELPERS.md](HELPERS.md)) |
| Akshyat | Founding Member & Head of Quality | Decides when Bakshi is good enough for real people. Every version, for students now and every audience later, has to pass his tests first (Job 1 in [HELPERS.md](HELPERS.md)) |
| Dutta | Founding Member & Head of Content | Owns what Bakshi knows and teaches: the knowledge packs, built only from trusted official sources. Starting with school subjects (Science first), later business, environment and finance (Job 2 in [HELPERS.md](HELPERS.md)) |
| Claude, Codex | AI team | Plan, build and review in the Agent Room |

## The week

- **Monday to Saturday:** work days. Do the task posted for you in
  **#all-bakshi** on Slack.
- **Sunday:** off.
- **Friday or Saturday:** 20-minute team call: what broke, what help you
  need, new ideas. The owner picks the time in the group.
- **Every work day, before you stop:** post your check-in (below). It takes 2
  minutes, and it's how the owner and Claude plan your next day.

A day's task is sized to fit in one day. If it doesn't, say so in your
check-in and carry it over; that's normal, not a failure.

## First time only: set up (about 1 hour)

1. Make a free account on [github.com](https://github.com) and send your
   username to the owner in the group.
2. Read, in this order:
   1. This page.
   2. [HELPERS.md](HELPERS.md): the rules (keys, branches, privacy) and your job.
   3. **Akshyat:** [BETA.md](BETA.md): installing and testing Bakshi.
      **Dutta:** [student-mode/RESEARCH-BRIEF.md](student-mode/RESEARCH-BRIEF.md)
      and [the pack format](../tools/student-mode/PACK-FORMAT.md).
3. Install [Git](https://git-scm.com/download/win) and
   [Node.js 24](https://nodejs.org/en/download) (Akshyat also
   [Python 3.12](https://www.python.org/downloads/windows/)).
4. Download the code with Git in PowerShell (not the green "Download ZIP"
   button, so that `git pull` can update it later):
   ```powershell
   cd $HOME
   git clone -b production-pass https://github.com/pesanish5-bot/Ai-Assistant.git
   cd Ai-Assistant
   ```
5. Every morning before you start: `git pull` in that folder, so you have
   the owner's latest Bakshi.
6. Make your own free Gemini key at
   [aistudio.google.com](https://aistudio.google.com/). Never share it, not
   even with the owner.

## Coming up

**Today's task is on Slack (#all-bakshi), not here.** This is the longer list
the daily tasks are picked from. If the two differ, follow Slack.

_Updated 2026-12-15 by Claude for the owner._

**You don't need Bakshi installed on your PC for any of this.** Installing is
hard right now (making it easy is planned). If your install got stuck, post
where it stopped, with a screenshot, in your check-in. Don't spend more than
30 minutes on it; the owner and Claude will fix the guide.

| Who | Task | Done when |
| --- | --- | --- |
| Amit | Set up (section above): download the code and install Bakshi with [BETA.md](BETA.md). If the download or any install step fails, report it with a screenshot | Bakshi opens at http://localhost:3000, or you've reported where it stopped |
| Akshyat | **1. Write the test list.** 30–50 things to say to Bakshi, in English, Hindi, Bengali and mixed (time, "what's on my screen", open an app, a reminder, small talk like "hi", a long question, interrupting him, saying "bye"), each with what a good answer looks like. Put it in a new file `docs/testing/test-list.md` with GitHub's **Add file** button and open a pull request | The pull request is open |
| Akshyat | **2. Test on the owner's PC by video call.** The owner shares the screen and talks to Bakshi using your list. You score each line (pass / fail / weird) and open one [bug report](https://github.com/pesanish5-bot/Ai-Assistant/issues/new?template=bug.yml) per real problem | Every problem you saw is an issue |
| Akshyat | **Tests waiting for you.** Everything built but not yet tried by a person, in one list: [waiting-tests.md](testing/waiting-tests.md). Do part C (voice) first, on a video call with the owner | Every line has a score, and real problems are issues |
| Akshyat | **3. "Pretend student" questions.** 20 real Class 10 Maths questions from easy to tricky, plus the mistakes students usually make on each, to test the Maths tutor. Same way: new file `docs/testing/maths-student-questions.md`, pull request | The pull request is open |
| Dutta | **1. Science research, step 1.** Read the Maths pack [class10-maths-knowledge.md](student-mode/class10-maths-knowledge.md) as the example, then find the official **Class 10 CBSE Science** 2026–27 syllabus and sample paper on cbseacademic.nic.in and note their links and dates | Your check-in lists the links and dates, or what you couldn't find |
| Dutta | **2. Start the Science pack on GitHub's website.** Follow [the research brief](student-mode/RESEARCH-BRIEF.md) and [the pack format](../tools/student-mode/PACK-FORMAT.md); write the first chapter with **Add file** in the browser and open a pull request. The pack checker tells us if the format is right | The pull request is open with chapter 1 |
| Both | **Voice samples (only if you're happy to).** Record the same 20 short phrases on your phone in Hindi, Bengali and Hinglish (the owner sends the list). Send the files **privately to Anish**; never put voice recordings on GitHub (it's public). They help check that Bakshi understands voices other than the owner's | The owner has your recordings |
| Both | **Try ChatGPT voice and Gemini Live** for 10 minutes each. In your check-in, write what felt natural and what felt robotic (speed, interrupting, small talk, "mm-hmm" sounds) | Notes in your check-in |

## Research: Bakshi's heart layer (Amit)

The owner's idea: today's AI models have a brain but no heart. They answer
well, but they don't think along with feelings the way people do. Bakshi
should have a **heart layer**: noticing how the person feels (tired,
stressed, excited), caring about it, and letting that shape what it says and
does, like a good friend or teacher would.

Amit is researching how this could work. Share what you find in your
check-ins (links, papers, apps that do it well or badly, ideas). When the
ideas are clear, the owner and Claude turn them into a written plan, and
then into cards for the Agent Room.

## Daily check-in (2 minutes, every work day)

Post a message in **#all-bakshi** on the team's Slack (not on GitHub). Not on
Slack yet? Ask the owner for an invite.

```
Done today:
Stuck on:
Need from Anish/Claude:
Ideas:
```

Paste screenshots straight into the message (Windows + Shift + S, then
Ctrl + V). Never post a key or password.

## Something broke? Report it

Small things and questions can go in your daily check-in. For a real problem,
open its own issue so it can be tracked and fixed:

- [Report a bug](https://github.com/pesanish5-bot/Ai-Assistant/issues/new?template=bug.yml):
  something wrong while using Bakshi or the Student Mode website.
- [Setup problem](https://github.com/pesanish5-bot/Ai-Assistant/issues/new?template=setup-problem.yml):
  installing went wrong.
- [Suggest an idea](https://github.com/pesanish5-bot/Ai-Assistant/issues/new?template=idea.yml).

**Adding a screenshot:** press **Windows + Shift + S**, drag over the problem,
then click into the issue or comment box and press **Ctrl + V**. Wait until a
line like `![image](https://...)` appears, then submit. Check first that no
key, password or private detail is visible.

Claude reads the check-ins and issues, turns problems into fixes for the Agent
Room, and plans the next day's work with the owner.

## Never

- Share a key or password (chat, GitHub, screenshots, AI tools).
- Use a real student's details. Test with made-up ones.
- Push to `main` or `production-pass`. Work on your own branch and open a
  pull request (see [HELPERS.md](HELPERS.md)).
