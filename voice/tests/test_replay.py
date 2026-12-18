from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from voice.replay import char_error_rate, endpoint_report, hold_endpoint, load_manifest, run, vad_segments


class FakeVad:
    """Reports a segment for every run of non-zero samples longer than the silence."""

    def __init__(self, silence_samples: int) -> None:
        self.silence_samples = silence_samples
        self.queue: list[SimpleNamespace] = []
        self.position = 0
        self.start: int | None = None
        self.quiet = 0

    def accept_waveform(self, window) -> None:
        for value in window:
            if value:
                if self.start is None:
                    self.start = self.position
                self.quiet = 0
            elif self.start is not None:
                self.quiet += 1
                if self.quiet >= self.silence_samples:
                    self._close()
            self.position += 1

    def _close(self) -> None:
        end = self.position - self.quiet + 1
        self.queue.append(SimpleNamespace(start=self.start, samples=[1] * (end - self.start)))
        self.start, self.quiet = None, 0

    def flush(self) -> None:
        if self.start is not None:
            self.quiet = 0
            self.position += 0
            end = self.position
            self.queue.append(SimpleNamespace(start=self.start, samples=[1] * (end - self.start)))
            self.start = None

    def empty(self) -> bool:
        return not self.queue

    @property
    def front(self):
        return self.queue[0]

    def pop(self) -> None:
        self.queue.pop(0)


def speech(seconds: float) -> list[float]:
    return [0.5] * int(seconds * 16_000)


def silence(seconds: float) -> list[float]:
    return [0.0] * int(seconds * 16_000)


class ReplayTests(unittest.TestCase):
    def test_a_mid_sentence_pause_longer_than_the_silence_is_a_premature_commit(self) -> None:
        clip = speech(1.0) + silence(1.2) + speech(0.8) + silence(1.0)
        segments = vad_segments(clip, FakeVad(int(0.8 * 16_000)))
        self.assertEqual(len(segments), 2)
        commit, pauses, premature = endpoint_report(segments, 0.8)
        self.assertTrue(premature)
        self.assertAlmostEqual(commit, 1.8, places=2)  # first speech end + 0.8 s wait
        self.assertEqual(len(pauses), 1)
        self.assertAlmostEqual(pauses[0], 1.2, places=1)

    def test_a_short_pause_is_not_premature(self) -> None:
        clip = speech(1.0) + silence(0.5) + speech(0.8) + silence(1.0)
        commit, pauses, premature = endpoint_report(vad_segments(clip, FakeVad(int(0.8 * 16_000))), 0.8)
        self.assertFalse(premature)
        self.assertEqual(pauses, [])
        self.assertEqual(endpoint_report([], 0.8), (None, [], False))

    def test_the_hold_keeps_unfinished_pauses_in_one_turn_up_to_its_limit(self) -> None:
        def verdicts(*items):
            return lambda index: items[index]

        # Unfinished, 1.2 s pause, then finished: one turn, answered at the normal wait.
        self.assertEqual(hold_endpoint([1.2], verdicts(("unfinished", 0.6), ("finished", 0.6)), base_s=0.8, hold_s=2.0),
                         (False, 0.8, ["unfinished", "finished"]))
        # A pause past the hold limit is still cut.
        self.assertTrue(hold_endpoint([1.9], verdicts(("unfinished", 0.6), ("finished", 0.6)), base_s=0.8, hold_s=2.0)[0])
        # A finished verdict commits at the normal wait, as before.
        self.assertTrue(hold_endpoint([1.2], verdicts(("finished", 0.6), ("finished", 0.6)), base_s=0.8, hold_s=2.0)[0])
        # Text that is late but finished answers when it arrives; unfinished text waits the full hold.
        self.assertEqual(hold_endpoint([], verdicts(("finished", 1.1)), base_s=0.8, hold_s=2.0)[1], 1.1)
        self.assertEqual(hold_endpoint([], verdicts(("unfinished", 0.5)), base_s=0.8, hold_s=2.0)[1], 2.0)
        # Hold off: exactly the old rule.
        self.assertEqual(hold_endpoint([1.2], verdicts(("unfinished", 0.6)), base_s=0.8, hold_s=0.0), (True, None, ["unfinished"]))

    def test_character_error_rate_works_for_bengali_and_ignores_punctuation(self) -> None:
        self.assertEqual(char_error_rate("তোমার দিন কেমন গেলো?", "তোমার দিন কেমন গেলো"), 0.0)
        self.assertGreater(char_error_rate("তোমার দিন কেমন গেলো", "তোমার দিন কেমন"), 0.1)
        self.assertEqual(char_error_rate("Hello, World!", "hello world"), 0.0)
        self.assertIsNone(char_error_rate("", "anything"))

    def test_manifest_rules_and_a_full_run_with_fakes(self) -> None:
        import numpy as np
        import soundfile as sf

        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            with self.assertRaises(FileNotFoundError):
                load_manifest(folder)
            sf.write(folder / "a.wav", np.array(speech(1.0) + silence(1.2) + speech(0.6) + silence(1.0), dtype=np.float32), 16_000)
            sf.write(folder / "b.wav", np.array(speech(1.0) + silence(1.0), dtype=np.float32), 16_000)
            (folder / "clips.tsv").write_text(
                "file\tkind\tlang\ttext\n"
                "a.wav\tunfinished\tbn\tআমি ভাবছিলাম মানে কালকের কথা\n"
                "b.wav\tcomplete\ten\tWhat time is it\n",
                encoding="utf-8",
            )

            class FakeStt:
                def transcribe(self, path: Path) -> str:
                    return "আমি ভাবছিলাম মানে" if path.name.startswith("a.") else "what time is it"

            results, summary = run(
                folder, models=["small"], end_silence_ms=800,
                make_vad=lambda seconds: FakeVad(int(seconds * 16_000)), make_stt=lambda _model: FakeStt(),
                hold_ms=2000,
            )
            # The first part of a.wav is heard as "...মানে": unfinished, so the 1.2 s pause is held.
            self.assertEqual([result.hold_premature for result in results], [False, False])
            self.assertEqual(results[0].hold_decisions[0], "unfinished")
            self.assertEqual(summary["hold_unfinished_premature_rate"], 0.0)
            self.assertEqual([result.premature for result in results], [True, False])
            self.assertEqual(summary["unfinished_premature_rate"], 1.0)
            self.assertEqual(summary["complete_premature_rate"], 0.0)
            self.assertEqual(summary["endpoint_wait_s_median"], 0.8)
            self.assertEqual(summary["small_en_cer"], 0.0)
            self.assertGreater(summary["small_bn_cer"], 0.0)
            self.assertEqual(results[0].heard["small"]["heard_lang"], "bn")

            (folder / "clips.tsv").write_text("file\tkind\tlang\ttext\nb.wav\tchatter\ten\t\n", encoding="utf-8")
            with self.assertRaises(ValueError):
                load_manifest(folder)


if __name__ == "__main__":
    unittest.main()
