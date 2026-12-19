from __future__ import annotations

import unittest

from voice.turn_control import TurnLatencySession, language_label


class StepClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


class TurnSummaryTests(unittest.TestCase):
    def test_one_summary_line_per_turn_with_the_test_numbers_and_no_text(self) -> None:
        lines: list[tuple[str, int]] = []
        clock = StepClock()
        session = TurnLatencySession(lambda stage, ms: lines.append((stage, ms)), clock=clock)
        session.marks["last_user_speech"] = 100
        clock.now = 0.3
        session.mark("final_transcript")
        clock.now = 1.2
        session.mark("first_text_delta")
        clock.now = 1.9
        session.mark("first_audio_write")
        session.note("lang", "mixed-bn")
        session.note("end_silence_ms", 812)
        session.note("weird", "a b\nc=d")
        clock.now = 4.0
        session.mark("completion")
        session.mark("cancellation")  # A second end mark never adds a second summary.
        summaries = [stage for stage, _ in lines if stage.startswith("turn_summary,")]
        self.assertEqual(len(summaries), 1)
        self.assertEqual(
            summaries[0],
            "turn_summary,outcome=answered,answer_ms=1800,stt_ms=200,model_ms=900,tts_ms=700,"
            "lang=mixed-bn,end_silence_ms=812,weird=a_b_c_d",
        )
        self.assertNotIn(" ", summaries[0])

    def test_a_cancelled_turn_is_summarised_as_cancelled(self) -> None:
        lines: list[str] = []
        session = TurnLatencySession(lambda stage, _ms: lines.append(stage), clock=StepClock())
        session.mark("cancellation")
        # No end-of-speech mark in this turn: the summary says so instead of inventing a number.
        self.assertIn("turn_summary,outcome=cancelled,speech_end=missing", lines)

    def test_language_labels(self) -> None:
        self.assertEqual(language_label("what's the weather"), "en")
        self.assertEqual(language_label("তোমার দিন কেমন গেলো"), "bn")
        self.assertEqual(language_label("beta version পর্যন্ত পৌঁছানো"), "mixed-bn")
        self.assertEqual(language_label("कल सुबह याद दिलाना"), "hi")
        self.assertEqual(language_label("mujhe कल reminder दो please"), "mixed-hi")
        self.assertEqual(language_label("123"), "none")


if __name__ == "__main__":
    unittest.main()
