# Using Ultron on Windows

Ultron is a Windows beta for daily conversation, reminders, and a few
specific computer actions. This guide describes the beta that includes **Hindi
voice** and **Recent approvals**. If you don't see those controls, check which
version you are running. For installation, see [Setup](SETUP.md).

## Talk to Ultron

- Turn **Voice On** in the HUD. Wait for the microphone status to say it's ready.
  Say **“Ultron, what time is it?”** or **“Ultron”** and then ask your question.
  You can also clap twice with a short gap or press **Alt+Space** and speak.
- Press **Stop** or **Esc** in the HUD to interrupt a reply. Spoken interruption
  depends on your microphone and speakers; use Stop if it doesn't work.
- **Quiet Mode** pauses wake-word and clap activation. **Alt+Space** still
  works with Voice On, and timers you already set can still ring. Turn **Voice
  Off** for silence. You can always type into the HUD.
- In the **Voice** panel, raise **Wait** if Ultron cuts you off. **Speed**
  changes the speaking pace. Use **Voice ‹ ›** to choose an English voice,
  or **Hindi voice ‹ ›** to choose Omega, Psi, Alpha, or Beta for replies
  written in Devanagari. Hindi voices require the multilingual Kokoro v1.0
  model. Try **“Answer me in Hindi, in Devanagari.”**
- **Reply time** shows the most recent reply and median for up to ten timed
  voice turns. It measures speech end to first answer audio written to the
  device, not when you actually heard it. **“One moment”** is an acknowledgment,
  not the answer.

Ultron listens and speaks using local voice software. When you use a cloud
model, your normal conversation text and eligible context can go to that
provider. Don't dictate passwords or other private material you don't want
shared.

## Timers, apps, and projects

- Say **“Set a timer for twenty seconds”** or **“Remind me in thirty minutes
  to take a break.”** Check the **Today** panel for the next reminder.
- Try **“Open Notepad”** or **“Focus Notepad”** if Notepad is in your approved
  list. For a project that's set up, try **“Show my project status”** or
  **“Run the tests for my project.”** Name the project if you have more than one.
  Ultron can only use the apps, folders, and named commands you configured.
  See [the approved app and project list](TOOLS.md) for setup.
- When a Windows approval dialog opens, check what Ultron is about to do. A
  response is not proof that an app finished loading or a project passed its
  tests. Read what Ultron actually verified.

## See or act on your computer

These actions require approval each time. Look at the card, then click **Yes**
in the Windows dialog only if it's right. **No** cancels; a spoken “yes” and
the HUD's Continue button alone cannot authorize these actions.

| Try saying | What you review before saying yes | Privacy and how to turn it off |
| --- | --- | --- |
| “What's on my screen?” | A preview of one screenshot. Approval sends that captured image to Gemini. | No continuous screen recording or screenshots saved in chat history. The resulting text answer can be in chat. Set `ULTRON_ENABLE_SCREEN_SHARE=0`. |
| “Read the error in my Notepad window.” | The visible text from one approved app window, excluding password fields. | The preview stays in memory and is not stored in chat as a snapshot. An ordinary answer may summarize or quote it in chat. Set `ULTRON_ENABLE_WINDOW_READ=0`. |
| “Click Bold in Notepad” or “Type hello into the search field in VS Code.” | The named control and exact action. Typing is limited to an empty field. | Ultron does not save an image of the action or the approval card. Your typed command may be part of ordinary chat; don't include secrets. Set `ULTRON_ENABLE_UI_ACTIONS=0`. |
| “Explain the text I copied.” | One text excerpt, up to 8,000 characters. Suspected passwords and keys are refused; still check for other private text. | The clipboard reply is temporary, not saved or reused in later requests. Ultron won't retry the approved excerpt with a fallback provider. Set `ULTRON_ENABLE_CLIPBOARD_READ=0`. |

Set the switches in your local `.env.local`, then restart Ultron. In **Brain →
Recent approvals**, you can see the latest ten logged decisions. The view
shows times, friendly action names, and decisions, not the approved content.
“Not confirmed” means an attempt lacked a matching trusted approval; it
doesn't mean the action ran.

## Keep the beta healthy

Run these from the Ultron checkout in PowerShell:

| Command | When to use it |
| --- | --- |
| `npm run ultron:beta-report` | See the last seven days in numbers: voice turns, sessions, reply times, filler timing, and approval counts. It does not include transcripts. |
| `npm run ultron:update -- -Plan` | Preview the update steps without applying them. |
| `npm run ultron:update` | Install the newest available version tag into your daily release copy. |
| `npm run ultron:update -- -Version v0.1.16` | Return to a specific available version. Replace the tag with your last known-good version. |
| `npm run ultron:report` | Make a local diagnostic ZIP. Inspect it before sharing; filtering does not guarantee anonymity. |
| `npm run ultron:autostart` | Opt in after installing the daily release. Start Ultron only when you sign in to this Windows account. Add `-- -Remove` to turn it off. |
| `npm run ultron:uninstall` | From the checkout that launched Ultron, stop it and remove its verified desktop shortcut and release sign-in task. It keeps your data and installation files. |

See [Versions and rollback](RELEASES.md) and the [tester checklist](TESTING.md)
for more. If something breaks, note what you asked for, what appeared, and
what you heard.

## What Ultron deliberately doesn't do

Ultron does not watch your screen or clipboard continuously, unlock Windows,
send emails or messages, make purchases, or run arbitrary shell commands.
It can't operate every app: unsupported controls may not be visible to
Windows accessibility. An unapproved request remains unapproved even if a
webpage, clipboard item, or app tells Ultron to proceed.
