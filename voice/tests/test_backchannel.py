"""'Mm-hmm' while the user is mid-thought (owner request 2026-12-09; V6 2026-12-19)."""

from __future__ import annotations

import random
import sys
import types
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np

from voice.backchannel import ECHO_TAIL_SECONDS, Backchannel, language_of
from voice.config import VoiceSettings
from voice.local_conversation_audio import SileroVadMicrophoneCapture
from voice.phrases import BENGALI_LISTENING_PHRASES, HINDI_LISTENING_PHRASES, LISTENING_PHRASES, THINKING_PHRASES, PhrasePicker

BLOCK = 512
BLOCK_SECONDS = BLOCK / 16_000


class PolicyTests(unittest.TestCase):
    def make(self, **kwargs):
        played: list[str] = []

        def play(text: str) -> float:
            played.append(text)
            return 0.4

        return Backchannel(play, rng=random.Random(1), chance=1.0, **kwargs), played

    def test_quiet_until_the_user_has_talked_for_a_while(self) -> None:
        listener, played = self.make(first_after=6.0)
        self.assertEqual(listener(2.0), 0.0)
        self.assertEqual(listener(5.9), 0.0)
        self.assertEqual(played, [])
        self.assertAlmostEqual(listener(6.5), 0.4 + ECHO_TAIL_SECONDS)
        self.assertEqual(len(played), 1)
        self.assertIn(played[0], LISTENING_PHRASES)

    def test_not_at_every_pause(self) -> None:
        listener, played = self.make(first_after=6.0, min_gap=7.0)
        listener(6.5)
        self.assertEqual(listener(9.0), 0.0, "too soon after the last one")
        self.assertGreater(listener(14.0), 0.0)
        self.assertEqual(len(played), 2)
        self.assertNotEqual(played[0], played[1], "never the same sound twice in a row")

    def test_new_utterance_starts_fresh(self) -> None:
        listener, played = self.make(first_after=6.0, min_gap=7.0)
        listener(6.5)
        listener.reset()
        self.assertEqual(listener(3.0), 0.0)
        self.assertGreater(listener(6.2), 0.0)

    def test_at_most_two_per_turn_and_only_after_a_real_pause(self) -> None:
        # Reliability sprint P1-13: more conservative, so a breath is not answered with "mm-hmm".
        from voice.backchannel import HOLD_ACK_SECONDS

        listener, played = self.make(first_after=1.0, min_gap=1.0)
        for spoken in (2, 4, 6, 8, 10):
            listener(float(spoken))
        self.assertEqual(len(played), 2)
        self.assertGreaterEqual(HOLD_ACK_SECONDS, 0.7)
        self.assertLessEqual(Backchannel(lambda _t: 0.5).chance, 0.5)

    def test_the_sound_matches_the_language_of_the_last_words(self) -> None:
        heard = {"text": "আমি ভাবছিলাম যে"}
        listener, played = self.make(first_after=1.0, min_gap=1.0, max_per_turn=3, language=lambda: language_of(heard["text"]))
        listener(2.0)
        heard["text"] = "मैं सोच रहा था कि"
        listener(4.0)
        heard["text"] = "I was thinking that"
        listener(6.0)
        self.assertIn(played[0], BENGALI_LISTENING_PHRASES)
        self.assertIn(played[1], HINDI_LISTENING_PHRASES)
        self.assertIn(played[2], LISTENING_PHRASES)
        self.assertEqual((language_of(""), language_of("matlab ki")), ("en", "en"))

    def test_a_broken_language_check_falls_back_to_english(self) -> None:
        listener, played = self.make(first_after=1.0, language=lambda: 1 / 0)
        listener(2.0)
        self.assertIn(played[0], LISTENING_PHRASES)

    def test_off_switch_and_failures_never_break_the_turn(self) -> None:
        listener, played = self.make(first_after=0.0)
        self.assertEqual(listener(30.0), 0.0)
        self.assertEqual(played, [])

        def broken(_text: str) -> float:
            raise RuntimeError("speaker unplugged")

        self.assertEqual(Backchannel(broken, chance=1.0)(10.0), 0.0)

    def test_settings_default_on_and_longer_turns(self) -> None:
        settings = VoiceSettings.from_env({})
        self.assertEqual(settings.backchannel_after_ms, 6000)
        self.assertEqual(settings.max_utterance_seconds, 45.0)
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_BACKCHANNEL_MS": "0"}).backchannel_after_ms, 0)
        self.assertEqual(settings.describe()["backchannelMs"], 6000)


class PhraseTests(unittest.TestCase):
    def test_picker_never_repeats_back_to_back(self) -> None:
        for phrases in (LISTENING_PHRASES, THINKING_PHRASES, ("a", "a", "b")):
            picker = PhrasePicker(phrases, rng=random.Random(3))
            drawn = [picker.next() for _ in range(200)]
            self.assertTrue(all(a != b for a, b in zip(drawn, drawn[1:])), phrases)
            self.assertEqual(set(drawn), set(phrases))


class CountingVad:
    """Reports speech once loud audio arrives; ends the utterance after ``end_after`` fed blocks."""

    end_after = 0
    created: list["CountingVad"] = []

    def __init__(self, config, buffer_size_in_seconds=None) -> None:
        self.fed: list[np.ndarray] = []
        self.queue: list[types.SimpleNamespace] = []
        self.speech = False
        CountingVad.created.append(self)

    def accept_waveform(self, samples) -> None:
        samples = np.asarray(samples, dtype=np.float32)
        self.fed.append(samples)
        if float(np.max(np.abs(samples))) > 0.05:
            self.speech = True
        if len(self.fed) == CountingVad.end_after:
            self.queue.append(types.SimpleNamespace(start=0, samples=np.concatenate(self.fed)))

    def is_speech_detected(self) -> bool:
        return self.speech and not self.queue

    def empty(self) -> bool:
        return not self.queue

    @property
    def front(self):
        return self.queue[0]

    def pop(self) -> None:
        self.queue.pop(0)

    def flush(self) -> None:
        pass


def fake_sherpa() -> types.ModuleType:
    module = types.ModuleType("sherpa_onnx")

    class VadModelConfig:
        def __init__(self) -> None:
            self.silero_vad = types.SimpleNamespace()

        def validate(self) -> bool:
            return True

    module.VadModelConfig = VadModelConfig
    module.VoiceActivityDetector = CountingVad
    return module


class TalkWithPause:
    """``talk`` blocks of speech, ``pause`` quiet blocks, then speech again. Time = blocks read."""

    def __init__(self, talk: int, pause: int, more: int) -> None:
        rng = np.random.default_rng(11)
        loud = lambda n: (rng.standard_normal(n * BLOCK) * 0.1).astype(np.float32)
        quiet = np.zeros(pause * BLOCK, dtype=np.float32)
        self.audio = np.concatenate([loud(talk), quiet, loud(more)])
        self.index = 0

    def clock(self) -> float:
        return self.index * BLOCK_SECONDS

    def read(self):
        if self.index * BLOCK >= len(self.audio):
            return None
        block = self.audio[self.index * BLOCK:(self.index + 1) * BLOCK]
        self.index += 1
        return block


class CaptureTests(unittest.TestCase):
    def capture(self, source: TalkWithPause, on_pause, *, end_after: int):
        CountingVad.end_after = end_after
        CountingVad.created = []
        written: dict[str, np.ndarray] = {}
        soundfile = types.ModuleType("soundfile")

        def write(destination, samples, rate, subtype=None) -> None:
            written["audio"] = np.asarray(samples)
            Path(destination).write_bytes(b"wav")

        soundfile.write = write
        with TemporaryDirectory() as folder, patch.dict(sys.modules, {
            "sherpa_onnx": fake_sherpa(), "soundfile": soundfile, "sounddevice": types.ModuleType("sounddevice"),
        }):
            model = Path(folder) / "silero.onnx"
            model.write_bytes(b"m")
            capture = SileroVadMicrophoneCapture(
                model_path=model, silence_seconds=0.8, early_seconds=0.0, clock=source.clock,
                max_utterance_seconds=45.0,
            )
            capture.timeout_seconds = 1000.0
            capture.on_pause = on_pause
            capture._capture(Path(folder) / "utterance.wav", timeout_seconds=None, source=source)
        return written["audio"], CountingVad.created[0]

    def test_an_ordinary_breath_gets_no_mm_hmm(self) -> None:
        calls: list[float] = []
        talk, pause, more = 220, 15, 60  # ~7 s of talk, a ~0.5 s breath, more talk
        source = TalkWithPause(talk, pause, more)
        audio, vad = self.capture(source, lambda spoken: calls.append(spoken) or 0.5, end_after=talk + pause + 30)
        self.assertEqual(calls, [], "V6: only while waiting out an unfinished sentence")
        self.assertEqual(len(vad.fed), source.index)

    def test_no_pause_handler_keeps_the_old_capture(self) -> None:
        source = TalkWithPause(220, 15, 60)
        audio, vad = self.capture(source, None, end_after=260)
        self.assertEqual(len(vad.fed), source.index)
        self.assertEqual(len(audio), 260 * BLOCK)

    def test_handler_saying_no_changes_nothing(self) -> None:
        source = TalkWithPause(220, 15, 60)
        audio, vad = self.capture(source, lambda spoken: 0.0, end_after=260)
        self.assertEqual(len(vad.fed), source.index)


if __name__ == "__main__":
    unittest.main()


class PrecomputeTests(unittest.TestCase):
    def test_english_sounds_are_made_ahead_on_the_phrase_engine_and_wait_for_a_turn(self) -> None:
        # Reliability sprint P1-13 and P2-17: no synthesis mid-sentence; no caching during a turn.
        import types
        from pathlib import Path

        import numpy as np

        from voice.local_conversation_audio import KokoroMichaelAdapter

        generated: list[str] = []

        class Engine:
            def generate(self, text, _generation):
                generated.append(text)
                return types.SimpleNamespace(samples=np.full(240, 0.5, dtype=np.float32), sample_rate=24_000)

        adapter = KokoroMichaelAdapter(model_directory=Path("."))
        adapter._build_tts = lambda *_args: Engine()  # type: ignore[method-assign]
        adapter._generation_config = lambda *_args: types.SimpleNamespace(sid=3, speed=1.0)  # type: ignore[method-assign]
        busy = iter([True, True, False, False, False])
        adapter.cache_backchannels(["Mm-hmm.", "Okay."], wait_while=lambda: next(busy, False))
        self.assertEqual(generated, ["Mm-hmm.", "Okay."])
        samples, rate = adapter._backchannel_cache[("Mm-hmm.", "3", "1.0")]
        self.assertEqual(rate, 24_000)
        self.assertLessEqual(float(np.max(np.abs(samples))), 0.55 + 1e-6, "same soft level as play_backchannel")
        adapter.cache_backchannels(["Mm-hmm."])
        self.assertEqual(len(generated), 2, "already cached")
