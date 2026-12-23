from __future__ import annotations

import unittest
import threading
import time
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from voice.conversation import (
    ConversationMode,
    DoubleClapListeningSession,
    LocalConversationalVoicePipeline,
    UtteranceTimeoutError,
    VoiceConversationStoppedError,
    VoiceMicrophoneError,
    VoicePipelineError,
    VoicePipelineStage,
    WakeWordParser,
)
from voice.windows_activation import ConversationStoppedError
from voice.interaction import EventName, InteractionEvent, TtsPlaybackGate
from voice.local_conversation_audio import FasterWhisperSmallAdapter, KokoroMichaelAdapter, MICHAEL_SPEAKER_ID


class StepClock:
    def __init__(self) -> None:
        self.value = 1.0

    def __call__(self) -> float:
        current = self.value
        self.value += 0.1
        return current


class RecordingSink:
    def __init__(self) -> None:
        self.events: list[InteractionEvent] = []

    def publish(self, event: InteractionEvent) -> None:
        self.events.append(event)


class FakeCapture:
    def __init__(self, error: Exception | None = None) -> None:
        self.error = error
        self.paths: list[Path] = []
        self.timeouts: list[float | None] = []

    def capture(self, destination: Path, *, timeout_seconds: float | None = None) -> None:
        self.paths.append(destination)
        self.timeouts.append(timeout_seconds)
        if self.error:
            raise self.error
        destination.write_bytes(b"temporary conversational audio")


class QueueStt:
    def __init__(self, *transcripts: str, error: Exception | None = None) -> None:
        self.transcripts = list(transcripts)
        self.error = error
        self.paths: list[Path] = []

    def transcribe(self, audio_path: Path) -> str:
        self.paths.append(audio_path)
        if not audio_path.is_file():
            raise AssertionError("temporary WAV must exist during transcription")
        if self.error:
            raise self.error
        return self.transcripts.pop(0)


class FakeCore:
    def __init__(self, response: str = "Here is your plan.", error: Exception | None = None) -> None:
        self.response = response
        self.error = error
        self.messages: list[str] = []

    def execute(self, message: str) -> str:
        self.messages.append(message)
        if self.error:
            raise self.error
        return self.response


class FakeTts:
    def __init__(self, gate: TtsPlaybackGate, error: Exception | None = None) -> None:
        self.gate = gate
        self.error = error
        self.messages: list[str] = []
        self.was_gated: list[bool] = []

    def speak(self, text: str) -> None:
        self.messages.append(text)
        self.was_gated.append(self.gate.is_suppressed(0.0))
        if self.error:
            raise self.error


def make_pipeline(
    *,
    capture: FakeCapture,
    stt: QueueStt,
    core: FakeCore,
    tts_error: Exception | None = None,
    conversation_allowed=None,
) -> tuple[LocalConversationalVoicePipeline, RecordingSink, FakeTts, TtsPlaybackGate]:
    sink = RecordingSink()
    gate = TtsPlaybackGate(post_playback_ms=0)
    tts = FakeTts(gate, tts_error)
    pipeline = LocalConversationalVoicePipeline(
        capture=capture,
        stt=stt,
        core=core,
        tts=tts,
        events=sink,
        tts_gate=gate,
        conversation_allowed=conversation_allowed,
        clock=StepClock(),
    )
    return pipeline, sink, tts, gate


class ConversationalVoiceTests(unittest.TestCase):
    def test_spoken_stop_signals_the_local_pc_plan(self) -> None:
        pipeline, sink, _, _ = make_pipeline(
            capture=FakeCapture(), stt=QueueStt("Bakshi, stop", "Explain how to stop a timer"), core=FakeCore(),
        )
        pipeline.run_once(ConversationMode.WAKE_WORD)
        pipeline.run_once(ConversationMode.DIRECT)
        stops = [event for event in sink.events if event.name is EventName.VOICE_CANCELLED]
        self.assertEqual([dict(event.payload) for event in stops], [{"reason": "pc_plan_stop"}])

    def test_initial_capture_timeout_speaks_retry_but_silent_followup_exits_quietly(self) -> None:
        pipeline, _, tts, _ = make_pipeline(
            capture=FakeCapture(error=UtteranceTimeoutError("no speech")),
            stt=QueueStt(), core=FakeCore(),
        )
        result = pipeline.run_once(ConversationMode.DOUBLE_CLAP)
        self.assertFalse(result.accepted)
        self.assertEqual(tts.messages, ["I didn't catch that. Please say Bakshi and try again."])
        with self.assertRaises(UtteranceTimeoutError):
            pipeline.run_once(ConversationMode.DIRECT, capture_timeout_seconds=8.0)
        self.assertEqual(len(tts.messages), 1)

    def test_initial_stt_failure_speaks_retry_and_logs_only_error_types(self) -> None:
        pipeline, _, tts, _ = make_pipeline(
            capture=FakeCapture(), stt=QueueStt(error=RuntimeError("private audio details")),
            core=FakeCore(),
        )
        diagnostics: list[str] = []
        pipeline.timing_reporter = lambda stage, _duration: diagnostics.append(stage)
        result = pipeline.run_once(ConversationMode.DOUBLE_CLAP)
        self.assertFalse(result.accepted)
        self.assertEqual(tts.messages, ["I had trouble hearing that. Please try again."])
        self.assertIn("failure_transcription_RuntimeError_None", diagnostics)
        self.assertNotIn("private audio details", " ".join(diagnostics))

    def test_static_environment_flag_does_not_verify_a_live_speaker(self) -> None:
        with patch.dict(os.environ, {"BAKSHI_SPEAKER_SESSION_VERIFIED": "1"}):
            pipeline, _, _, _ = make_pipeline(capture=FakeCapture(), stt=QueueStt(), core=FakeCore())
            self.assertFalse(pipeline.speaker_verified())

    def test_kokoro_prewarm_and_speech_share_one_model_load(self) -> None:
        adapter = KokoroMichaelAdapter(model_directory=Path("."))
        loaded = object()
        loads: list[int] = []
        errors: list[Exception] = []

        def fake_load(_sherpa: object) -> object:
            if adapter._tts is None:
                loads.append(1)
                time.sleep(0.03)
                adapter._tts = loaded
            return adapter._tts

        sherpa = SimpleNamespace(GenerationConfig=lambda: SimpleNamespace())
        with (
            patch.dict("sys.modules", {"sherpa_onnx": sherpa, "sounddevice": SimpleNamespace()}),
            patch.object(adapter, "_load_tts", side_effect=fake_load),
            patch.object(adapter, "_stream_generated_audio") as stream,
        ):
            def prewarm() -> None:
                try:
                    adapter.prewarm()
                except Exception as error:
                    errors.append(error)

            worker = threading.Thread(target=prewarm)
            worker.start()
            adapter.speak("Hello.")
            worker.join(1)

        self.assertFalse(worker.is_alive())
        self.assertEqual(errors, [])
        self.assertEqual(len(loads), 1)
        self.assertIs(adapter._tts, loaded)
        stream.assert_called_once()

    def test_model_load_times_exclude_the_synthetic_voice_warmup(self) -> None:
        tick = [0.0]
        model = object()

        def load(*_args):
            tick[0] += 0.3
            return model

        def decode(*_args):
            tick[0] += 2
            return ""

        stt = FasterWhisperSmallAdapter(model_root=Path("."), device="cpu")
        tts = KokoroMichaelAdapter(model_directory=Path("."))
        speaker = SimpleNamespace(generate=decode)
        with (
            patch.dict("sys.modules", {"sherpa_onnx": SimpleNamespace()}),
            patch("voice.local_conversation_audio.time.perf_counter", side_effect=lambda: tick[0]),
            patch.object(stt, "_load_model", side_effect=load),
            patch.object(stt, "_infer", side_effect=decode),
            patch.object(tts, "_load_tts", side_effect=lambda *args: (load(*args), speaker)[1]),
            patch.object(tts, "_generation_config", return_value=object()),
        ):
            self.assertEqual(stt.prewarm(), 300)
            self.assertEqual(tts.prewarm(), 300)
            self.assertAlmostEqual(tick[0], 4.6)

    def test_speech_model_choice_is_explicit_and_bounded(self) -> None:
        self.assertEqual(FasterWhisperSmallAdapter(model_root=Path("."), model_size="base").model_size, "base")
        self.assertEqual(FasterWhisperSmallAdapter(model_root=Path(".")).model_size, "small")
        self.assertEqual(FasterWhisperSmallAdapter(model_root=Path("."), model_size="turbo").model_size, "large-v3-turbo")
        with self.assertRaises(ValueError):
            FasterWhisperSmallAdapter(model_root=Path("."), model_size="tiny")

    def test_transcription_biases_toward_wake_word_without_rewriting(self) -> None:
        seen: dict[str, object] = {}

        class Model:
            def transcribe(self, _path, **options):
                seen.update(options)
                return [SimpleNamespace(text="Bakhshi what time is it", no_speech_prob=0.1, avg_logprob=-0.3)], None

        adapter = FasterWhisperSmallAdapter(model_root=Path("."))
        with patch.object(adapter, "_load_model", return_value=Model()):
            self.assertEqual(adapter.transcribe(Path("unused.wav")), "Bakhshi what time is it")
        self.assertEqual(seen.get("hotwords"), "Bakshi")
        with self.assertRaises(ValueError):
            FasterWhisperSmallAdapter(model_root=Path("."), device="invalid")

    def test_cuda_inference_failure_falls_back_to_cpu_once(self) -> None:
        class BrokenGpu:
            def transcribe(self, *_args, **_kwargs):
                raise RuntimeError("GPU driver failed")

        class WorkingCpu:
            def transcribe(self, *_args, **_kwargs):
                return [SimpleNamespace(text="How are you?", no_speech_prob=0.1, avg_logprob=-0.2)], None

        adapter = FasterWhisperSmallAdapter(model_root=Path("."))
        gpu, cpu = BrokenGpu(), WorkingCpu()
        adapter._active_device = "cuda"
        with patch.object(adapter, "_load_model", side_effect=[gpu, cpu]):
            self.assertEqual(adapter.transcribe(Path("unused.wav")), "How are you?")
        self.assertTrue(adapter._gpu_unavailable)

    def test_forced_cuda_failure_does_not_silently_change_device(self) -> None:
        class BrokenGpu:
            def transcribe(self, *_args, **_kwargs):
                raise RuntimeError("GPU driver failed")

        adapter = FasterWhisperSmallAdapter(model_root=Path("."), device="cuda")
        adapter._active_device = "cuda"
        with patch.object(adapter, "_load_model", return_value=BrokenGpu()):
            with self.assertRaises(VoicePipelineError):
                adapter.transcribe(Path("unused.wav"))
        self.assertFalse(adapter._gpu_unavailable)

    def test_activation_allows_bounded_follow_up_without_repeating_wake_word(self) -> None:
        class FollowUpCapture(FakeCapture):
            def capture(self, destination: Path, *, timeout_seconds: float | None = None) -> None:
                if len(self.paths) == 2:
                    self.paths.append(destination)
                    self.timeouts.append(timeout_seconds)
                    raise UtteranceTimeoutError("no follow-up speech")
                super().capture(destination, timeout_seconds=timeout_seconds)

        capture = FollowUpCapture()
        core = FakeCore()
        pipeline, _sink, tts, _gate = make_pipeline(
            capture=capture,
            stt=QueueStt("Hello Bakshi", "And what next?"),
            core=core,
        )
        delays: list[float] = []
        session = DoubleClapListeningSession(
            pipeline, max_follow_ups=3, follow_up_timeout_seconds=7.0,
            sleeper=delays.append,
        )
        session.start(1.0)

        self.assertEqual(core.messages, ["Hello Bakshi", "And what next?"])
        self.assertEqual(len(tts.messages), 2)
        self.assertEqual(capture.timeouts, [None, 7.0, 7.0])
        self.assertEqual(delays, [0.0, 0.0])

    def test_full_wake_phrase_skips_second_capture_and_reaches_core(self) -> None:
        capture = FakeCapture()
        core = FakeCore("I can check that for you.")
        pipeline, _sink, tts, _gate = make_pipeline(
            capture=capture, stt=QueueStt(), core=core,
        )
        session = DoubleClapListeningSession(
            pipeline,
            max_follow_ups=0,
            pending_wake_transcript=lambda timestamp: (
                "Bakshi, when is the match between Brazil and India?" if timestamp == 12.0 else None
            ),
        )
        session.start(12.0)
        self.assertEqual(capture.paths, [])
        self.assertEqual(core.messages, ["when is the match between Brazil and India?"])
        self.assertEqual(tts.messages, ["I can check that for you."])

    def test_repeated_wake_words_do_not_call_the_core_or_speak(self) -> None:
        core = FakeCore()
        pipeline, _sink, tts, _gate = make_pipeline(
            capture=FakeCapture(), stt=QueueStt(), core=core,
        )
        result = pipeline.run_preheard("Bakshi, Bakshi")
        self.assertFalse(result.accepted)
        self.assertEqual(core.messages, [])
        self.assertEqual(tts.messages, [])

    def test_no_follow_up_after_an_unaccepted_first_utterance(self) -> None:
        capture = FakeCapture()
        pipeline, _sink, _tts, _gate = make_pipeline(
            capture=capture, stt=QueueStt(""), core=FakeCore(),
        )
        session = DoubleClapListeningSession(pipeline, sleeper=lambda _seconds: self.fail("unexpected follow-up"))
        session.start(1.0)
        self.assertEqual(len(capture.paths), 1)

    def test_voice_stage_timings_contain_only_stage_names_and_durations(self) -> None:
        timings: list[tuple[str, int]] = []
        capture = FakeCapture()
        pipeline = LocalConversationalVoicePipeline(
            capture=capture, stt=QueueStt("Hello"), core=FakeCore(),
            tts=FakeTts(TtsPlaybackGate()), events=RecordingSink(),
            tts_gate=TtsPlaybackGate(), timing_reporter=lambda stage, duration: timings.append((stage, duration)),
        )
        pipeline.run_once()
        stages = [stage for stage, _ in timings]
        self.assertEqual(stages[:2], ["capture", "mark_end_of_turn"])
        self.assertIn("mark_final_transcript", stages)
        self.assertIn("mark_model_request", stages)
        self.assertIn("mark_first_speakable_phrase", stages)
        self.assertIn("mark_completion", stages)
        self.assertIn("core", stages)
        self.assertIn("tts_and_playback", stages)
        self.assertTrue(all(isinstance(duration, int) and duration >= 0 for _, duration in timings))
        self.assertTrue(all(" " not in stage and "\n" not in stage for stage, _ in timings))

    def test_cancel_during_streamed_speech_keeps_only_spoken_units(self) -> None:
        from voice.turn_control import TurnControl

        class StreamingCore:
            interrupted: list[str] = []

            def execute_stream(self, message: str):
                def gen():
                    yield "First sentence. "
                    yield "Second sentence stays unsaid."
                    return "First sentence. Second sentence stays unsaid."
                return gen()

            def note_interrupted(self, spoken: str) -> None:
                self.interrupted.append(spoken)

        class CancellingTts:
            def __init__(self, control: TurnControl) -> None:
                self.control = control
                self.messages: list[str] = []

            def speak(self, text: str) -> None:
                self.messages.append(text)
                if len(self.messages) == 1:
                    self.control.request_cancel()

        control = TurnControl()
        tts = CancellingTts(control)
        pipeline = LocalConversationalVoicePipeline(
            capture=FakeCapture(),
            stt=QueueStt("Hello there"),
            core=StreamingCore(),
            tts=tts,
            events=RecordingSink(),
            tts_gate=TtsPlaybackGate(post_playback_ms=0),
            turn_control=control,
            clock=StepClock(),
        )
        result = pipeline.run_once()
        self.assertTrue(result.accepted)
        self.assertTrue(result.cancelled)
        self.assertEqual(tts.messages, ["First sentence."])
        self.assertEqual(result.response, "First sentence.")
        self.assertTrue(any(event.name is EventName.VOICE_CANCELLED for event in pipeline.events.events))
        # The core is told how much was heard, so its history is not the whole reply.
        self.assertEqual(StreamingCore.interrupted, ["First sentence."])

    def test_local_tts_stops_between_chunks_when_session_locks(self) -> None:
        import numpy as np
        import types

        allowed = iter([True, True, False])

        class Stream:
            writes = 0

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return None

            def write(self, samples):
                self.writes += 1

        stream = Stream()

        class SoundDevice:
            default = types.SimpleNamespace(device=(0, 1))

            def query_devices(self):
                return [{"max_output_channels": 0}, {"max_output_channels": 2}]

            def check_output_settings(self, **kwargs):
                self.checked_device = kwargs["device"]

            def OutputStream(self, **kwargs):
                return stream

        adapter = KokoroMichaelAdapter(
            model_directory=Path("."),
            playback_allowed=allowed.__next__,
        )
        with self.assertRaises(VoicePipelineError):
            adapter._play_samples(SoundDevice(), np.zeros(2_000, dtype=np.float32), 16_000)
        self.assertEqual(stream.writes, 1)

    def test_tts_gain_increases_quiet_audio_without_clipping(self) -> None:
        import numpy as np
        import types

        class Stream:
            def __init__(self):
                self.blocks = []

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return None

            def write(self, block):
                self.blocks.append(block.copy())

        stream = Stream()
        sound = types.SimpleNamespace(
            default=types.SimpleNamespace(device=(0, 1)),
            query_devices=lambda: [{"max_output_channels": 0}, {"max_output_channels": 2}],
            check_output_settings=lambda **kwargs: None,
            OutputStream=lambda **kwargs: stream,
        )
        adapter = KokoroMichaelAdapter(model_directory=Path("."), gain=2.0)
        first_writes = []
        adapter._play_samples(
            sound, np.full(100, 0.3, dtype=np.float32), 1000,
            on_first_write=lambda: first_writes.append(True),
        )
        self.assertEqual(first_writes, [True])
        self.assertAlmostEqual(float(np.max(np.concatenate(stream.blocks))), 0.6, places=5)
        stream.blocks.clear()
        adapter._play_samples(sound, np.full(100, 0.8, dtype=np.float32), 1000)
        self.assertLessEqual(float(np.max(np.concatenate(stream.blocks))), 0.900001)

    def test_kokoro_reuses_one_speaker_stream_across_sentences(self) -> None:
        import numpy as np
        import types

        opened: list[object] = []

        class Stream:
            def __init__(self):
                self.started = False
                self.closed = False
                self.writes = 0

            def start(self):
                self.started = True

            def stop(self):
                pass

            def close(self):
                self.closed = True

            def write(self, _block):
                self.writes += 1

        def open_stream(**_kwargs):
            stream = Stream()
            opened.append(stream)
            return stream

        class Tts:
            sample_rate = 1000

            def generate(self, _text, _config, callback):
                callback(np.full(100, 0.2, dtype=np.float32), 1.0)
                return types.SimpleNamespace(samples=np.full(100, 0.2, dtype=np.float32))

        sound = types.SimpleNamespace(
            default=types.SimpleNamespace(device=(0, 1)),
            query_devices=lambda: [{"max_output_channels": 0}, {"max_output_channels": 2}],
            check_output_settings=lambda **kwargs: None,
            OutputStream=open_stream,
        )
        adapter = KokoroMichaelAdapter(model_directory=Path("."))
        tts = Tts()
        adapter._stream_generated_audio(sound, tts, "One.", object(), 0.0)
        adapter._stream_generated_audio(sound, tts, "Two.", object(), 0.0)
        self.assertEqual(len(opened), 1)
        self.assertTrue(opened[0].started)
        self.assertFalse(opened[0].closed)
        self.assertEqual(opened[0].writes, 4)  # two 50-sample blocks per sentence
        adapter.release_output()
        self.assertTrue(opened[0].closed)
        adapter._stream_generated_audio(sound, tts, "Three.", object(), 0.0)
        self.assertEqual(len(opened), 2)

    def test_kokoro_streams_every_chunk_before_generation_finishes(self) -> None:
        import numpy as np
        import types

        events: list[str] = []

        class Stream:
            def start(self):
                events.append("opened")

            def stop(self):
                pass

            def close(self):
                events.append("closed")

            def write(self, block):
                events.append(f"write:{len(block)}")

        class Tts:
            sample_rate = 1000

            def generate(self, _text, _config, callback):
                events.append("generate:start")
                self.assert_continues = callback(np.full(100, 0.2, dtype=np.float32), 0.5)
                events.append("generate:middle")
                self.assert_continues_again = callback(np.full(50, 0.2, dtype=np.float32), 1.0)
                events.append("generate:done")
                return types.SimpleNamespace(samples=np.full(150, 0.2, dtype=np.float32))

        sound = types.SimpleNamespace(
            default=types.SimpleNamespace(device=(0, 1)),
            query_devices=lambda: [{"max_output_channels": 0}, {"max_output_channels": 2}],
            check_output_settings=lambda **kwargs: None,
            OutputStream=lambda **kwargs: Stream(),
        )
        timings: list[str] = []
        adapter = KokoroMichaelAdapter(
            model_directory=Path("."),
            timing_reporter=lambda stage, _duration: timings.append(stage),
        )
        tts = Tts()
        adapter._stream_generated_audio(sound, tts, "Two sentences.", object(), 0.0)

        self.assertEqual(tts.assert_continues, 1)
        self.assertEqual(tts.assert_continues_again, 1)
        self.assertLess(events.index("write:50"), events.index("generate:middle"))
        self.assertEqual(events.count("write:50"), 3)
        # The speaker stays open for the next sentence; the session releases it.
        self.assertEqual(events[0], "opened")
        self.assertNotIn("closed", events)
        adapter.release_output()
        self.assertEqual(events[-1], "closed")
        self.assertEqual(timings, ["tts_first_audio", "tts_stream_total"])

    @staticmethod
    def _lookahead_fakes(events: list[str], *, write_delay: float = 0.0):
        import numpy as np
        import types

        class Stream:
            closed = False
            aborted = 0

            def start(self):
                pass

            def stop(self):
                pass

            def abort(self):
                Stream.aborted += 1

            def close(self):
                Stream.closed = True

            def write(self, _block):
                if write_delay:
                    time.sleep(write_delay)
                events.append("write")

        class Tts:
            sample_rate = 1000

            def generate(self, text, _config, callback):
                events.append(f"gen:{text}")
                callback(np.full(100, 0.2, dtype=np.float32), 1.0)  # two 50-sample blocks
                return types.SimpleNamespace(samples=np.full(100, 0.2, dtype=np.float32))

        stream = Stream()
        sound = types.SimpleNamespace(
            default=types.SimpleNamespace(device=(0, 1)),
            query_devices=lambda: [{"max_output_channels": 0}, {"max_output_channels": 2}],
            check_output_settings=lambda **kwargs: None,
            OutputStream=lambda **kwargs: stream,
        )
        return sound, Tts(), stream

    def test_kokoro_units_synthesise_the_next_unit_while_the_current_one_plays(self) -> None:
        events: list[str] = []
        sound, tts, stream = self._lookahead_fakes(events, write_delay=0.02)
        timings: list[str] = []
        started_units: list[int] = []
        adapter = KokoroMichaelAdapter(
            model_directory=Path("."), timing_reporter=lambda stage, _ms: timings.append(stage),
        )
        adapter._play_units_with_lookahead(
            sound, tts, iter(["One.", "Two.", "Three."]), object(), 0.0, started_units.append,
        )
        writes = [i for i, event in enumerate(events) if event == "write"]
        self.assertEqual(len(writes), 6)
        # "Two." is generated before "One." has finished playing: no gap between them.
        self.assertLess(events.index("gen:Two."), writes[1])
        self.assertEqual(started_units, [0, 1, 2])
        self.assertFalse(stream.closed)  # the speaker stays open for the next reply
        self.assertEqual(stream.aborted, 0)
        self.assertEqual(timings, ["tts_first_audio", "tts_stream_total", "tts_synthesis_ms", "tts_audio_ms", "tts_underflows"])

    def test_kokoro_units_log_synthesis_against_audio_time_and_underflows(self) -> None:
        # Reliability sprint P2-17: "voice breaking" = synthesis slower than playback, or a dry speaker.
        events: list[str] = []
        sound, tts, stream = self._lookahead_fakes(events)
        writes = iter([True, False, True, False])
        stream.write = lambda _block: next(writes, False)  # type: ignore[method-assign]
        reported: dict[str, int] = {}
        adapter = KokoroMichaelAdapter(model_directory=Path("."), timing_reporter=lambda stage, value: reported.__setitem__(stage, value))
        adapter._play_units_with_lookahead(sound, tts, iter(["One.", "Two."]), object(), 0.0, None)
        self.assertEqual(reported["tts_underflows"], 2)
        self.assertEqual(reported["tts_audio_ms"], 200, "two units of 100 samples at 1 kHz")
        self.assertIn("tts_synthesis_ms", reported)

    def test_kokoro_units_stop_at_a_unit_boundary_and_drop_queued_audio(self) -> None:
        events: list[str] = []
        sound, tts, stream = self._lookahead_fakes(events)
        adapter = KokoroMichaelAdapter(model_directory=Path("."))

        def stop_at_second(index: int) -> None:
            if index == 1:
                raise VoiceConversationStoppedError("voice switched off")

        with self.assertRaises(ConversationStoppedError):
            adapter._play_units_with_lookahead(sound, tts, iter(["One.", "Two.", "Three."]), object(), 0.0, stop_at_second)
        self.assertEqual(events.count("write"), 2)  # only the first unit was heard
        self.assertEqual(stream.aborted, 1)
        self.assertFalse(stream.closed)

    def test_kokoro_units_raise_a_model_error_after_the_audio_before_it(self) -> None:
        events: list[str] = []
        sound, tts, stream = self._lookahead_fakes(events)
        adapter = KokoroMichaelAdapter(model_directory=Path("."))

        def texts():
            yield "One."
            raise VoicePipelineError(VoicePipelineStage.CORE, "model stream failed")

        with self.assertRaises(VoicePipelineError) as raised:
            adapter._play_units_with_lookahead(sound, tts, texts(), object(), 0.0, None)
        self.assertEqual(raised.exception.stage, VoicePipelineStage.CORE)
        self.assertEqual(events.count("write"), 2)
        self.assertEqual(stream.aborted, 0)  # what was already said is not cut off

    def test_kokoro_units_stop_mid_unit_when_playback_is_no_longer_allowed(self) -> None:
        events: list[str] = []
        sound, tts, stream = self._lookahead_fakes(events)
        allowed = iter([True, True, False])
        adapter = KokoroMichaelAdapter(model_directory=Path("."), playback_allowed=lambda: next(allowed, False))
        with self.assertRaises(VoicePipelineError):
            adapter._play_units_with_lookahead(sound, tts, iter(["One.", "Two."]), object(), 0.0, None)
        self.assertEqual(events.count("write"), 1)
        self.assertEqual(stream.aborted, 1)

    def test_kokoro_units_stop_quickly_while_waiting_for_a_stuck_model(self) -> None:
        # Reliability sprint P0-2: the speech loop waited on the model's next sentence.
        events: list[str] = []
        sound, tts, stream = self._lookahead_fakes(events)
        cancelled = threading.Event()
        release = threading.Event()
        self.addCleanup(release.set)
        adapter = KokoroMichaelAdapter(model_directory=Path("."), playback_allowed=lambda: not cancelled.is_set())

        def texts():
            yield "One."
            release.wait(10)
            yield "A late sentence."

        threading.Timer(0.2, cancelled.set).start()
        started = time.monotonic()
        with self.assertRaises(VoicePipelineError):
            adapter._play_units_with_lookahead(sound, tts, texts(), object(), 0.0, None)
        self.assertLess(time.monotonic() - started - 0.2, 0.25)
        self.assertNotIn("gen:A late sentence.", events)

    def test_streamed_reply_uses_gapless_units_when_the_voice_supports_them(self) -> None:
        class StreamingCore:
            def execute_stream(self, message: str):
                def gen():
                    yield "First sentence. "
                    yield "Second **one**."
                    return "First sentence. Second **one**."
                return gen()

        class UnitTts:
            def __init__(self) -> None:
                self.units: list[str] = []

            def speak(self, text: str) -> None:  # pragma: no cover - must not be used
                raise AssertionError("speak_units should be preferred")

            def speak_units(self, texts, on_unit_start) -> None:
                for index, text in enumerate(texts):
                    on_unit_start(index)
                    self.units.append(text)

        tts = UnitTts()
        pipeline = LocalConversationalVoicePipeline(
            capture=FakeCapture(), stt=QueueStt("Hello there"), core=StreamingCore(), tts=tts,
            events=RecordingSink(), tts_gate=TtsPlaybackGate(post_playback_ms=0), clock=StepClock(),
        )
        result = pipeline.run_once()
        self.assertEqual(tts.units, ["First sentence.", "Second one."])
        self.assertEqual(result.response, "First sentence. Second **one**.")

    def test_cancel_during_gapless_units_keeps_only_finished_units(self) -> None:
        from voice.turn_control import TurnControl

        class StreamingCore:
            def execute_stream(self, message: str):
                def gen():
                    yield "First sentence. "
                    yield "Second sentence stays unsaid."
                    return "First sentence. Second sentence stays unsaid."
                return gen()

        control = TurnControl()

        class CancellingUnitTts:
            def speak_units(self, texts, on_unit_start) -> None:
                for index, _text in enumerate(texts):
                    if index == 1:
                        control.request_cancel()
                    on_unit_start(index)

        pipeline = LocalConversationalVoicePipeline(
            capture=FakeCapture(), stt=QueueStt("Hello there"), core=StreamingCore(), tts=CancellingUnitTts(),
            events=RecordingSink(), tts_gate=TtsPlaybackGate(post_playback_ms=0), turn_control=control,
            clock=StepClock(),
        )
        result = pipeline.run_once()
        self.assertTrue(result.cancelled)
        self.assertEqual(result.response, "First sentence.")

    def test_voice_switched_off_while_speaking_is_a_stop_not_a_fault(self) -> None:
        # Live gate 2026-11-25 22:48: Voice off during speech -> voice_pipeline_unavailable.
        allowed = {"value": True}

        class SwitchedOffTts:
            def speak(self, text: str) -> None:
                allowed["value"] = False
                raise VoicePipelineError(VoicePipelineStage.TTS, "local playback stopped")

        pipeline = LocalConversationalVoicePipeline(
            capture=FakeCapture(), stt=QueueStt("what time is it"), core=FakeCore("It is noon."),
            tts=SwitchedOffTts(), events=RecordingSink(), tts_gate=TtsPlaybackGate(post_playback_ms=0),
            conversation_allowed=lambda: allowed["value"], clock=StepClock(),
        )
        with self.assertRaises(ConversationStoppedError):
            pipeline.run_once()

    def test_kokoro_stream_failure_closes_output_and_does_not_replay(self) -> None:
        import numpy as np
        import types

        events: list[str] = []

        class Stream:
            def start(self):
                pass

            def stop(self):
                pass

            def close(self):
                events.append("closed")

            def write(self, _block):
                events.append("write")
                raise OSError("speaker disconnected")

        class Tts:
            sample_rate = 1000

            def generate(self, _text, _config, callback):
                callback(np.ones(50, dtype=np.float32), 1.0)
                return types.SimpleNamespace(samples=np.ones(50, dtype=np.float32))

        sound = types.SimpleNamespace(
            default=types.SimpleNamespace(device=(0, 1)),
            query_devices=lambda: [{"max_output_channels": 0}, {"max_output_channels": 2}],
            check_output_settings=lambda **kwargs: None,
            OutputStream=lambda **kwargs: Stream(),
        )
        adapter = KokoroMichaelAdapter(model_directory=Path("."))
        with self.assertRaises(OSError):
            adapter._stream_generated_audio(sound, Tts(), "Hello.", object(), 0.0)
        self.assertEqual(events, ["write", "closed"])

    def test_spoken_text_removes_markdown_without_changing_visual_answer(self) -> None:
        capture = FakeCapture()
        core = FakeCore("**Important:** [open the dashboard](https://example.com).")
        pipeline, _sink, tts, _gate = make_pipeline(capture=capture, stt=QueueStt("Hello"), core=core)
        result = pipeline.run_once()
        self.assertEqual(result.response, "**Important:** [open the dashboard](https://example.com).")
        self.assertEqual(tts.messages, ["Important: open the dashboard."])

    def test_session_is_revalidated_before_normal_text_reaches_core(self) -> None:
        checks = iter([True, False])
        capture = FakeCapture()
        core = FakeCore()
        pipeline, _sink, tts, _gate = make_pipeline(
            capture=capture,
            stt=QueueStt("show my plan"),
            core=core,
            conversation_allowed=checks.__next__,
        )

        with self.assertRaises(VoicePipelineError):
            pipeline.run_once()

        self.assertEqual(len(capture.paths), 1)
        self.assertEqual(core.messages, [])
        self.assertEqual(tts.messages, [])

    def test_voice_switched_off_mid_turn_ends_as_stopped_not_as_a_fault(self) -> None:
        # Live gate 2026-11-25: turning Voice off while Bakshi was thinking was
        # reported as voice_pipeline_unavailable ("Can't hear you" in the HUD).
        checks = iter([True, False])
        core = FakeCore()
        pipeline, sink, tts, _gate = make_pipeline(
            capture=FakeCapture(), stt=QueueStt("what time is it"), core=core,
            conversation_allowed=checks.__next__,
        )
        with self.assertRaises(ConversationStoppedError):
            pipeline.run_once()
        self.assertEqual(core.messages, [])
        self.assertEqual(tts.messages, [])
        self.assertNotIn(EventName.ACTIVATION_REJECTED, [event.name for event in sink.events])

    def test_capture_stopped_by_voice_off_is_not_a_microphone_failure(self) -> None:
        # Live gate 2026-11-25: switching off during a follow-up was reported as
        # microphone_unavailable even though the microphone was fine.
        pipeline, sink, tts, _gate = make_pipeline(
            capture=FakeCapture(error=VoiceConversationStoppedError("voice switched off")),
            stt=QueueStt(), core=FakeCore(),
        )
        with self.assertRaises(ConversationStoppedError):
            pipeline.run_once(ConversationMode.DIRECT)
        self.assertEqual(tts.messages, [])
        self.assertFalse(any(
            event.payload.get("reason") == "microphone_unavailable" for event in sink.events
        ))

    def test_follow_up_session_propagates_a_stop_instead_of_swallowing_it(self) -> None:
        allowed = {"value": True}
        core = FakeCore("It is noon.")
        pipeline, _sink, tts, _gate = make_pipeline(
            capture=FakeCapture(), stt=QueueStt("what time is it", "and the date"), core=core,
            conversation_allowed=lambda: allowed["value"],
        )

        def switch_off_after_first_answer(_seconds: float) -> None:
            allowed["value"] = False

        session = DoubleClapListeningSession(pipeline, max_follow_ups=2, sleeper=switch_off_after_first_answer)
        with self.assertRaises(ConversationStoppedError):
            session.start(1.0)
        self.assertEqual(core.messages, ["what time is it"])
        self.assertEqual(tts.messages, ["It is noon."])

    def test_full_flow_is_local_until_normal_text_reaches_core(self) -> None:
        capture = FakeCapture()
        stt = QueueStt("Bakshi, show my plan")
        core = FakeCore("Your three priorities are ready.")
        pipeline, sink, tts, gate = make_pipeline(capture=capture, stt=stt, core=core)

        result = pipeline.run_once(ConversationMode.WAKE_WORD)

        self.assertTrue(result.accepted)
        self.assertEqual(result.command, "show my plan")
        self.assertEqual(core.messages, ["show my plan"])
        self.assertEqual(tts.messages, ["Your three priorities are ready."])
        self.assertEqual(tts.was_gated, [True])
        self.assertFalse(gate.is_suppressed(100.0))
        self.assertEqual(
            [event.name for event in sink.events],
            [
                EventName.VOICE_LISTENING,
                EventName.VOICE_LISTENING,
                EventName.VOICE_TRANSCRIBING,
                EventName.VOICE_TRANSCRIBING,
                EventName.VOICE_THINKING,
                EventName.VOICE_THINKING,
                EventName.VOICE_SPEAKING,
                EventName.VOICE_SPEAKING,
            ],
        )
        self.assertEqual(
            [event.payload["active"] for event in sink.events],
            [True, False, True, False, True, False, True, False],
        )
        for event in sink.events:
            self.assertEqual(set(event.payload), {"active"})
        self.assertFalse(capture.paths[0].exists())
        self.assertFalse(stt.paths[0].exists())

    def test_wake_word_and_double_clap_modes_coexist(self) -> None:
        capture = FakeCapture()
        stt = QueueStt(
            "Bakshi plan my day",
            "plan my day",
            "plan my day",
        )
        core = FakeCore()
        pipeline, _sink, tts, _gate = make_pipeline(capture=capture, stt=stt, core=core)

        prefixed = pipeline.run_once(ConversationMode.WAKE_WORD)
        missing_wake = pipeline.run_once(ConversationMode.WAKE_WORD)
        clap = pipeline.run_once(ConversationMode.DOUBLE_CLAP)

        self.assertTrue(prefixed.accepted)
        self.assertFalse(missing_wake.accepted)
        self.assertTrue(clap.accepted)
        self.assertEqual(core.messages, ["plan my day", "plan my day"])
        self.assertEqual(len(tts.messages), 2)

    def test_temporary_wav_is_deleted_when_core_fails(self) -> None:
        capture = FakeCapture()
        stt = QueueStt("What needs me today?")
        core = FakeCore(error=ConnectionError("core unavailable"))
        pipeline, sink, tts, _gate = make_pipeline(capture=capture, stt=stt, core=core)

        with self.assertRaises(VoicePipelineError) as raised:
            pipeline.run_once()

        self.assertEqual(raised.exception.stage, VoicePipelineStage.CORE)
        self.assertFalse(capture.paths[0].exists())
        self.assertEqual(tts.messages, [])
        self.assertNotIn(EventName.VOICE_SPEAKING, [event.name for event in sink.events])

    def test_tts_failure_releases_gate_and_emits_speaking_false(self) -> None:
        capture = FakeCapture()
        stt = QueueStt("What is next?")
        core = FakeCore()
        pipeline, sink, tts, gate = make_pipeline(
            capture=capture,
            stt=stt,
            core=core,
            tts_error=RuntimeError("speaker unavailable"),
        )

        with self.assertRaises(VoicePipelineError) as raised:
            pipeline.run_once()

        self.assertEqual(raised.exception.stage, VoicePipelineStage.TTS)
        self.assertEqual(tts.was_gated, [True])
        self.assertFalse(gate.is_suppressed(100.0))
        speaking = [event for event in sink.events if event.name is EventName.VOICE_SPEAKING]
        self.assertEqual([event.payload["active"] for event in speaking], [True, False])

    def test_microphone_failure_has_distinct_error_and_clears_state(self) -> None:
        capture = FakeCapture(error=OSError("device missing"))
        stt = QueueStt("unused")
        core = FakeCore()
        pipeline, sink, tts, _gate = make_pipeline(capture=capture, stt=stt, core=core)

        with self.assertRaises(VoiceMicrophoneError):
            pipeline.run_once()

        self.assertEqual(stt.paths, [])
        self.assertEqual(tts.messages, [])
        listening = [event for event in sink.events if event.name is EventName.VOICE_LISTENING]
        self.assertEqual([event.payload["active"] for event in listening], [True, False])
        rejected = [event for event in sink.events if event.name is EventName.ACTIVATION_REJECTED]
        self.assertEqual(len(rejected), 1)
        self.assertEqual(rejected[0].payload["reason"], "microphone_unavailable")

    def test_parser_does_not_accept_similar_non_prefix(self) -> None:
        parser = WakeWordParser()
        self.assertEqual(parser.parse("Bakshi: hello", required=True), "hello")
        self.assertIsNone(parser.parse("Bakshish hello", required=True))
        self.assertEqual(parser.parse("hello", required=False), "hello")
        self.assertIsNone(parser.parse("Bakshi", required=False))
        self.assertIsNone(parser.parse("Bakshi, Bakshi", required=False))
        self.assertIsNone(parser.parse("Bakshi, Bakshi, Bakshi", required=True))
        self.assertEqual(parser.parse("Bakshi, Bakshi is my project", required=True), "Bakshi is my project")
        self.assertTrue(parser.detected("Bakshi"))
        self.assertTrue(parser.detected("Bakshi, listen"))
        self.assertFalse(parser.detected("Bakshish hello"))

    def test_wake_word_tolerates_common_recognizer_misspellings(self) -> None:
        parser = WakeWordParser()
        for heard in ("Bakhshi, what's the time today?", "Bukshi what's the time", "Bakshee, hello", "Baksi hello", "Hey Bakshi, hi"):
            with self.subTest(heard=heard):
                self.assertTrue(parser.detected(heard))
                self.assertIsNotNone(parser.parse(heard, required=True))
        self.assertEqual(parser.parse("Bakhshi, what's the time today?", required=True), "what's the time today?")
        for heard in ("Baxi boilers are good", "Sakshi come here", "Lakshmi Puja is today", "Rakhi is on Monday",
                      "Kashi is lovely", "Basic maths", "Bakery opens at nine",
                      "I told my friend about Bakshi", "Did you see Bakshi yesterday",
                      "Bakshi's project is big", "So buckshee", "Bakshish please"):
            with self.subTest(heard=heard):
                self.assertFalse(parser.detected(heard))
        self.assertIsNone(parser.parse("Bakhshi, Bukshi", required=True))

    def test_wake_word_accepts_natural_openings_and_split_recognition(self) -> None:
        parser = WakeWordParser()
        for heard, command in (
            ("Hello Bakshi", None),
            ("Hey Baxi, what time is it?", "what time is it?"),
            ("Hey, Baxi.", None),
            ("Uh, hey Bakshi, open notes", "open notes"),
            ("Okay Bakshy what's the weather", "what's the weather"),
            ("Hey Bak Shi, play music", "play music"),
            ("Hey Buckshee", None),
        ):
            with self.subTest(heard=heard):
                self.assertTrue(parser.detected(heard))
                self.assertEqual(parser.parse(heard, required=True), command)
        # Mid-conversation a greeting is a message; a bare wake word is not.
        self.assertEqual(parser.parse("Hey Bakshi", required=False), "Hey Bakshi")
        self.assertIsNone(parser.parse("Bakshi", required=False))

    def test_wake_word_in_hindi_and_bengali_script(self) -> None:
        parser = WakeWordParser()
        for heard, command in (
            ("बख्शी, समय क्या है?", "समय क्या है?"),
            ("अरे बक्शी समय बताओ", "समय बताओ"),
            ("বকশী। কটা বাজে?", "কটা বাজে?"),
            ("এই বখশী, গান চালাও", "গান চালাও"),
        ):
            with self.subTest(heard=heard):
                self.assertTrue(parser.detected(heard))
                self.assertEqual(parser.parse(heard, required=True), command)
        for heard in ("मैंने बख्शी को बताया", "আমি বকশীকে বললাম"):
            with self.subTest(heard=heard):
                self.assertFalse(parser.detected(heard))

    def test_wake_word_misheard_on_short_hindi_clips(self) -> None:
        # Made-up voices with room noise, 2026-12-23: he was called, but the parser missed it.
        parser = WakeWordParser()
        for heard in ("Em Bakshi", "Head Bakshi", "Hibakshi", "है, बाख्शी!", "यह बक्षी आज क्या करना है?", "हैबाक्षी", "বাকশি", "Bakshi Bakshi"):
            with self.subTest(heard=heard):
                self.assertTrue(parser.detected(heard))
        for heard in ("Bakshi Bakshi Bakshi Bakshi", "पक्षी उड़ गया", "है ना", "बाकी सब ठीक है", "यह बात सही है", "heading back"):
            with self.subTest(heard=heard):
                self.assertFalse(parser.detected(heard))

    def test_unclear_speech_asks_to_repeat_instead_of_ending_session(self) -> None:
        from voice.conversation import UnclearSpeechError

        capture = FakeCapture(error=UnclearSpeechError())
        pipeline, _sink, tts, _gate = make_pipeline(capture=capture, stt=QueueStt(), core=FakeCore())
        result = pipeline.run_once()
        self.assertFalse(result.accepted)
        self.assertEqual(tts.messages, ["I couldn't hear that clearly. Please try again."])

    def test_session_releases_reused_speaker_output(self) -> None:
        class ReleasingTts(FakeTts):
            released = 0

            def release_output(self) -> None:
                self.released += 1

        sink = RecordingSink()
        gate = TtsPlaybackGate(post_playback_ms=0)
        tts = ReleasingTts(gate)
        pipeline = LocalConversationalVoicePipeline(
            capture=FakeCapture(), stt=QueueStt("Hello"), core=FakeCore(), tts=tts,
            events=sink, tts_gate=gate, clock=StepClock(),
        )
        DoubleClapListeningSession(pipeline, max_follow_ups=0).start(1.0)
        self.assertEqual(tts.released, 1)

    def test_michael_speaker_id_is_fixed(self) -> None:
        self.assertEqual(MICHAEL_SPEAKER_ID, 6)


if __name__ == "__main__":
    unittest.main()
