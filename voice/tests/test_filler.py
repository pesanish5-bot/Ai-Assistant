"""A short "let me think" line when the answer is slow (tool turns took 4-10 s of silence)."""

from __future__ import annotations

import io
import os
import threading
import time
import unittest
from unittest.mock import patch

from voice.adapters import LocalBakshiHttpAdapter
from voice.config import VoiceConfigError, VoiceSettings
from voice.conversation import FILLER_PHRASES, LocalConversationalVoicePipeline
from voice.interaction import EventName, TtsPlaybackGate
from voice.tests.test_conversation import FakeCapture, QueueStt, RecordingSink, StepClock
from voice.turn_control import TurnControl, TurnLatencySession


class SlowCore:
    def __init__(self, delay: float) -> None:
        self.delay = delay

    def execute_stream(self, message: str):
        def gen():
            time.sleep(self.delay)
            yield "Notepad is open now."
            return "Notepad is open now."
        return gen()


class RecordingTts:
    def __init__(self) -> None:
        self.messages: list[str] = []

    def speak(self, text: str) -> None:
        self.messages.append(text)


def pipeline_with(core, *, filler_after: float, control: TurnControl | None = None):
    tts = RecordingTts()
    pipeline = LocalConversationalVoicePipeline(
        capture=FakeCapture(), stt=QueueStt("Open notepad"), core=core, tts=tts,
        events=RecordingSink(), tts_gate=TtsPlaybackGate(post_playback_ms=0),
        turn_control=control, clock=StepClock(),
    )
    pipeline.filler_after_seconds = filler_after
    return pipeline, tts


class FillerTests(unittest.TestCase):
    def test_working_frames_call_the_callback_once_and_are_never_spoken_as_text(self) -> None:
        adapter = LocalBakshiHttpAdapter()
        response = io.BytesIO(
            b'{"type":"status","status":"working"}\n'
            b'{"type":"status","status":"working"}\n'
            b'{"type":"delta","text":"Ready."}\n'
        )
        signals = []
        with patch("voice.adapters.urllib.request.urlopen", return_value=response):
            self.assertEqual(list(adapter.execute_stream("Open notepad", on_working=lambda: signals.append("working"))), ["Ready."])
        self.assertEqual(signals, ["working"])

    def test_working_signal_plays_filler_before_answer_without_waiting_for_fallback(self) -> None:
        heard = threading.Event()

        class ToolCore:
            supports_working_status = True

            def execute_stream(self, message, *, on_working):
                on_working()
                on_working()
                if not heard.wait(2.0):
                    raise AssertionError("the core stayed blocked waiting for the immediate filler")
                yield "Notepad is open now."
                return "Notepad is open now."

        pipeline, tts = pipeline_with(ToolCore(), filler_after=12.0)
        speak = tts.speak

        def record(text):
            speak(text)
            if text in FILLER_PHRASES:
                heard.set()

        tts.speak = record
        result = pipeline.run_once()
        self.assertTrue(result.accepted)
        self.assertEqual(len(tts.messages), 2, tts.messages)
        self.assertIn(tts.messages[0], FILLER_PHRASES)
        self.assertEqual(tts.messages[1], "Notepad is open now.")
        self.assertEqual(result.response, "Notepad is open now.")

    def test_cancellation_wins_over_a_working_signal(self) -> None:
        control = TurnControl()

        class ToolCore:
            supports_working_status = True

            def execute_stream(self, message, *, on_working):
                control.request_cancel()
                on_working()
                yield "A cancelled reply."

        pipeline, tts = pipeline_with(ToolCore(), filler_after=1.0, control=control)
        self.assertTrue(pipeline.run_once().cancelled)
        self.assertEqual(tts.messages, [])

    def test_slow_answer_gets_a_short_filler_first(self) -> None:
        pipeline, tts = pipeline_with(SlowCore(0.4), filler_after=0.05)
        result = pipeline.run_once()
        self.assertTrue(result.accepted)
        self.assertEqual(len(tts.messages), 2, tts.messages)
        self.assertIn(tts.messages[0], FILLER_PHRASES)
        self.assertEqual(tts.messages[1], "Notepad is open now.")
        self.assertEqual(result.response, "Notepad is open now.", "the filler is not part of the answer")
        names = [(event.name, event.payload.get("active")) for event in pipeline.events.events]
        # Back to "thinking" after the filler, so the HUD does not look idle while waiting.
        filler_end = names.index((EventName.VOICE_SPEAKING, False))
        self.assertIn((EventName.VOICE_THINKING, True), names[filler_end:])

    def test_filler_plays_from_the_phrase_cache_when_the_voice_has_one(self) -> None:
        pipeline, tts = pipeline_with(SlowCore(0.4), filler_after=0.05)
        cached: list[str] = []
        tts.speak_cached = cached.append  # type: ignore[attr-defined]
        result = pipeline.run_once()
        self.assertEqual(len(cached), 1)
        self.assertIn(cached[0], FILLER_PHRASES)
        self.assertEqual(tts.messages, ["Notepad is open now."], "the answer itself is never cached")
        self.assertEqual(result.response, "Notepad is open now.")

    def test_fast_answers_and_disabled_filler_stay_silent(self) -> None:
        for delay, after in ((0.0, 1.0), (0.3, 0.0)):
            pipeline, tts = pipeline_with(SlowCore(delay), filler_after=after)
            pipeline.run_once()
            self.assertEqual(tts.messages, ["Notepad is open now."], (delay, after))

    def test_no_filler_once_the_turn_is_cancelled(self) -> None:
        control = TurnControl()

        class CancelledWhileThinking(SlowCore):
            def execute_stream(self, message: str):
                control.request_cancel()  # Stop pressed while the answer is still coming
                return super().execute_stream(message)

        pipeline, tts = pipeline_with(CancelledWhileThinking(0.4), filler_after=0.1, control=control)
        result = pipeline.run_once()
        self.assertTrue(result.cancelled)
        self.assertFalse(set(tts.messages) & set(FILLER_PHRASES))

    def test_cancel_while_the_brain_is_stuck_frees_the_turn_within_250_ms(self) -> None:
        # Reliability sprint P0-2: the turn used to wait until the provider answered.
        release = threading.Event()
        self.addCleanup(release.set)

        class StreamingCore:
            def execute_stream(self, message: str):
                release.wait(10)
                yield "A late answer from an older turn."

        class BlockingCore:
            def execute(self, message: str) -> str:
                release.wait(10)
                return "A late answer from an older turn."

        for core in (StreamingCore(), BlockingCore()):
            with self.subTest(core=type(core).__name__):
                control = TurnControl()
                pipeline, tts = pipeline_with(core, filler_after=0.0, control=control)
                threading.Timer(0.2, control.request_cancel).start()
                started = time.monotonic()
                result = pipeline.run_once()
                freed = time.monotonic() - started - 0.2
                self.assertTrue(result.cancelled)
                self.assertLess(freed, 0.25)
                self.assertEqual(tts.messages, [], "the late answer is never spoken")

    def test_a_wake_word_question_is_timed_from_the_end_of_speech_and_gaps_say_missing(self) -> None:
        # Reliability sprint P2-15: preheard turns never set last_user_speech.
        reported: list[tuple[str, int]] = []
        pipeline, _tts = pipeline_with(SlowCore(0.0), filler_after=0.0)
        pipeline.timing_reporter = lambda stage, ms: reported.append((stage, ms))
        pipeline.run_preheard("Bakshi, open notepad", speech_ended_at=time.time() - 1.2)
        marks = dict(reported)
        self.assertLessEqual(marks["mark_last_user_speech"], -1150, "1.2 s before the turn began")
        self.assertGreaterEqual(marks["mark_final_transcript"] - marks["mark_last_user_speech"], 1150)
        summary = next(stage for stage, _ms in reported if stage.startswith("turn_summary"))
        self.assertNotIn("speech_end=missing", summary)
        latency = TurnLatencySession(lambda stage, ms: reported.append((stage, ms)))
        latency.mark("first_audio_write")
        latency.mark("completion")
        self.assertIn("speech_end=missing", reported[-1][0])
        self.assertNotIn("answer_ms", reported[-1][0])

    def test_filler_has_its_own_timing_and_never_counts_as_the_answer(self) -> None:
        reported: list[tuple[str, int]] = []
        clock = iter(x / 1000 for x in range(0, 100_000, 100))
        latency = TurnLatencySession(lambda stage, ms: reported.append((stage, ms)), clock=lambda: next(clock))
        for mark in ("last_user_speech", "final_transcript", "filler_audio_write", "first_text_delta", "first_audio_write", "completion"):
            latency.mark(mark)
        stages = dict(reported)
        self.assertIn("speech_end_to_filler", stages)
        self.assertGreater(stages["speech_end_to_audio_write"], stages["speech_end_to_filler"])

    def test_filler_changes_every_time_and_never_repeats_back_to_back(self) -> None:
        # Owner 2026-12-09: "every time he says the same thing, like a robot".
        pipeline, tts = pipeline_with(SlowCore(0.0), filler_after=1.0)
        spoken = [pipeline.filler_phrases.next() for _ in range(60)]
        self.assertTrue(all(a != b for a, b in zip(spoken, spoken[1:])), spoken)
        self.assertEqual(set(spoken[:len(FILLER_PHRASES)]), set(FILLER_PHRASES), "every phrase once before any repeats")
        self.assertGreaterEqual(len(FILLER_PHRASES), 8)

    def test_two_slow_answers_get_two_different_fillers(self) -> None:
        pipeline, tts = pipeline_with(SlowCore(0.3), filler_after=0.05)
        pipeline.run_once()
        pipeline.stt = QueueStt("Open notepad")
        pipeline.run_once()
        fillers = [text for text in tts.messages if text in FILLER_PHRASES]
        self.assertEqual(len(fillers), 2, tts.messages)
        self.assertNotEqual(fillers[0], fillers[1])

    def test_setting_default_range_and_off_switch(self) -> None:
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(VoiceSettings.from_env().filler_ms, 2000)
        with patch.dict(os.environ, {"BAKSHI_VOICE_FILLER_MS": "0"}, clear=True):
            self.assertEqual(VoiceSettings.from_env().filler_ms, 0)
        self.assertEqual(VoiceSettings.from_env({}).describe()["fillerMs"], 2000)
        with self.assertRaises(VoiceConfigError):  # same strict rule as every voice setting
            VoiceSettings.from_env({"BAKSHI_VOICE_FILLER_MS": "99999"})


if __name__ == "__main__":
    unittest.main()
