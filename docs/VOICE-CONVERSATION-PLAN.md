# Natural voice conversation: research, architecture and plan

_2026-12-10. Status: **approved by the owner 2026-12-10.** V0 and V1 are built
(see "Progress" at the end). Covers roadmap Phase 1 (steps 1.2–1.6 and 1.9)._

## 1. In short

Bakshi answers well once it knows you have finished. Most of what feels
unnatural comes from how it decides that.
- It waits a fixed 0.8 s of silence, whatever you were saying, and then
  commits to an answer. A pause after "and…" or "মানে…" counts the same as a
  finished question.
- While it is thinking, it doesn't listen. If you carry on, your second half
  becomes a separate turn.
- Its "mm-hmm" sounds are English only, cannot be stopped, and don't know
  whether your thought is finished.
- Bengali has the weakest parts:
  - a low-quality Bengali voice;
  - English words inside Bengali replies are read by the Bengali voice;
  - the Bengali speech recogniser has never been measured;
  - echo and "stop" detection work only for English.
- When you interrupt, the core still remembers the whole reply as if you
  had heard it all.

The plan fixes these in order of impact. Measuring comes first, so every
change can be shown to help. Only one step can cost money: a paid Bengali
voice, and only if you choose it. Better Bengali hearing (`large-v3-turbo`)
is already on the PC.

## 2. Evidence and its limits

- **Source:** the owner's English and Bengali voice chat with ChatGPT on
  2026-12-10, as text only. That is the chat app's own transcript, split at
  its pauses. Turn IDs E01–E24 and B01–B29 below refer to that file. It
  stays private, outside git, because it contains personal material.
- **Not available:** audio, timestamps, pause lengths, latency, overlap,
  volume and intonation. So nothing below says how fast ChatGPT was, or
  whether its "mm-hmm" played while the owner was still talking.
- **Bakshi facts:** read from the code (file:line below) and the measured
  numbers already in `docs/LIVE_ACCEPTANCE.md` and `docs/VOICE_PIPELINE.md`.
- **This document never assumes how ChatGPT works inside.** "Observed" means
  visible in the transcript. "Hypothesis" means a guess that a test must
  confirm.

## 3. What the transcript shows (observed)

### Strengths worth copying

| # | Behaviour | Where |
| --- | --- | --- |
| O1 | Short acknowledgements ("Mm-hmm", "Hmm. Yeah", "হুম", "হ্যাঁ") at pauses inside an unfinished thought. The full answer comes only once the thought is complete | E02–E08, E18, B03–B04, B10–B12, B19–B20, B23–B24 |
| O2 | Acknowledgements follow the conversation's language. Bengali gets হুম/হ্যাঁ, and mixed speech once got "Mm-hmm হুম" | B-session, B23 |
| O3 | Pause points with an unfinished ending got an acknowledgement, not an answer: "like", "he should be like", "I live in", "so basically" | E05–E07, E18, B07 |
| O4 | An explicit hand-off ("you tell, you tell") got a full answer at once | E09 |
| O5 | Floor clash: when the owner said "বলুন বলুন" (you speak), it gave the floor back: "না, তুমি বলো। আমি শুনছি।" | B02 |
| O6 | After being cut off, it finished its own sentence instead of starting again | E13→E14, E16→E17 |
| O7 | Substantive replies are short: one to three sentences, no lists | throughout |
| O8 | Emotional turns: it names the feeling, stays calm, doesn't lecture, and offers a choice ("stop here, or say more?") | E19–E22, B05, B11–B14 |
| O9 | Language switch on request, keeping the topic; Bengali replies keep common English words (pain টা, beta) | E23–E24, B26 |
| O10 | It stayed on topic despite garbled recognition of mixed Bengali speech | B08, B13 |
| O11 | A short, warm goodbye | B29 |

### Mistakes not to copy

| # | Behaviour | Where |
| --- | --- | --- |
| M1 | Too many acknowledgements: about 20 of ~53 replies are only "mm-hmm"-type, often 2–3 in a row | E05–E08, B10–B12 |
| M2 | Answering too early: it started a real answer while the thought was unfinished, then broke off | E13, E20–E21, B06, B07, B21, B25 (ending "আর" = "and") |
| M3 | Repeated check-back tags ("right?", "Am I getting that right?", "তাই তো?") | E12, E14, B06, B13, B18, B21 |
| M4 | Reflects feelings over and over and offers no practical step, even when the owner named a concrete goal (reach beta) | B22, B27 |
| M5 | Spoke again without a user turn | B26 |
| M6 | Misread a bare "Okay" as a language choice | opening exchange |

## 4. Bakshi today (facts from the code)

| Area | Today | Where |
| --- | --- | --- |
| End of turn | Fixed 0.8 s silence (Silero VAD, threshold 0.45). No adaptive or text-based check | `voice/config.py:86`, `voice/local_conversation_audio.py:410-430` |
| Early transcript | Re-transcribes a snapshot at 0.3 s pauses, so the text is ready when the 0.8 s fires. This is speculative, not streaming | `voice/early_transcript.py`, `local_conversation_audio.py:191-279` |
| Hearing (STT) | faster-whisper `small`, language auto-detected per turn, beam 5, hotword "Bakshi", no Bengali/mixed prompt. `large-v3-turbo` is already downloaded but not used | `config.py:15,76-78`, `local_conversation_audio.py:555-570` |
| While thinking | Mic not monitored. Speech continued after the endpoint becomes a separate turn, and isn't merged | `conversation.py:1148, 980-985` |
| Barge-in | Energy-based with a learned echo level (no echo cancellation). 260 ms hold. The first reply can't be interrupted. Cancel latency not measured | `voice/barge_in.py:84-222` |
| Echo and stop words | `looks_like_echo` only sees `[a-z0-9']`, so Bengali or Hindi echo is never caught. Stop phrases are English only | `barge_in.py:35-73` |
| History after interrupt | Python keeps only what was spoken, but the core saves the **whole** reply, unmarked | `conversation.py:899-937`, `core/runtime.ts:619-683` |
| Backchannel | After 6 s of talk, at a 0.35 s pause, at most every 7 s, with a 75% chance. Phrases are English only, the sound can't be cancelled, and it is blind to whether the thought is complete | `voice/backchannel.py:23-37`, `voice/phrases.py:70-79` |
| Fillers | 12 English "thinking" lines after 2 s; small talk waits 4.5 s | `phrases.py:54-67`, `conversation.py:731-772` |
| Voices | English: Kokoro (michael). Hindi: Kokoro `lang=hi`. Bengali: Mimic3 `bn-multi_low` (16 speakers). Engine chosen per sentence by script: any Bengali letter sends the whole sentence to the Bengali voice, English words included | `local_conversation_audio.py:803-807, 1228-1312` |
| Numbers | Spelled out only in English, so Bengali and Hindi digits are left to the voice | `voice/speech_text.py:85-90` |
| Reply prompt | "One or two short, natural sentences", "in the user's language". No guidance on emotion, unfinished thoughts or code-switching | `core/brain.ts:20-29, 864-866` |
| Latency | Last measured speech-end to first audio: median **3.4 s** (n=7). Target 1.5 s. Timings go to `runtime/voice-timings.log` | `docs/LIVE_ACCEPTANCE.md:9-14`, `voice/turn_control.py:81-123` |

## 5. Gaps

| Observed in reference | Bakshi now | Gap |
| --- | --- | --- |
| O1, O3: waits through unfinished thoughts | Fixed 0.8 s | **G1** no completeness check, so it cuts in (the same mistake as M2, more often) |
| O4: fast on clear hand-off | Same 0.8 s for everything | **G2** no fast path for finished or hand-off turns |
| User carries on after a pause | Separate turn | **G3** no merging of continued speech |
| O6: resumes after interruption | Core thinks the full reply was heard | **G4** history doesn't mark interrupted replies |
| O2: language-matched acknowledgements | English only, blind, can't be cancelled | **G5** |
| M1: too many acknowledgements | Rate-limited, but not by content | **G6** needs fewer and smarter acknowledgements |
| Bengali echo and "stop" | English-only checks | **G7** Bengali and Hindi aren't protected |
| O9: natural mixed Bengali-English | English words read by the Bengali voice | **G8** code-switched speech |
| Bengali voice quality | Mimic3 low | **G9** voice quality |
| Bengali and mixed hearing | `small`, never measured on Bengali | **G10** |
| Fast replies | 3.4 s median | **G11** latency |
| O7, O8; M3, M4 | Short-reply rule only | **G12** reply style: emotion, tag questions, practical step |
| Everything | No audio benchmark | **G13** no repeatable test set |

## 6. Hypotheses to test (not facts)

- **H1:** A word-based completeness check on the early transcript catches
  most premature endpoints. It looks at the last word(s): connectives,
  fillers and unfinished clauses in English, Bengali and Hindi. Test: T1.
- **H2:** Committing finished turns at ~0.5 s instead of 0.8 s, and starting
  Gemini early (with audio held until the turn is committed), cuts median
  first audio from 3.4 s towards 1.5 s. Test: T4.
- **H3:** `large-v3-turbo` (already on disk) hears Bengali and mixed speech
  clearly better than `small`, and adds ≤ 0.3 s on the 6 GB GPU. Test: T9.
- **H4:** Asking Gemini to write English loanwords in Bengali script in
  Bengali voice replies (for example "বিটা ভার্সন") sounds better than
  switching voices mid-sentence. Test: T10.
- **H5:** A better Bengali voice exists. Candidates to verify, in this
  order, with licence and size checked before any download:
  - a local VITS Bengali model (for example Meta MMS; its licence may be
    non-commercial);
  - AI4Bharat Indic voices (bigger, GPU);
  - a paid cloud Bengali voice (Google or Gemini TTS; costs money, and the
    reply text leaves the PC, as it already does to reach Gemini).
- **H6:** Language-matched, content-aware acknowledgements at a lower rate
  than ChatGPT's feel more natural than both none and the current ones.
  Test: T8.

## 7. Proposed architecture

### 7.1 Turn state machine (replaces the fixed 0.8 s commit)

```
LISTENING ──pause ≥ 0.3 s──▶ TENTATIVE_END  (early transcript ready)
   ▲                            │ completeness check on the text:
   │                            ├─ finished / hand-off / question ─▶ COMMITTED (≈0.5 s)
   │                            ├─ unfinished ("and", "মানে", "तो", "like"…) ─▶ HOLD
   │                            │      (wait up to 2.0 s; optional language-matched "হুম")
   │                            └─ unsure ─▶ commit at 0.8 s (today's behaviour)
   └──── user speaks again during TENTATIVE_END or HOLD: same turn continues

COMMITTED ─▶ THINKING (Gemini may already be running from TENTATIVE_END)
   │  mic stays on: if the user resumes before the first audio,
   │  cancel the request and MERGE the new words into the same turn
   ▼
SPEAKING ─▶ barge-in ─▶ INTERRUPTED: stop the audio, tell the core
            exactly which part was spoken ("[interrupted]"), listen
```

- **Completeness check** (`voice/turn_end.py`, new, pure text, unit-tested):
  - word lists per language for "unfinished" endings: and/so/like/because/
    but/I mean/basically; আর/মানে/কারণ/তো/যে/যেটা/কিন্তু/তারপর/so;
    और/तो/मतलब/क्योंकि/कि/लेकिन;
  - "hand-off" phrases: you tell / your turn / বলো / তুমি বলো / बताओ / आप बोलो;
  - a question ending.
  - It never sends text anywhere. It is tunable from the HUD, like end
    silence.
- **Speculative start:** at TENTATIVE_END, Gemini can already start
  (H2). If the user continues, that request is thrown away. Some
  requests are wasted (a small Gemini cost), so it is behind a switch.
- **Merge:** words spoken after COMMITTED and before the first audio join
  the same turn. This stops Bakshi answering half a sentence.
- **Interrupt record:** Python sends the core the spoken text plus an
  `interrupted` flag. The core stores the spoken part only, marked as
  interrupted. The next reply can then finish the thought (O6) or let
  the user lead (O5).

### 7.2 Acknowledgements ("mm-hmm")

- Played **only** in HOLD (the thought is unfinished), never when the turn is
  finished.
- Matched to the language of your last words: হুম / হ্যাঁ / আচ্ছা;
  हम्म / हाँ / अच्छा; Mm-hmm / Yeah / Right.
- Fewer than ChatGPT (M1): at most 1 per 8 s, no two in a row the same,
  never more than 3 per turn.
- Cancellable (stopped the moment you speak). Quieter than replies.
- Never saved as an assistant turn.

### 7.3 Bengali (and Hindi) path

- Bengali and Hindi echo detection (Unicode words, not `[a-z]`) and stop
  phrases (থামো / চুপ / रुको / बस).
- Spoken-number words for Bengali and Hindi.
- The voice reply prompt writes English loanwords in Bengali script (H4).
- Optional: the hearing model is chosen per language (`small` for English,
  `large-v3-turbo` for Bengali or mixed), if T9 says so.
- Bengali voice upgrade: only after a listening test, your choice (H5).

### 7.4 Reply style (prompt only, `core/brain.ts`)

- Mirror the user's language mix. Keep voice replies to 1–3 sentences.
- At most one check-back tag ("right?", "তাই তো?") every three replies.
- After one reflection, offer **one** concrete next step or a choice (M4).
- Answer at once on a hand-off. Give the floor back when both start talking.
- Emotional turns: name the feeling and stay calm. Never claim to replace
  family or friends, and never encourage depending on Bakshi alone. When
  someone sounds very low, gently suggest a real person. Extra care with
  students under 18. This feeds the heart layer (Phase 5) later.

### 7.5 Measurement (built first)

- **One-line timing summary per turn** in `runtime/voice-timings.log`:
  - endpoint type (fast, hold, fallback);
  - wait time;
  - speech-end to first audio;
  - barge-in cancel time;
  - language;
  - whether the turn was merged.
  The log holds no audio, and no text unless debug is on.
- **Replay harness** (`voice/replay.py`): feeds recorded WAV files through
  VAD, end of turn and STT offline, and prints the numbers the tests need. No
  microphone, so changes can be compared before and after.
- **Owner benchmark set** (about 20 minutes to record), kept in
  `D:\bakshi\data\voice-tests\`, **never in git**:
  - 20 English, 20 Bengali, 20 mixed and 10 Hindi lines;
  - half of them with deliberate mid-sentence pauses after
    "and/মানে/तो";
  - a few hand-offs, interruptions and stop words.

## 8. Plan, in priority order

| Step | What | Fixes | Size | Needs from owner |
| --- | --- | --- | --- | --- |
| V0 | Measurement: timing summary, replay harness, benchmark recording guide. Record a **baseline** | G13 | S | Record the set (~20 min) |
| V1 | Interrupt record: core stores only the spoken part, marked. Bengali and Hindi echo and stop words | G4, G7 | S | — |
| V2 | Smarter end of turn: completeness check, fast commit, HOLD up to 2 s, merge continued speech (roadmap 1.2) | G1, G2, G3 | M | Live test |
| V3 | Faster first word: speculative Gemini start, warm voices, re-measure (roadmap 1.3) | G11 | M | OK the small extra Gemini use |
| V4 | Bengali hearing: compare `small` and `large-v3-turbo` on your recordings, choose per language (roadmap 1.9) | G10 | S | — (model already on disk) |
| V5 | Bengali speech: loanwords in Bengali script, Bengali and Hindi numbers, then a listening test of Bengali voice candidates | G8, G9 | S, then M | Listening test; any download or paid voice only on your yes |
| V6 | Acknowledgements v2: only in HOLD, language-matched, rate-limited, cancellable (roadmap 1.6 / D-24) | G5, G6 | S | Comfort rating |
| V7 | Reply style and emotional tone in the prompt, plus a text eval set (roadmap 1.5 partly) | G12 | S | Read 10 sample replies |
| V8 | Barge-in polish: measure cancel time, tune, consider echo cancellation (roadmap 1.4) | 1.4 | M | Speakers and headphones test |

- V0 comes first. V1 and V7 can run alongside V0, because they need no
  recordings.
- V2 → V3 → V6, in that order, because acknowledgements depend on HOLD.
- V4 and V5 can go any time after V0.
- Each step ships as its own small version with your batched live test.

## 9. Acceptance tests (measured with the replay harness or live; baseline first)

| ID | Test | Pass |
| --- | --- | --- |
| T1 | Unfinished sentences with 0.6–1.5 s pauses after a connective (30 clips: English, Bengali, mixed) | Premature commit ≤ 10% (baseline reported first) |
| T2 | Finished sentences (30 clips) | Median endpoint wait ≤ 0.6 s |
| T3 | Hand-offs ("you tell", "বলো", "बताओ") | Committed within 0.6 s in ≥ 95% |
| T4 | Live: committed end to first **real** answer audio (fillers and acknowledgements excluded), ≥ 30 turns, English and Bengali reported separately | Median ≤ 1.5 s, p95 ≤ 2.5 s |
| T5 | Barge-in on speakers | ≥ 90% of real interruptions caught; detection-to-silence median ≤ 250 ms, p95 ≤ 400 ms; false triggers ≤ 1 per 20 replies |
| T6 | Own voice (English, Bengali, Hindi) | Never answered: 0 in 50 replies |
| T7 | Continue speaking ≤ 2 s after commit, before the first audio | One merged turn; no reply to the fragment (unit and live) |
| T8 | Acknowledgements | Language matches ≥ 95%; none at finished-thought pauses; ≤ 1 per 8 s; owner rates on/off/new |
| T9 | Bengali and mixed hearing, 40 + 20 clips | Report character error rate for `small` and `turbo`; switch only if turbo is ≥ 25% better and adds ≤ 0.3 s |
| T10 | Bengali voice: 10 sentences with English words, numbers and names, blind listening | Pick the option the owner rates highest; target ≥ 4/5 |
| T11 | Reply style: 30 text prompts (English, Bengali, mixed; emotional and task) | Language matches; ≤ 3 sentences; ≤ 1 tag per 3 replies; a concrete step offered where useful; no "I replace your friends/family" wording |
| T12 | Interrupt record | Core history holds only the spoken part, marked interrupted (unit test) |
| T13 | Privacy | No `.wav`/`.mp3` in git; recordings only in `D:\bakshi\data`; the timing log has no audio or text by default |

## 10. Privacy and safety

- Recordings and transcripts stay on the PC in `D:\bakshi\data`, never in git
  (the repo is public). The reference transcript stays outside the repo.
- Nothing listens without the wake word or conversation mode, as today.
  Acknowledgements and the completeness check run locally.
- The speculative Gemini start sends only what would have been sent a moment
  later anyway.
- Students: no hidden monitoring. Any focus features (from the transcript
  ideas) are opt-in and visible, and belong to Student Mode and the heart
  layer, not to this plan.

## 11. Decisions for the owner

1. Approve this plan, or change the order.
2. Record the benchmark set (~20 minutes). I'll write the exact list of lines.
3. OK a little extra Gemini use for the faster start (V3), or skip it.
4. Later, after the listening test: whether to download a better Bengali
   voice, or pay for a cloud one.

## Progress

- **V1, done 2026-12-10.**
  - Bengali and Hindi stop words and echo detection (`voice/barge_in.py`).
  - After a barge-in, the core keeps only the heard part of the reply,
    marked as interrupted. The text is cut from Bakshi's own words
    (`core/conversationMemory.ts` `markInterrupted`; `interruptedReply` on
    `/api/bakshi`).
  - Tests: `test_barge_in.py`, `test_adapters.py`, `test_conversation.py`,
    `tests/voice-interrupted-reply.test.ts`.
- **V0, done 2026-12-10, waiting for the owner's recordings.**
  - One `turn_summary` line per voice turn (`voice/turn_control.py`).
  - Replay tool (`voice/replay.py`) and recorder (`voice/record_clips.py`),
    with 70 lines in `docs/voice-benchmark-lines.tsv`. How-to:
    [VOICE-BENCHMARK.md](VOICE-BENCHMARK.md).
  - First synthetic check: a sentence with a 1.4 s pause after "and" is cut
    off today (premature), as expected. On English, `large-v3-turbo` took
    ~0.95 s against ~0.33 s for `small`.
- **Baseline, owner's voice, 2026-12-10** (65 of 70 clips; 800 ms end
  silence; audio levelled like live).

  Cut off too early (Bakshi would have answered before the owner finished):

  | Lines | Cut off early |
  | --- | --- |
  | With a deliberate "…" pause | 50% |
  | Plain finished lines | 33% |
  | Plain finished lines, Bengali only | 86% |
  | Hand-offs | 33% |

  Many natural pauses run longer than 0.8 s, so V2 matters a lot.

  Hearing (character error rate; lower is better; above 100% means mostly
  wrong words added):

  | Language | `small`, auto | `large-v3-turbo`, auto | `large-v3-turbo`, forced Bengali | Seconds per clip (turbo) |
  | --- | --- | --- | --- | --- |
  | English | 16% | 10% | — | ~1.1 |
  | Hindi | 34% | 40% | — | ~1.3 |
  | Mixed Hindi-English | 69% | 57% | — | ~1.3 |
  | Mixed Bengali-English | 91% | 80% | 65% | ~1.4 |
  | Bengali | 118% | 126% | **82%** | ~1.2 |

  - **Bengali hearing is broken today.** With the language on auto, Whisper
    takes Bengali for English, Hindi or Urdu. It writes it in Latin letters
    or the wrong script, or hallucinates, and `small` sometimes stalls
    ~10 s.
  - Forcing Bengali on `large-v3-turbo` gives real Bengali script that is
    phonetically close but misspelled.
  - V4 is now the top priority for Bengali: language hint, a better model,
    or a cloud transcription. The cloud option needs the owner's OK, because
    the audio would leave the PC.
- **V2 hold for unfinished sentences, 2026-12-18** (same 65 clips, `small`,
  800 ms normal wait; replay with `--hold-ms`; 2 clips had no speech found
  and are left out). Built: the completeness check (`voice/turn_end.py`) and
  HOLD with merging of resumed speech. Not built yet: the fast 0.5 s commit
  and the speculative Gemini start (V3).

  | Cut off too early | Before (0.8 s) | Hold 2.0 s | **Hold 2.5 s (default)** |
  | --- | --- | --- | --- |
  | Lines with a "…" pause | 9/17 | 5/17 | **3/17** |
  | Plain finished lines | 10/29 | 10/29 | **9/29** |

  - Extra wait on finished lines: none in 23 clips. A finished line waits
    longer only while its text is still being recognised, and the old code
    waited for that text before answering too.
  - Still cut: English pauses of 3.5–3.9 s (longer than any hold), and
    Bengali, which `small` hears as other languages or nothing, so the
    check has no words to judge (V4).
  - `BAKSHI_VOICE_HOLD_MS` (0 turns it off).
- **V3 free parts measured, 2026-12-18 (nothing shipped).** Live reply time
  (46 turns, 9–12 Dec): 3.29 s median = 0.89 s you stop → words, 1.36 s
  words → Gemini's first text, 0.85 s text → first sound.
  - The first phrase is already capped at 32 characters and the voices are
    warmed. Kokoro needs ~0.65 s for any phrase (11 chars 0.78 s, 20 chars
    0.97 s, 31 chars 1.05 s), so a shorter first phrase saves under 0.1 s.
  - Answering finished text at 0.5 s instead of 0.8 s (replayed on the 65
    clips): words ready 0.83 → 0.81 s median, but unfinished lines cut 3 → 4
    and hand-offs 2 → 3 of 6. Whisper, not the wait, is the limit. Dropped.
  - Whisper beam 1 instead of 5: English 0.39 → 0.30 s with the same errors;
    Hindi and Bengali slower and worse (Bengali 4.5 → 7.0 s). Kept at 5.
  - Speculative Gemini start: approved by the owner, then **not built**. In
    49 live turns the early words were ready 0.22 s (median) *after* the
    end of turn was decided, never before, so the normal request already
    goes out the moment the words exist; an early start has nothing to win.
    It only pays once the words come sooner (faster or streaming
    recognition), and Bengali first needs V4 (3–4.5 s to recognise).
  - The 1.36 s from words to Gemini's first text, split (2026-12-18): voice →
    core ~0.03 s (core log `firstTextMs` 1.35 s matches); core work a few ms
    (profile 2–11 ms, measured 2026-11-27); a new TLS connection to Google
    0.10–0.15 s (0.87 s cold, curl, no key sent); the rest, ~1.2 s, is
    `gemini-3.5-flash-lite` itself. Thinking is already at its fastest and the
    instructions are ~1,300 tokens. No free code fix; the options are a
    faster voice model (owner: account, cost, privacy), the local Ollama
    model, or Gemini Live (roadmap 1.8).
- **V4 Bengali hearing, 2026-12-18** (65 clips, `--stt routed`). Whisper on
  "auto" picks from ~100 languages. `small` spots Bengali (15/20) but can't
  write it; `large-v3-turbo` writes it better but spots it 0–2/20. Built:
  `small` picks among en/hi/bn, English stays on `small`, Hindi and Bengali
  go to `large-v3-turbo` on the GPU (both models stay loaded, ~2 GB of the
  6 GB card). Before → after, per clip (median):

  | Language | Error | Clips better / worse | Time | Slowest |
  | --- | --- | --- | --- | --- |
  | English | 3% → 3% | 0 / 0 of 20 | 0.39 → 0.32 s | 0.5 → 0.4 s |
  | Hindi | 44% → 23% | 4 / 0 of 5 | 0.51 → 0.72 s | 6.8 → 0.8 s |
  | Mixed Hindi-English | 60% → 43% | 6 / 1 of 8 | 0.56 → 0.72 s | 1.1 → 0.8 s |
  | Mixed Bengali-English | 100% → 80% | 7 / 1 of 12 | 3.3 → 0.96 s | 7.8 → 5.3 s |
  | Bengali | 100% → 100% | 7 / 7 of 20 | 4.5 → 1.1 s | 10.7 → 6.4 s |

  - Tried and dropped: switching off Whisper's retries (no 10 s stalls, but
    much worse words) and the language pick on one model alone.
  - Bengali words are still poor: when `small` takes Bengali for Hindi,
    turbo writes Hindi. Next options (owner's call): a Bengali-tuned Whisper
    (download), or cloud recognition for Bengali (audio leaves the PC).
- **Bengali model, v0.2.5, 2026-12-18.** Owner approved downloading
  `OmiKhan/bangla-asr-whisper-medium-ct2` (Apache-2.0, 1.5 GB; best published
  Bengali scores of the free models checked). Alone it scores ~94% wrong on
  Hindi, so it only takes turns where `small` gives Bengali ≥ 20% of the top
  language's score (English clips ≤ 4%, Hindi ≤ 2%, Bengali 18/20 above).
  Author's settings: beam 5, temperature 0, no timestamps, `max_length` 880.
  Replay `--stt routed` vs v0.2.4: Bengali median error 100% → 11% (mean
  107% → 32%, 18/20 better), mixed Bengali 80% → 41% (9/12 better), slowest
  6.4 → 1.0 s; English, Hindi, mixed Hindi identical. Three models on the GPU
  (~3.6 GB of 6). Still missed: Bengali that `small` scores as clearly English.
- **V5 Bengali speech, 2026-12-19 (v0.2.6).** Method: speak test lines with
  each voice and hear them back with the Bengali Whisper. Mimic 3 (today):
  4–11% wrong per speaker (owner's bn5: 10%); Piper `bn_BD-google-medium`
  (owner approved the 77 MB download; MIT repo, CC BY-SA OpenSLR 37 data,
  converted for sherpa-onnx without new packages): 1–2%, same speed. Numbers
  were already read right; "4:30" was not → Bengali clock words in code.
  Latin words in Bengali were garbled, but asking the model for Bengali
  script made it answer English questions in Bengali (2–5 of 10 vs 0 of 9),
  so English runs inside a Bengali sentence go to the English voice instead.
  Hindi: Kokoro reads Latin words right; Devanagari spellings came out worse.
  Listening samples: `D:\bakshi\data\voice-tests\bengali-voices` (private).
- **V6 acknowledgements, 2026-12-19.** Only in the V2 hold (0.3 s in, verdict
  unfinished), language from the script of the last words, ≤ 1 per 8 s and
  ≤ 3 per turn, its time added back to the hold; an unloaded Hindi/Bengali
  voice is loaded in the background instead of stalling the mic. Not
  stopped mid-sound when the user talks (would need echo cancellation);
  phrases are kept under a second instead.
- **V7 reply style, 2026-12-19.** Prompt lines in `core/brain.ts`; check
  `scripts/voice-reply-eval.ts` (30 prompts, one model call each; `low`
  argument re-checks only those). Final: language 26/26, ≤ 3 sentences
  26/26, no dependence wording 26/26, tag questions 1/26, low prompts 4/4
  after making "encourage one real person" explicit (Hindi had promised
  "always here"). ~100 model calls used in tuning.
- **V8 barge-in, 2026-12-19.** Stop path already checks every 50 ms and
  aborts queued audio; now `barge_in_stop` (detection → silent) is logged.
  Not tuned: only 7 live interrupts in the log (3 false, 3 real), too few.
  Echo cancellation: Windows' own canceller is not reachable through
  PortAudio; WebRTC/Speex cancellers need a new Python package (owner's
  call). Live test C14 on speakers and headphones gives the numbers.
