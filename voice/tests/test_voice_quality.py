from __future__ import annotations

import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

from voice.conversation import VoicePipelineError, capped_text
from voice.local_conversation_audio import FasterWhisperSmallAdapter, SileroVadMicrophoneCapture
from voice.speech_text import (
    BENGALI_NOTICE,
    IDLE_TICK,
    for_speech,
    idle_ticks,
    iter_speakable_units,
    speakable_language_text,
    speakable_language_units,
    without_board,
)
from voice.evaluate_stt import PHRASES, main as evaluate_stt, word_error_count


class VoiceQualityTests(unittest.TestCase):
    def test_rejects_silence_clipping_and_too_short_audio(self) -> None:
        validate = SileroVadMicrophoneCapture._validate_speech
        for samples in (
            np.zeros(16_000, dtype=np.float32),
            np.ones(16_000, dtype=np.float32),
            np.full(1_000, 0.1, dtype=np.float32),
        ):
            with self.subTest(length=len(samples)), self.assertRaises(VoicePipelineError):
                validate(np, samples)
        valid = np.sin(np.linspace(0, 200, 16_000)).astype(np.float32) * 0.1
        validate(np, valid)

    def test_the_board_of_a_lesson_is_shown_and_not_read(self) -> None:
        lesson = "Look at the board. It shows a table.\n```\nP(X = 1) = 5/21\n```\nIs that clear?"
        for size in (1, 4, len(lesson)):
            chunks = [lesson[i : i + size] for i in range(0, len(lesson), size)]
            heard = " ".join("".join(without_board(iter(chunks))).split())
            self.assertEqual(heard, "Look at the board. It shows a table. Is that clear?")
        self.assertEqual(list(without_board(iter(["Hi ", IDLE_TICK, "there"]))), ["Hi ", IDLE_TICK, "there"])
        # Nothing pointed to it and nothing comes after it: say where it is, also when it was never closed.
        for board in ("```\nnever closed", "```npm install```"):
            self.assertEqual("".join(without_board(iter(["Only this. ", board]))).split("\n")[-1], "It is on your screen.")
        self.assertEqual("".join(without_board(iter(["यह चलाओ। ", "```x```"]))).split("\n")[-1], "स्क्रीन पर देखिए।")
        self.assertEqual("".join(without_board(iter(["এটা একটা উদাহরণ।", "```x```"]))).split("\n")[-1], "স্ক্রিনে দেখুন।")
        self.assertEqual("".join(without_board(iter(["Look at the board.\n```x```"]))).strip(), "Look at the board.")
        self.assertEqual("".join(without_board(iter(["```x = 1```"]))).strip(), "It is on your screen.")

    def test_a_long_board_is_not_read_when_the_reply_is_spoken_in_one_piece(self) -> None:
        board = "```\n" + "Step 0: P(X = 0) = 0/21\n" * 60 + "```"
        self.assertEqual(for_speech(capped_text(board + "\nIs that clear?")), "Is that clear?")
        self.assertNotIn("Step", for_speech(board[:900]))

    def test_signs_are_said_in_words(self) -> None:
        self.assertEqual(for_speech("P is 3/21 and x² ≤ 4."), "P is 3 over 21 and x squared is at most 4.")
        self.assertEqual(for_speech("Open 24/7, a 50/50 chance, on 5/1."), "Open 24/7, a 50/50 chance, on 5/1.")
        self.assertEqual(for_speech("Multiply by 1/2. It depends on 3/4 of them."), "Multiply by 1 over 2. It depends on 3 over 4 of them.")
        self.assertEqual(for_speech("On 24/12/2026 and/or later."), "On 24/12/2026 and/or later.")
        self.assertEqual(for_speech("x = 3 है"), "x = 3 है")

    def test_discards_weak_asr_segments_without_rewriting_good_words(self) -> None:
        adapter = FasterWhisperSmallAdapter(model_root=Path('.'))
        segments = [
            SimpleNamespace(text='Yeah I am John', no_speech_prob=0.81, avg_logprob=-0.2),
            SimpleNamespace(text='कककककक', no_speech_prob=0.05, avg_logprob=-0.2),
            SimpleNamespace(text='How are you?', no_speech_prob=0.05, avg_logprob=-0.2),
        ]
        adapter._model = SimpleNamespace(transcribe=lambda *_args, **_kwargs: (segments, None))
        self.assertEqual(adapter.transcribe(Path('unused.wav')), 'How are you?')

    def test_streamed_speech_units_split_on_sentence_boundaries(self) -> None:
        units = list(iter_speakable_units(iter(["Hello there. ", "How are ", "you today? Thanks!"])))
        self.assertEqual(units, ["Hello there.", "How are you today?", "Thanks!"])

    def test_long_clauses_flush_before_a_full_sentence(self) -> None:
        chunk = (
            "When you have a longer explanation without punctuation yet the soft limit "
            "should still release a speakable clause"
        )
        units = list(iter_speakable_units(iter([chunk])))
        self.assertGreaterEqual(len(units), 2)
        self.assertLess(len(units[0]), len(chunk))
        self.assertEqual(" ".join(units), chunk)

    def test_first_unit_is_released_at_an_early_clause_for_faster_first_audio(self) -> None:
        # Live gate 2026-11-25: first audio waited for a whole first sentence.
        units = list(iter_speakable_units(iter([
            "Rainbows form when sunlight enters raindrops, ",
            "bends, reflects inside them, and splits into colours. Then it exits.",
        ])))
        # v0.1.8: the clause is past 32 characters, so the first unit breaks
        # before "when"; the next units grow and end on clauses / sentences.
        self.assertEqual(units, [
            "Rainbows form",
            "when sunlight enters raindrops,",
            "bends, reflects inside them, and splits into colours.",
            "Then it exits.",
        ])

    def test_first_unit_is_short_even_without_punctuation(self) -> None:
        # Live 2026-11-27: Kokoro on CPU costs ~0.6 s + ~16 ms per character
        # before the first sound (70 chars 1.78 s, 30 chars 1.08 s), so the
        # first unit is capped at 32 characters, preferring a break before a
        # joining word such as "is".
        text = "The time right now is eleven forty three in the evening."
        units = list(iter_speakable_units(iter([text])))
        self.assertEqual(units[0], "The time right now")
        self.assertEqual(" ".join(units), text)

    def test_first_unit_waits_for_streamed_words_before_cutting(self) -> None:
        # A word cut must not split a word that is still arriving.
        units = list(iter_speakable_units(iter([
            "The time right now is ele", "ven forty three in the evening.",
        ])))
        self.assertEqual(units[0], "The time right now")
        self.assertIn("eleven forty three", " ".join(units))

    def test_numbers_are_never_split_across_units(self) -> None:
        text = "Twenty five thousand three hundred people came to the show."
        units = list(iter_speakable_units(iter([text])))
        self.assertTrue(units[0].startswith("Twenty five thousand three hundred"))
        self.assertEqual(" ".join(units), text)

    def test_next_units_grow_so_they_are_ready_before_the_previous_one_ends(self) -> None:
        # The next unit is synthesised while the previous one plays; a long
        # unit after a short one would leave a silent gap.
        text = "Sure. I can set a timer for five minutes and tell you when it is done ringing."
        units = list(iter_speakable_units(iter([text])))
        self.assertEqual(units[0], "Sure.")
        for previous, unit in zip(units, units[1:]):
            self.assertLessEqual(len(unit), max(32, 2 * len(previous)), units)
        self.assertEqual(" ".join(units), text)

    def test_streamed_units_are_not_cut_before_the_limit_is_reached(self) -> None:
        # Small stream chunks must give the same units as one big chunk: a
        # sentence that fits under the limit is not cut just because its end
        # has not arrived yet.
        text = "It's eleven forty three in the evening right now. Anything else you need?"
        whole = list(iter_speakable_units(iter([text])))
        streamed = list(iter_speakable_units(iter([text[i:i + 24] for i in range(0, len(text), 24)])))
        self.assertEqual(streamed, whole)
        self.assertEqual(whole, [
            "It's eleven forty three", "in the evening right now.", "Anything else you need?",
        ])

    def test_a_stalled_stream_releases_the_complete_words_of_the_first_unit(self) -> None:
        # Live 2026-11-28: the model sent a few words, then paused ~1 s; Bakshi
        # waited for more text before speaking anything.
        units = list(iter_speakable_units(iter(["The capital of Austr", IDLE_TICK, "alia is Canberra."])))
        self.assertEqual(units[0], "The capital of")
        self.assertEqual(" ".join(units), "The capital of Australia is Canberra.")

    def test_idle_ticks_never_cut_too_early_twice_or_inside_numbers(self) -> None:
        self.assertEqual(list(iter_speakable_units(iter(["Sure, ok", IDLE_TICK, " then."]))), ["Sure, ok then."], "too short")
        units = list(iter_speakable_units(iter(["It is now twenty", IDLE_TICK, " five past nine."])))
        self.assertEqual(units, ["It is now twenty five past nine."], "never between number words")
        units = list(iter_speakable_units(iter(["Hello there friend. ", "And then some", IDLE_TICK, " more words."])))
        self.assertEqual(units[0], "Hello there friend.")
        self.assertEqual(" ".join(units), "Hello there friend. And then some more words.", "only the first unit")

    def test_idle_ticks_wrapper_marks_pauses_and_passes_errors(self) -> None:
        import time

        def slow():
            yield "a"
            time.sleep(0.12)
            yield "b"

        seen = list(idle_ticks(slow(), 0.05))
        self.assertEqual([item for item in seen if item is not IDLE_TICK], ["a", "b"])
        self.assertIn(IDLE_TICK, seen)

        def broken():
            yield "a"
            raise ValueError("stream broke")

        with self.assertRaises(ValueError):
            list(idle_ticks(broken(), 0.05))

    def test_hindi_sentence_ends_are_unit_boundaries(self) -> None:
        text = "नमस्ते। आपका टाइमर पूरा हो गया है। कुछ और?"
        units = list(iter_speakable_units(iter([text])))
        self.assertEqual(units[0], "नमस्ते।")
        self.assertEqual(" ".join(units), text)

    def test_bengali_is_replaced_by_one_spoken_notice(self) -> None:
        # No local voice can read Bengali script; speak a short notice instead.
        units = list(speakable_language_units(iter(["Here you go.", "আমি বকশী।", "আপনার টাইমার শেষ।", "Anything else?"])))
        self.assertEqual(units, ["Here you go.", BENGALI_NOTICE, "Anything else?"])
        self.assertEqual(list(speakable_language_units(iter(["नमस्ते।", "Hello."]))), ["नमस्ते।", "Hello."], "Hindi is spoken")
        self.assertEqual(speakable_language_text("আমি বকশী। Hello."), BENGALI_NOTICE)
        self.assertEqual(speakable_language_text("Hello."), "Hello.")

    def test_later_units_return_to_full_sentences(self) -> None:
        text = (
            "Here is the short answer for you. "
            "The longer explanation follows in this second sentence, which is fine. "
            "A third sentence that is also fairly long ends the reply here."
        )
        units = list(iter_speakable_units(iter([text])))
        self.assertEqual(units[-1], "A third sentence that is also fairly long ends the reply here.")
        self.assertEqual(" ".join(units), text)

    def test_first_unit_does_not_split_off_a_tiny_fragment(self) -> None:
        units = list(iter_speakable_units(iter(["Yes, it is twelve o'clock now."])))
        self.assertEqual(units, ["Yes, it is twelve o'clock now."])
        units = list(iter_speakable_units(iter(["First, ", "open the settings, then pick Sound."])))
        self.assertEqual(units[0], "First, open the settings,")

    def test_short_first_sentence_still_wins_over_a_later_clause(self) -> None:
        units = list(iter_speakable_units(iter(["It is noon. Also, the timer, which you set, is running."])))
        self.assertEqual(units[0], "It is noon.")

    def test_speech_formatting_omits_code_and_urls(self) -> None:
        self.assertEqual(for_speech('## Result\n```js\nsecret()\n```\nSee https://example.com'),
                         'Result Code is shown on screen. See a link shown on screen')

    def test_emojis_are_never_spoken_but_bengali_and_hindi_text_stays(self) -> None:
        self.assertEqual(for_speech("Great question! \U0001F913 Let's go \U0001F680\u2728"), "Great question! Let's go")
        self.assertEqual(for_speech("\u2764\ufe0f \U0001F468\u200d\U0001F4BB Done \U0001F1EE\U0001F1F3"), "Done")
        self.assertEqual(for_speech("আমি ভালো আছি \U0001F60A"), "আমি ভালো আছি")
        self.assertEqual(for_speech("मैं ठीक हूँ \u2B50"), "मैं ठीक हूँ")
        self.assertEqual(for_speech("\U0001F44D"), "I put the details on screen.")

    def test_clock_emojis_keycaps_and_sequences_go_but_indic_joiners_stay(self) -> None:
        # Reliability sprint P1-11: "Test ⏰ ⏳ 1️⃣" kept ⏰ and ⏳.
        self.assertEqual(for_speech("Test \u23F0 \u23F3 1\uFE0F\u20E3"), "Test 1")
        self.assertEqual(for_speech("1\uFE0F\u20E3 Book it 2\uFE0F\u20E3 Pay"), "1 Book it 2 Pay")
        self.assertEqual(for_speech("\U0001F468\u200D\U0001F469\u200D\U0001F467 family \U0001F44D\U0001F3FD ok"), "family ok")
        # A zero-width joiner inside Bengali or Hindi shapes the letters: never removed.
        self.assertEqual(for_speech("\u09B0\u200D\u09CD\u09AF\u09BE\u09AC"), "\u09B0\u200D\u09CD\u09AF\u09BE\u09AC")
        self.assertEqual(for_speech("\u0915\u094D\u200D\u0937 \u23F0"), "\u0915\u094D\u200D\u0937")

    def test_word_error_metric_handles_substitutions_and_insertions(self) -> None:
        self.assertEqual(word_error_count('How are you?', 'How are you?'), (0, 3))
        self.assertEqual(word_error_count('How are you?', 'Yeah I am John'), (4, 3))

    def test_opt_in_live_evaluation_deletes_temporary_audio(self) -> None:
        captured: list[Path] = []

        def record(path: Path) -> None:
            path.write_bytes(b'private test audio')
            captured.append(path)

        def transcribe(path: Path) -> str:
            self.assertTrue(path.is_file())
            return PHRASES[path.stem]

        with patch('sys.argv', ['evaluate_stt', '--live']), \
             patch('builtins.input', return_value=''), \
             patch('voice.evaluate_stt.SileroVadMicrophoneCapture') as capture, \
             patch('voice.evaluate_stt.FasterWhisperSmallAdapter') as stt, \
             redirect_stdout(StringIO()):
            capture.return_value.capture.side_effect = record
            stt.return_value.transcribe.side_effect = transcribe
            self.assertEqual(evaluate_stt(), 0)
        self.assertEqual(len(captured), len(PHRASES))
        self.assertTrue(all(not path.exists() for path in captured))

    def test_live_evaluation_can_target_only_missed_phrases(self) -> None:
        captured: list[str] = []

        def record(path: Path) -> None:
            path.write_bytes(b'private test audio')
            captured.append(path.stem)

        with patch('sys.argv', ['evaluate_stt', '--live', '--phrases', 'explain', 'adda_ai']), \
             patch('builtins.input', return_value=''), \
             patch('voice.evaluate_stt.SileroVadMicrophoneCapture') as capture, \
             patch('voice.evaluate_stt.FasterWhisperSmallAdapter') as stt, \
             redirect_stdout(StringIO()):
            capture.return_value.capture.side_effect = record
            stt.return_value.transcribe.side_effect = lambda path: PHRASES[path.stem]
            self.assertEqual(evaluate_stt(), 0)
        self.assertEqual(captured, ['explain', 'adda_ai'])

    def test_evaluation_requires_exactly_one_audio_source(self) -> None:
        with patch('sys.argv', ['evaluate_stt']), redirect_stderr(StringIO()):
            with self.assertRaises(SystemExit) as missing:
                evaluate_stt()
        self.assertEqual(missing.exception.code, 2)
        with patch('sys.argv', ['evaluate_stt', 'recordings', '--live']), redirect_stderr(StringIO()):
            with self.assertRaises(SystemExit) as both:
                evaluate_stt()
        self.assertEqual(both.exception.code, 2)


if __name__ == '__main__':
    unittest.main()
