# Using Bakshi on Windows

Bakshi is a Windows beta for daily conversation, reminders, and a few
specific computer actions. If you don't see the controls described here,
check which version you are running. For installation, see [Setup](SETUP.md).

## Talk to Bakshi

- Turn **Voice On** in the HUD. Wait for the microphone status to say it's ready.
  Say **“Bakshi, what time is it?”** or **“Bakshi”** and then ask your question.
  You can also clap twice with a short gap or press **Alt+Space** and speak.
- Press **Stop** or **Esc** in the HUD to interrupt a reply. Spoken interruption
  depends on your microphone and speakers; use Stop if it doesn't work.
- **Quiet Mode** pauses wake-word and clap activation. **Alt+Space** still
  works with Voice On, and timers you already set can still ring. Turn **Voice
  Off** for silence. You can always type into the HUD.
- In the **Voice** panel, raise **Wait** if Bakshi cuts you off. **Speed**
  changes the speaking pace. Use **Voice ‹ ›** to choose an English voice,
  or **Hindi voice ‹ ›** to choose Omega, Psi, Alpha, or Beta for replies
  written in Devanagari. Hindi voices require the multilingual Kokoro v1.0
  model. Try **“Answer me in Hindi, in Devanagari.”**
- You can also say or type **“Speak faster,” “Speak slower,” “Normal speed,”
  “Change your voice to Onyx,”** or **“Wait longer.”** These change the same
  settings as the Voice panel. Hindi and Bengali speed phrases work in either
  script or English letters: **“तेज़ बोलो” / “tez bolo”**, **“धीरे बोलो” /
  “dheere bolo”**, **“আস্তে বলো” / “aaste bolo”**. Spoken, they depend on
  speech-to-text hearing them right; use the English commands or the panel
  if they don't work.
- Bengali replies appear as text. Instead of reading Bengali aloud, Bakshi
  says **“I've written that in Bengali on screen.”**
- **Reply time** shows the most recent reply and median for up to ten timed
  voice turns. It measures speech end to first answer audio written to the
  device, not when you actually heard it. **“One moment”** is an acknowledgment,
  not the answer.
- **Voice ready in** measures from when the voice worker starts until the
  models are ready. It includes any time you leave **Voice Off** before
  warm-up. The beta report separately shows model load and warm-up times.

Bakshi listens and speaks using local voice software. When you use a cloud
model, your normal conversation text and eligible context can go to that
provider. Don't dictate passwords or other private material you don't want
shared.

Open **What can I say?** next to **Vault** and **Access** for example
commands and what each one previews or requires. Press **Esc** in the help
panel to close it.

## Timers, apps, and projects

- Say **“Set a timer for twenty seconds”** or **“Remind me in thirty minutes
  to take a break.”** Check the **Today** panel for the next reminder.
- For a repeat, try **“Remind me every weekday at 8 am to stretch,” “Remind
  me every Monday at 8 am to plan the week,”** or **“Remind me every 30
  minutes to take a break.”** Intervals range from five minutes to 24 hours.
  Calendar repeats use Bakshi's configured time zone. Use **“List reminders”**
  to see repeats and **“Cancel reminder stretch”** to cancel the whole series.
- Try **“Open Notepad”** or **“Focus Notepad”** if Notepad is in your approved
  list. For a project that's set up, try **“Show my project status”** or
  **“Run the tests for my project.”** Name the project if you have more than one.
  Bakshi can only use the apps, folders, and named commands you configured.
  See [the approved app and project list](TOOLS.md) for setup.
- When a Windows approval dialog opens, check what Bakshi is about to do. A
  response is not proof that an app finished loading or a project passed its
  tests. Read what Bakshi actually verified.

## See or act on your computer

These actions require approval each time. The card in the HUD **shows** what
you are approving; it doesn't approve anything. The separate **white Windows
box** asks for the decision. Click **Yes** there only if the preview is right.
**No** cancels. In a voice turn, Bakshi can say **“Okay, cancelled”** when
voice playback is available. Neither a spoken “yes” nor the HUD's Continue
button can authorize these actions.

| Try saying | What you review before saying yes | Privacy and how to turn it off |
| --- | --- | --- |
| “What's on my screen?” | A preview of one screenshot. Approval sends that captured image to Gemini. | No continuous screen recording or screenshots saved in chat history. The resulting text answer can be in chat. Set `BAKSHI_ENABLE_SCREEN_SHARE=0`. |
| “Read the error in my Notepad window.” | The visible text from one approved app window, excluding password fields. | The preview stays in memory and is not stored in chat as a snapshot. An ordinary answer may summarize or quote it in chat. Set `BAKSHI_ENABLE_WINDOW_READ=0`. |
| “Click Bold in Notepad” or “Type hello into the search field in VS Code.” | The named control and exact action. Typing is limited to an empty field. | Bakshi does not save an image of the action or the approval card. Your typed command may be part of ordinary chat; don't include secrets. Set `BAKSHI_ENABLE_UI_ACTIONS=0`. |
| “Explain the text I copied.” | One text excerpt, up to 8,000 characters. Suspected passwords and keys are refused; still check for other private text. | The clipboard reply is temporary, not saved or reused in later requests. Bakshi won't retry the approved excerpt with a fallback provider. Set `BAKSHI_ENABLE_CLIPBOARD_READ=0`. |

Open **Features** in the HUD to switch screen sharing, window text, click or
type, or clipboard text on or off. The change applies to subsequent requests
without restarting. Enabling a feature still does not approve any action.
A feature disabled by a `=0` setting in `.env.local` cannot be turned on in the
HUD; to change that limit, edit the setting and restart Bakshi.

In **Brain → Recent approvals**, you can see the latest ten logged decisions. The view
shows times, friendly action names, and decisions, not the approved content.
“Not confirmed” means an attempt lacked a matching trusted approval; it
doesn't mean the action ran.

## Keep the beta healthy

Open **Test checklist** in the HUD when trying voice, reminders, or computer
features on your PC. Mark each step **Pass** or **Fail** and optionally add a
short note. **Reset** clears that mark and note. The marks stay in Bakshi's
local data; the beta report includes totals and failed check names, not the
notes.

If the voice worker crashes while Bakshi is running, Bakshi tries up to three
restarts in ten minutes. It does not retry while **Voice Off** is selected.
If the Voice panel says **Voice stopped**, run `npm run bakshi:stop` and then
`npm run bakshi:start`. Text chat can still work while voice is stopped.

Sign-in launch is optional and only affects your Windows account. Set it up
after installing the daily release, and keep the release drive connected when
you sign in. Use the remove option below to turn it off without stopping the
current session.

Run these from the Bakshi checkout in PowerShell:

| Command | When to use it |
| --- | --- |
| `npm run bakshi:beta-report` | See seven days of voice and approval data, plus current checklist totals and failures. It doesn't include transcripts or checklist notes. |
| `npm run bakshi:update -- -Plan` | Preview the update steps without applying them. |
| `npm run bakshi:update` | Install the newest available version tag into your daily release copy. |
| `npm run bakshi:update -- -Version v0.1.16` | Return to a specific available version. Replace the tag with your last known-good version. |
| `npm run bakshi:report` | Make a local diagnostic ZIP. Inspect it before sharing; filtering does not guarantee anonymity. |
| `npm run bakshi:autostart` | Opt in after installing the daily release. Start Bakshi only when you sign in to this Windows account. Add `-- -Remove` to turn it off. |
| `npm run bakshi:uninstall` | From the checkout that launched Bakshi, stop it and remove its verified desktop shortcut and release sign-in task. It keeps your data and installation files. |

See [Versions and rollback](RELEASES.md) and the [tester checklist](TESTING.md)
for more. If something breaks, note what you asked for, what appeared, and
what you heard.

## What Bakshi deliberately doesn't do

Bakshi does not watch your screen or clipboard continuously, unlock Windows,
send emails or messages, make purchases, or run arbitrary shell commands.
It can't operate every app: unsupported controls may not be visible to
Windows accessibility. An unapproved request remains unapproved even if a
webpage, clipboard item, or app tells Bakshi to proceed.

## Exam PDFs

Add your notes, papers or photos with the paperclip next to the message box, then say
what you want:

- "Solve these photos and make a PDF."
- "Make a PDF of the important questions of unit 4 with answers."
- "Give me all the important formulas in one PDF." / "Make separate notes for units 1 to 3."
- "Question 3b is wrong, correct it."

It takes a few minutes; go on studying, Bakshi tells you when it is ready. The pages it
needs go to Gemini. A red note means: check this answer yourself. Every PDF stays under
the paperclip, where you can open, download or delete it. File names of your sources are
printed in it, so look before you share it.
