# Premium voice: plan

Talked through by Anish and Claude on 2026-12-20 (voice call + chat). **Rough
plan, not built.** Prices and pack numbers are private: `founder/premium-voice-money.md`.

## Why

Local voice (Whisper → silence wait → brain → Kokoro/Piper) on a 6 GB GPU will
not feel like GPT, Claude or Grok voice, whatever we tune. Checked in code on
2026-12-20: Bakshi already speaks the first phrase while the brain is still
writing, and already waits out unfinished sentences ("mm-hmm"), so those wins
are used. The real "conversation" feel needs a cloud speech-to-speech model.
Changing the brain (Opus, Fable, Nemotron) changes what Bakshi says, not how it
sounds; big brains are slower to start.

What the YouTube "Jarvis" builders do: cloud hearing (Deepgram), cloud voice
(ElevenLabs or Cartesia), wired with Pipecat or LiveKit (free, open-source
wiring, not models). We can do the same; it's a choice of money and privacy,
not a limit.

## The rules

- **Local voice stays the free, private default.** Premium voice is a switch.
- **The heart lives in Bakshi's code**, not in the voice model: memory,
  Independence Score, stages, AI-off checks, approvals, packs
  (`docs/HEART-LAYER-PLAN.md`, `docs/HUMAN-AGENCY-RESEARCH.md`). Any voice or
  brain follows the same plan. The voice model is the ears and mouth.
- Limits of a speech-to-speech model: it can't be trained with the heart (only
  instructions), and Bakshi can't check a reply before it's spoken.
- **Keys stay on our server** for students, never on their PC. The owner's own
  key goes in `.env.local` (Claude never reads it).
- Students never hit a wall: when an allowance runs low, quietly switch to
  local voice or cheaper brains, never cut off.

## Steps

0. **Check first (about a day, no code).** Real prices and data policy (do
   they keep or train on audio, rules for under-18s) for Grok Voice, OpenAI
   Realtime and Gemini Live, plus the cloud relay. Test each with ~10 real
   Bengali, Hindi and mixed sentences and 3 maths questions from our packs.
   Leaderboard (Oct 2026, from the call): Grok Voice 3.0 top; OpenAI
   GPT-Realtime-2 is GPT's own voice family; Gemini Live also in the running.
1. **Premium voice on the owner's PC (about 2–4 days).** A "Voice engine"
   setting: Local (default) or Live. Grok (or the winner) gets the heart rules
   and memory and calls Bakshi's tools (PC actions with approvals, packs,
   reminders). An **"ask a stronger brain" tool**: for hard questions, or "use
   Astra for this", Grok sends the question to the chosen OpenRouter model and
   speaks its answer in the same voice, saying "let me work that out" while it
   waits and staying close to the answer. A small cost meter.
2. **Backup if the winner fails Bengali or maths:** cloud relay (Deepgram →
   any brain → ElevenLabs, maybe via Pipecat). About 1 s instead of 0.5 s, but
   any brain, and Bakshi can check each reply before it's spoken.
3. **Student subscription.** Students pay Bakshi; one simple **Student Pack**
   so they don't have to choose models. Needs accounts (2.12–2.14), a payment
   gateway, GST, parent consent, and a privacy page naming xAI and OpenRouter.
4. **Later:** train our own heart model (Qwen or Gemma with LoRA) so the heart
   is in the model too, with a big cloud brain for hard tasks.

## Related work already queued

- D-121 brain race (time and score each brain in en/hi/bn), D-122 short Brain
  menu. Voice fixes shipped as v0.2.17 (2026-12-20); live checks C17.
- Open: the voice step still cuts replies into fragments (Astra audit), not yet
  looked at.
