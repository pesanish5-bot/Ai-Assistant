"""Early transcription: recognise speech while the end-of-speech wait runs.

A second, faster VAD inside the capture notices a likely end of speech
(~0.3 s of silence) and writes a snapshot; the snapshot is transcribed in the
background while the normal wait (0.8 s) finishes. The early transcript is used
only when the normal VAD's final utterance is covered by that snapshot, so a
user who keeps talking is never cut short.
"""

from __future__ import annotations

import sys
import threading
import types
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np

from voice.conversation import LocalConversationalVoicePipeline
from voice.early_transcript import EarlyTranscriber, snapshot_covers
from voice.interaction import TtsPlaybackGate
from voice.local_conversation_audio import SAMPLE_RATE, SileroVadMicrophoneCapture
from voice.tests.test_conversation import FakeCore, FakeTts, RecordingSink, StepClock

BLOCK = 512


class NamedStt:
    """Answers by file name, so concurrent early/final jobs stay deterministic."""

    def __init__(self, answers: dict[str, str], *, fail: set[str] | None = None) -> None:
        self.answers = answers
        self.fail = fail or set()
        self.paths: list[Path] = []
        self.lock = threading.Lock()

    def transcribe(self, audio_path: Path) -> str:
        with self.lock:
            self.paths.append(audio_path)
        if not audio_path.is_file():
            raise AssertionError("audio must exist while it is transcribed")
        if audio_path.name in self.fail:
            raise RuntimeError("private decoder details")
        return self.answers[audio_path.name]


class EarlyCapture:
    """Fake capture that takes snapshots like the real one."""

    supports_early_transcript = True

    def __init__(self, snapshots: list[str], *, covering: str | None) -> None:
        self.snapshots = snapshots
        self.covering = covering
        self.last_early_snapshot: Path | None = None
        self.calls = 0

    def capture(self, destination: Path, *, timeout_seconds=None, on_early=None, turn_end=None) -> None:
        self.calls += 1
        self.last_early_snapshot = None
        for name in self.snapshots:
            path = destination.with_name(name)
            path.write_bytes(b"snapshot")
            if on_early is not None:
                on_early(path)
        destination.write_bytes(b"final")
        if self.covering is not None:
            self.last_early_snapshot = destination.with_name(self.covering)


def pipeline_for(capture, stt, timings=None) -> tuple[LocalConversationalVoicePipeline, FakeCore]:
    core = FakeCore()
    gate = TtsPlaybackGate(post_playback_ms=0)
    pipeline = LocalConversationalVoicePipeline(
        capture=capture, stt=stt, core=core, tts=FakeTts(gate), events=RecordingSink(),
        tts_gate=gate, clock=StepClock(),
        timing_reporter=(lambda stage, ms: timings.append((stage, ms))) if timings is not None else None,
    )
    return pipeline, core


class SnapshotCoverageTests(unittest.TestCase):
    def test_snapshot_must_cover_the_final_utterance(self) -> None:
        tol = int(0.12 * SAMPLE_RATE)
        # Measured on Kokoro speech: the early segment ends ~0.02 s after the final one.
        self.assertTrue(snapshot_covers((18528, 49472), (18528, 49152), tol))
        # The user said one more word that only the final VAD kept.
        self.assertFalse(snapshot_covers((18528, 49472), (18528, 62000), tol))
        # The final utterance started much earlier than the snapshot.
        self.assertFalse(snapshot_covers((30000, 49472), (18528, 49152), tol))
        self.assertFalse(snapshot_covers(None, (18528, 49152), tol))


class EarlyTranscriberTests(unittest.TestCase):
    def test_result_is_the_transcript_of_that_exact_snapshot(self) -> None:
        with TemporaryDirectory() as folder:
            path = Path(folder) / "u.early1.wav"
            path.write_bytes(b"x")
            stt = NamedStt({"u.early1.wav": "what time is it"})
            early = EarlyTranscriber(stt.transcribe)
            early.submit(path)
            self.assertEqual(early.result_for(path, timeout=5.0), "what time is it")
            self.assertIsNone(early.result_for(None, timeout=0.1))
            self.assertIsNone(early.result_for(Path(folder) / "other.wav", timeout=0.1))

    def test_a_failed_early_job_returns_none_so_the_caller_falls_back(self) -> None:
        with TemporaryDirectory() as folder:
            path = Path(folder) / "u.early1.wav"
            path.write_bytes(b"x")
            early = EarlyTranscriber(NamedStt({}, fail={"u.early1.wav"}).transcribe)
            early.submit(path)
            self.assertIsNone(early.result_for(path, timeout=5.0))

    def test_only_the_newest_waiting_snapshot_is_transcribed(self) -> None:
        release = threading.Event()
        seen: list[str] = []

        def slow(path: Path) -> str:
            seen.append(path.name)
            if path.name == "a.wav":
                release.wait(5.0)
            return path.name

        with TemporaryDirectory() as folder:
            names = [Path(folder) / n for n in ("a.wav", "b.wav", "c.wav")]
            early = EarlyTranscriber(slow)
            early.submit(names[0])
            deadline = threading.Event()
            for _ in range(100):  # wait until a.wav is running
                if seen:
                    break
                deadline.wait(0.01)
            early.submit(names[1])
            early.submit(names[2])  # supersedes b.wav before it started
            release.set()
            self.assertEqual(early.result_for(names[2], timeout=5.0), "c.wav")
            self.assertIsNone(early.result_for(names[1], timeout=0.5))
            self.assertEqual(seen, ["a.wav", "c.wav"])


class ConversationUsesEarlyTranscriptTests(unittest.TestCase):
    def test_a_covering_snapshot_skips_the_second_transcription(self) -> None:
        timings: list[tuple[str, int]] = []
        stt = NamedStt({"utterance.early1.wav": "what time is it", "utterance.wav": "unused"})
        capture = EarlyCapture(["utterance.early1.wav"], covering="utterance.early1.wav")
        pipeline, core = pipeline_for(capture, stt, timings)
        pipeline.run_once()
        self.assertEqual([p.name for p in stt.paths], ["utterance.early1.wav"])
        self.assertEqual(core.messages, ["what time is it"])
        stages = [stage for stage, _ in timings]
        self.assertIn("stt_early_hit", stages)
        self.assertIn("mark_final_transcript", stages)

    def test_speech_after_the_snapshot_uses_the_final_audio(self) -> None:
        timings: list[tuple[str, int]] = []
        stt = NamedStt({"utterance.early1.wav": "what time", "utterance.wav": "what time is it in Tokyo"})
        capture = EarlyCapture(["utterance.early1.wav"], covering=None)
        pipeline, core = pipeline_for(capture, stt, timings)
        pipeline.run_once()
        self.assertEqual(core.messages, ["what time is it in Tokyo"])
        self.assertIn("utterance.wav", [p.name for p in stt.paths])
        self.assertIn("stt_early_miss", [stage for stage, _ in timings])

    def test_a_failed_early_job_falls_back_to_the_final_audio(self) -> None:
        stt = NamedStt({"utterance.wav": "set a timer"}, fail={"utterance.early1.wav"})
        capture = EarlyCapture(["utterance.early1.wav"], covering="utterance.early1.wav")
        pipeline, core = pipeline_for(capture, stt)
        pipeline.run_once()
        self.assertEqual(core.messages, ["set a timer"])

    def test_the_newest_covering_snapshot_is_the_one_used(self) -> None:
        stt = NamedStt({
            "utterance.early1.wav": "remind me",
            "utterance.early2.wav": "remind me to call home",
            "utterance.wav": "unused",
        })
        capture = EarlyCapture(["utterance.early1.wav", "utterance.early2.wav"], covering="utterance.early2.wav")
        pipeline, core = pipeline_for(capture, stt)
        pipeline.run_once()
        self.assertEqual(core.messages, ["remind me to call home"])
        self.assertNotIn("utterance.wav", [p.name for p in stt.paths])


# --- the real capture loop, with sherpa/sounddevice/soundfile faked -------------


class ScriptedVad:
    """Emits scripted segments after a given number of accepted blocks."""

    scripts: dict[float, dict[int, tuple[int, int]]] = {}
    created: list[float] = []
    #: Block counts at which a VAD with that silence reports speech in progress.
    active: dict[float, set[int]] = {}

    def __init__(self, config, buffer_size_in_seconds: float) -> None:
        self.silence = config.silero_vad.min_silence_duration
        ScriptedVad.created.append(self.silence)
        self.script = dict(ScriptedVad.scripts.get(self.silence, {}))
        self.blocks = 0
        self.samples: list[np.ndarray] = []
        self.queue: list[types.SimpleNamespace] = []

    def accept_waveform(self, samples) -> None:
        self.samples.append(np.asarray(samples, dtype=np.float32))
        self.blocks += 1
        if self.blocks in self.script:
            start, end = self.script.pop(self.blocks)
            audio = np.concatenate(self.samples)[start:end]
            self.queue.append(types.SimpleNamespace(start=start, samples=audio))

    def is_speech_detected(self) -> bool:
        return self.blocks in ScriptedVad.active.get(self.silence, set())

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
    module.VoiceActivityDetector = ScriptedVad
    return module


class FakeSoundfile(types.ModuleType):
    def __init__(self) -> None:
        super().__init__("soundfile")
        self.written: dict[str, np.ndarray] = {}

    def write(self, destination, samples, rate, subtype=None) -> None:
        self.written[Path(destination).name] = np.asarray(samples)
        Path(destination).write_bytes(b"wav")


class Speech:
    """A block source: loud speech blocks, so _validate_speech accepts them."""

    def __init__(self, blocks: int) -> None:
        rng = np.random.default_rng(7)
        self.audio = (rng.standard_normal(blocks * BLOCK) * 0.1).astype(np.float32)
        self.index = 0

    def read(self):
        if self.index * BLOCK >= len(self.audio):
            return None
        block = self.audio[self.index * BLOCK:(self.index + 1) * BLOCK]
        self.index += 1
        return block


class CaptureSnapshotTests(unittest.TestCase):
    def run_capture(self, scripts, *, blocks=60, early_seconds=0.3, hold_seconds=0.0, turn_end=None,
                    active=None, consumed=None):
        ScriptedVad.scripts = scripts
        ScriptedVad.created = []
        ScriptedVad.active = active or {}
        sound = FakeSoundfile()
        early: list[str] = []
        with TemporaryDirectory() as folder, patch.dict(sys.modules, {
            "sherpa_onnx": fake_sherpa(), "soundfile": sound, "sounddevice": types.ModuleType("sounddevice"),
        }):
            model = Path(folder) / "silero.onnx"
            model.write_bytes(b"m")
            capture = SileroVadMicrophoneCapture(
                model_path=model, silence_seconds=0.8, early_seconds=early_seconds, clock=StepClock(),
                hold_seconds=hold_seconds,
            )
            capture.timeout_seconds = 1000.0
            capture.on_pause = getattr(CaptureSnapshotTests, "on_pause", None)
            destination = Path(folder) / "utterance.wav"
            source = Speech(blocks)
            capture._capture(
                destination, timeout_seconds=None, source=source,
                on_early=lambda path: early.append(path.name),
                turn_end=None if turn_end is None else (lambda path: turn_end(path.name)),
            )
            if consumed is not None:
                consumed.append(source.index)
            snapshot = capture.last_early_snapshot.name if capture.last_early_snapshot else None
        return early, snapshot, sound.written, ScriptedVad.created

    def test_one_pause_gives_one_snapshot_that_matches_the_final_utterance(self) -> None:
        early, snapshot, written, created = self.run_capture({
            0.3: {40: (2 * BLOCK, 30 * BLOCK)},
            0.8: {50: (2 * BLOCK, 30 * BLOCK - 300)},
        })
        self.assertEqual(sorted(created), [0.3, 0.8])
        self.assertEqual(early, ["utterance.early1.wav"])
        self.assertEqual(snapshot, "utterance.early1.wav")
        self.assertEqual(len(written["utterance.early1.wav"]), 28 * BLOCK)

    def test_speech_after_a_pause_extends_the_next_snapshot(self) -> None:
        early, snapshot, written, _ = self.run_capture({
            0.3: {20: (2 * BLOCK, 14 * BLOCK), 45: (16 * BLOCK, 36 * BLOCK)},
            0.8: {55: (2 * BLOCK, 36 * BLOCK)},
        })
        self.assertEqual(early, ["utterance.early1.wav", "utterance.early2.wav"])
        self.assertEqual(snapshot, "utterance.early2.wav")
        # Contiguous from the first segment's start, pause included, like the final utterance.
        self.assertEqual(len(written["utterance.early2.wav"]), 34 * BLOCK)

    def test_a_word_only_the_final_vad_kept_invalidates_the_snapshot(self) -> None:
        early, snapshot, _written, _ = self.run_capture({
            0.3: {30: (2 * BLOCK, 20 * BLOCK)},
            0.8: {50: (2 * BLOCK, 40 * BLOCK)},
        })
        self.assertEqual(early, ["utterance.early1.wav"])
        self.assertIsNone(snapshot)

    def test_disabled_early_transcription_runs_one_vad_and_takes_no_snapshot(self) -> None:
        early, snapshot, _written, created = self.run_capture({
            0.3: {40: (2 * BLOCK, 30 * BLOCK)},
            0.8: {50: (2 * BLOCK, 30 * BLOCK)},
        }, early_seconds=0.0)
        self.assertEqual(created, [0.8])
        self.assertEqual(early, [])
        self.assertIsNone(snapshot)

    def test_a_too_short_snapshot_is_not_offered(self) -> None:
        early, snapshot, _written, _ = self.run_capture({
            0.3: {10: (2 * BLOCK, 2 * BLOCK + 2000)},  # 0.125 s: "um"
            0.8: {50: (2 * BLOCK, 30 * BLOCK)},
        })
        self.assertEqual(early, [])
        self.assertIsNone(snapshot)


class CaptureHoldTests(unittest.TestCase):
    """V2: an unfinished-sounding pause keeps the microphone open, up to the hold limit."""

    run_capture = CaptureSnapshotTests.run_capture

    def test_mm_hmm_once_while_holding_an_unfinished_sentence_and_its_time_is_not_heard(self) -> None:
        calls: list[float] = []
        plain: list[int] = []
        acked: list[int] = []
        self.run_capture(self.ONE_PAUSE, hold_seconds=2.0, consumed=plain, turn_end=lambda _name: "unfinished")
        on_pause = lambda spoken: calls.append(spoken) or 0.5
        CaptureSnapshotTests.on_pause = on_pause
        try:
            _early, _snapshot, written, created = self.run_capture(
                self.ONE_PAUSE, hold_seconds=2.0, consumed=acked, turn_end=lambda _name: "unfinished",
            )
        finally:
            del CaptureSnapshotTests.on_pause
        self.assertEqual(len(calls), 1, "one sound for one hold")
        self.assertGreater(acked[0], plain[0], "the sound's time does not use up the hold")
        self.assertEqual(len(written["utterance.wav"]), 12 * BLOCK)

    def test_no_mm_hmm_for_a_finished_sentence_or_text_not_ready(self) -> None:
        calls: list[float] = []
        CaptureSnapshotTests.on_pause = lambda spoken: calls.append(spoken) or 0.5
        try:
            self.run_capture(self.ONE_PAUSE, hold_seconds=2.0, turn_end=lambda _name: "finished")
            self.run_capture(self.ONE_PAUSE, hold_seconds=2.0, turn_end=lambda _name: None)
        finally:
            del CaptureSnapshotTests.on_pause
        self.assertEqual(calls, [])

    ONE_PAUSE = {
        0.3: {20: (2 * BLOCK, 14 * BLOCK)},
        0.8: {30: (2 * BLOCK, 14 * BLOCK)},
    }

    def test_a_finished_sentence_is_answered_at_the_normal_wait(self) -> None:
        consumed: list[int] = []
        asked: list[str] = []
        _early, snapshot, written, _ = self.run_capture(
            self.ONE_PAUSE, hold_seconds=2.0, consumed=consumed,
            turn_end=lambda name: asked.append(name) or "finished",
        )
        self.assertEqual(consumed, [30])
        self.assertEqual(asked, ["utterance.early1.wav"])
        self.assertEqual(snapshot, "utterance.early1.wav")
        self.assertEqual(len(written["utterance.wav"]), 12 * BLOCK)

    def test_an_unfinished_sentence_waits_until_the_hold_limit_then_answers(self) -> None:
        consumed: list[int] = []
        _early, snapshot, written, _ = self.run_capture(
            self.ONE_PAUSE, hold_seconds=2.0, consumed=consumed, turn_end=lambda _name: "unfinished",
        )
        self.assertGreater(consumed[0], 31)  # kept listening after the normal wait
        self.assertLess(consumed[0], 60)  # but not until the audio ran out: a hard limit
        self.assertEqual(snapshot, "utterance.early1.wav")
        self.assertEqual(len(written["utterance.wav"]), 12 * BLOCK)

    def test_an_unclear_ending_waits_a_little_longer_but_not_the_whole_hold(self) -> None:
        unsure: list[int] = []
        unfinished: list[int] = []
        self.run_capture(self.ONE_PAUSE, hold_seconds=2.0, consumed=unsure, turn_end=lambda _name: "unsure")
        self.run_capture(self.ONE_PAUSE, hold_seconds=2.0, consumed=unfinished, turn_end=lambda _name: "unfinished")
        self.assertGreater(unsure[0], 31)
        self.assertLess(unsure[0], unfinished[0])

    def test_a_pause_in_a_long_turn_gets_the_same_extra_wait(self) -> None:
        consumed: list[int] = []
        with patch("voice.local_conversation_audio.LONG_TURN_SECONDS", 0.1):
            self.run_capture(self.ONE_PAUSE, hold_seconds=2.0, consumed=consumed, turn_end=lambda _name: "finished")
        self.assertGreater(consumed[0], 31)

    def test_text_not_ready_holds_and_a_finished_verdict_then_answers_at_once(self) -> None:
        verdicts = iter([None, None, "finished"])
        consumed: list[int] = []
        self.run_capture(
            self.ONE_PAUSE, hold_seconds=3.0, consumed=consumed, turn_end=lambda _name: next(verdicts, "finished"),
        )
        self.assertEqual(consumed, [32])

    def test_speech_after_an_unfinished_pause_joins_the_same_turn(self) -> None:
        verdicts = {"utterance.early1.wav": "unfinished", "utterance.early2.wav": "finished"}
        _early, snapshot, written, _ = self.run_capture({
            0.3: {20: (2 * BLOCK, 14 * BLOCK), 45: (36 * BLOCK, 40 * BLOCK)},
            0.8: {30: (2 * BLOCK, 14 * BLOCK), 50: (36 * BLOCK, 40 * BLOCK)},
        }, hold_seconds=3.0, turn_end=verdicts.get, active={0.8: set(range(31, 50))})
        # One utterance from the first word to the last, pause included.
        self.assertEqual(len(written["utterance.wav"]), 38 * BLOCK)
        self.assertEqual(snapshot, "utterance.early2.wav")

    def test_audio_that_ends_during_a_hold_still_answers_what_was_said(self) -> None:
        _early, _snapshot, written, _ = self.run_capture(
            self.ONE_PAUSE, blocks=33, hold_seconds=3.0, turn_end=lambda _name: "unfinished",
        )
        self.assertEqual(len(written["utterance.wav"]), 12 * BLOCK)

    def test_hold_off_never_asks_about_the_text(self) -> None:
        asked: list[str] = []
        consumed: list[int] = []
        self.run_capture(self.ONE_PAUSE, hold_seconds=0.0, consumed=consumed,
                         turn_end=lambda name: asked.append(name) or "unfinished")
        self.assertEqual(asked, [])
        self.assertEqual(consumed, [30])


class TurnEndHookTests(unittest.TestCase):
    def test_the_pipeline_classifies_the_early_text_once_it_is_ready(self) -> None:
        with TemporaryDirectory() as folder:
            ready, waiting = Path(folder) / "u.early1.wav", Path(folder) / "u.early2.wav"
            ready.write_bytes(b"x")
            release = threading.Event()

            def transcribe(path: Path) -> str:
                if path == waiting:
                    release.wait(5.0)
                return "I was thinking and" if path == ready else "What time is it?"

            pipeline, _core = pipeline_for(EarlyCapture([], covering=None), NamedStt({}))
            pipeline._early = EarlyTranscriber(transcribe)
            pipeline._early.submit(ready)
            pipeline._early.result_for(ready, timeout=5.0)
            self.assertEqual(pipeline._turn_end(ready), "unfinished")
            pipeline._early.submit(waiting)
            self.assertIsNone(pipeline._turn_end(waiting))
            release.set()
            pipeline._early.result_for(waiting, timeout=5.0)
            self.assertEqual(pipeline._turn_end(waiting), "finished")
            self.assertEqual(pipeline._turn_end(Path(folder) / "never.wav"), "unsure")


if __name__ == "__main__":
    unittest.main()
