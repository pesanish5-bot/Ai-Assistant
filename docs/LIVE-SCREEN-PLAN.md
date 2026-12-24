# Live screen: plan

2026-12-24. Asked for by the owner. **Steps 1 (v0.2.47, D-148) and 2 (v0.2.48, D-149) are built; step 3 is not.**
Built differently from the plan: no text recognition on the PC, because standing still is
signal enough; and the Watching sign is its own small window, not part of the pop-out. The owner's
example: he goes to make breakfast while Claude works, and Bakshi watches the
screen, tells him when it is finished and sums up what happened.

## What it does

1. **Watch and tell me** (first). "Watch this and tell me when it's done."
   Works for Claude, a download, an export, a video render. Bakshi says when it
   is finished, when it failed, or when it waits for a click, with a short summary.
2. **Look with me** (second). Bakshi stays able to see while you talk: "what does
   this error mean?", "explain this question". Each question uses a fresh picture.

## How it works

| Part | How | Leaves the PC? |
| --- | --- | --- |
| Eye | A small program takes a picture of the chosen window about every 2 s and compares it with the last one | No |
| Reading | Windows' own text recognition, already used for scanned notes | No |
| Judge | When the window has been still for a while, or its text says something like "done", "failed" or "allow", one picture goes to Gemini: finished, failed, waiting for you, or still busy? | Yes, that one picture |
| Telling | Spoken like a reminder, plus the pop-out; the summary waits in the chat | No |

- A still picture is not proof of "finished": Gemini must say so from what it
  shows, otherwise Bakshi keeps watching or says "it stopped, I'm not sure why".
- The summary covers what was on the screen while he watched. To say what Claude
  did, he reads the last page shown, not Claude's private logs.
- Not chosen: sending live video to Google's Live API. About $0.015 a minute for
  pictures (about $0.90 an hour) on `gemini-live-1`, plus sound, and it would talk with
  Google's voice model instead of Bakshi's own brain.

## Cost

One picture is about 1,120 tokens at the default quality. At $0.30 per million
input tokens for `gemini-3.5-flash-lite` that is about $0.0003, so roughly 3,000
pictures for $1. The usual watch needs a few pictures. Limit: 30 per watch, then he
asks. (The $0.30 is from a summary of Google's price page; check before building.)

## Safety

- You choose **one window** (or the whole screen) and click **Start watching** once
  per watch. Today's rule is "one screenshot, never continuous", so this is a new
  rule that needs the owner's yes.
- A clear "Watching" sign in the pop-out the whole time, with **Stop**. "Stop
  watching", locking the PC or 2 hours also ends it.
- He only looks. He never clicks or types because of something on the screen, and
  text on the screen is never an order.
- Pictures stay in memory and are thrown away; the log keeps only times and the
  window's app.
- Nothing is sent while a password box is in focus, or from a window you did not choose.
- **Google's free tier may use what is sent to improve its products**; the paid tier
  does not. So on a free key, never share marks, mail or bank pages.

## Limits

- A minimised or fully covered window cannot be seen (tested: a covered Edge window stops
  drawing and gives an old picture). A small visible strip is enough.
- He cannot see a locked or sleeping PC. While watching, the PC is kept awake.
- If you are out of the room you hear him only if the speaker is loud enough. A
  message on the phone is a later step.

## Steps

| Step | What | Done when |
| --- | --- | --- |
| 0 | He uses the one-picture screen tool he already has. On 24 Dec he was asked "Can you see my screen right now?", had the tool, and said he had none | 10 ways of asking in 3 languages all work |
| 1 | Watch and tell me, for one window | A Claude task, a download and a failed job are each reported correctly, 9 of 10 times |
| 2 | Look with me during a talk | Five questions in a row about a changing screen, answered from the right picture |
| 3 | A message on the phone | After phone alerts exist |

## The owner decides

1. One click per watch instead of one click per picture?
2. One window only, or the whole screen as well? (Advice: one window first.)
3. When to build. (On 24 Dec he chose to test first and add nothing new.)

Prices and limits: Google's Gemini pricing, Live API and media resolution pages,
read on 2026-12-24.
