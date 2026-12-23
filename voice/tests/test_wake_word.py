from __future__ import annotations

import unittest
import threading
import time
from contextlib import contextmanager, redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from voice.authentication import AuthenticationDecision, AuthenticationState
from voice.background_agent import ActivationDispatcher, ActivationMailbox
from voice.clap import DoubleClapDetector
from voice.conversation import ConversationMode, WakeWordParser
from voice.interaction import EventName, InteractionEvent, SessionState, TtsPlaybackGate
from voice.run_background import BestEffortHudSink, build_activation_host, publish_outcome, stage_logger
from voice.wake_word import (
    BoundedWakeTranscriber,
    CompositeActivationDetector,
    LocalWakeWordLoop,
)
from voice.windows_activation import ActivationOutcome, WindowsActivationController
from voice.windows_hud import HudOpenResult


@contextmanager
def startup_timing_log():
    with TemporaryDirectory() as directory:
        runtime = Path(directory)
        logger = stage_logger(runtime)
        try:
            with patch("voice.run_background.bakshi_runtime_dir", return_value=runtime), \
                    patch("voice.run_background.stage_logger", return_value=logger):
                yield runtime / "voice-timings.log"
        finally:
            for handler in logger.handlers:
                handler.close()


class Capture:
    paths: list[Path]

    def __init__(self) -> None:
        self.paths = []

    def capture(self, destination: Path) -> None:
        self.paths.append(destination)
        destination.write_bytes(b"temporary")


class Stt:
    def __init__(self, transcript: str) -> None:
        self.transcript = transcript

    def transcribe(self, audio_path: Path) -> str:
        return self.transcript


class Pipeline:
    def __init__(self) -> None:
        self.modes: list[ConversationMode] = []
        self.preheard: list[str] = []

    def run_once(self, mode: ConversationMode):
        self.modes.append(mode)

    def run_preheard(self, transcript: str, **_timing):
        self.preheard.append(transcript)


class Events:
    def __init__(self) -> None:
        self.events = []

    def publish(self, event) -> None:
        self.events.append(event)


class WakeWordTests(unittest.TestCase):
    def test_hud_delivery_reports_failure_and_recovery_without_payload(self) -> None:
        class FlakyAdapter:
            calls = 0

            def publish(self, _event):
                self.calls += 1
                if self.calls == 1:
                    raise OSError("private diagnostic detail")

        sink = BestEffortHudSink(FlakyAdapter())
        event = InteractionEvent(EventName.VOICE_LISTENING, 1.0, "test", {"active": True})
        output = StringIO()
        with redirect_stdout(output):
            sink.publish(event)
            sink.publish(event)
        self.assertIn("failure=OSError", output.getvalue())
        self.assertIn("recovered=true", output.getvalue())
        self.assertNotIn("private diagnostic detail", output.getvalue())

    def test_activation_log_identifies_method_without_spoken_text(self) -> None:
        for source, expected in (("wake-word-router", "wake_word"), ("lock-state-router", "clap")):
            with self.subTest(source=source):
                output = StringIO()
                event = InteractionEvent(EventName.HUD_OPEN_REQUESTED, 1.0, source)
                with redirect_stdout(output):
                    publish_outcome(ActivationOutcome(event, ()), Events())
                self.assertIn(f"method={expected}", output.getvalue())
                self.assertIn("hud_ready=False foreground=False visibility_fallback=False", output.getvalue())
                self.assertNotIn("spoken question", output.getvalue())

    def test_bakshi_wakes_the_shared_conversation_pipeline(self) -> None:
        capture, pipeline, events = Capture(), Pipeline(), Events()
        loop = LocalWakeWordLoop(capture, Stt("Bakshi"), pipeline, WakeWordParser(), events)
        self.assertTrue(loop.listen_once())
        self.assertEqual(pipeline.modes, [ConversationMode.DIRECT])
        self.assertEqual(events.events[0].name, EventName.VOICE_WAKE_DETECTED)
        self.assertFalse(capture.paths[0].exists())

    def test_normal_speech_does_not_activate(self) -> None:
        pipeline, events = Pipeline(), Events()
        loop = LocalWakeWordLoop(Capture(), Stt("hello there"), pipeline, WakeWordParser(), events)
        self.assertFalse(loop.listen_once())
        self.assertEqual(pipeline.modes, [])
        self.assertEqual(events.events, [])

    def test_legacy_wake_loop_preserves_question_in_same_utterance(self) -> None:
        pipeline, events = Pipeline(), Events()
        phrase = "Bakshi, when is the match between Brazil and India?"
        loop = LocalWakeWordLoop(Capture(), Stt(phrase), pipeline, WakeWordParser(), events)
        self.assertTrue(loop.listen_once())
        self.assertEqual(pipeline.preheard, [phrase])
        self.assertEqual(pipeline.modes, [])


class FakeFrameClap:
    def __init__(self, gate: TtsPlaybackGate | None = None) -> None:
        self.gate = gate
        self.calls = 0

    def process_samples(self, samples, sample_rate, timestamp):
        self.calls += 1
        if self.gate and self.gate.is_suppressed(timestamp):
            return None
        if samples and samples[0] == 9.0:
            return InteractionEvent(EventName.CLAP_DOUBLE_DETECTED, timestamp, "fake-clap")
        return None


class FakeSingleClap(FakeFrameClap):
    def process_samples(self, samples, sample_rate, timestamp):
        self.calls += 1
        if self.gate and self.gate.is_suppressed(timestamp):
            return None
        if samples and samples[0] == 9.0:
            return InteractionEvent(
                EventName.CLAP_ACTIVATION_DETECTED,
                timestamp,
                "fake-clap",
                {"clap_count": 1},
            )
        return None


class FakeFrameVad:
    def __init__(self, *, every_frame: bool = False) -> None:
        self.every_frame = every_frame
        self.accepted = 0
        self.resets = 0
        self.active = False

    def accept(self, samples, sample_rate):
        self.accepted += 1
        if self.every_frame or (samples and samples[0] == 1.0):
            return [0.2, -0.2] * 800
        return None

    def reset(self):
        self.resets += 1
        self.active = False

    def speech_active(self):
        return self.active


class QueueWakeStt:
    def __init__(self, *transcripts: str) -> None:
        self.transcripts = list(transcripts)
        self.paths: list[Path] = []

    def transcribe(self, audio_path: Path) -> str:
        self.paths.append(audio_path)
        self.assert_path_exists = audio_path.is_file()
        return self.transcripts.pop(0)


def pump_for_event(detector, *, timeout: float = 1.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        event = detector.process_samples([0.0] * 512, 16_000, time.time())
        if event is not None:
            return event
        time.sleep(0.005)
    return None


class CompositeWakeDetectorTests(unittest.TestCase):
    def make_detector(self, stt, *, vad=None, gate=None, clap=None):
        gate = gate or TtsPlaybackGate(post_playback_ms=0)
        clap = clap or FakeFrameClap(gate)
        worker = BoundedWakeTranscriber(stt)
        detector = CompositeActivationDetector(
            clap=clap,
            wake_vad=vad or FakeFrameVad(),
            wake_worker=worker,
            tts_gate=gate,
        )
        return detector, worker, clap

    def test_one_stream_produces_both_clap_and_wake_paths(self) -> None:
        stt = QueueWakeStt("Bakshi")
        detector, _worker, clap = self.make_detector(stt)

        clap_event = detector.process_samples([9.0] + [0.0] * 511, 16_000, 1.0)
        self.assertIsNotNone(clap_event)
        assert clap_event is not None
        self.assertEqual(clap_event.name, EventName.CLAP_DOUBLE_DETECTED)

        self.assertIsNone(detector.process_samples([1.0] + [0.0] * 511, 16_000, 2.0))
        wake_event = pump_for_event(detector)
        self.assertIsNotNone(wake_event)
        assert wake_event is not None
        self.assertEqual(wake_event.name, EventName.VOICE_WAKE_DETECTED)
        self.assertEqual(dict(wake_event.payload), {})
        self.assertNotIn("Bakshi", repr(wake_event.to_dict()))
        self.assertGreaterEqual(clap.calls, 3)
        self.assertTrue(stt.assert_path_exists)
        self.assertFalse(stt.paths[0].exists())

    def test_single_clap_activates_after_short_speech_check(self) -> None:
        detector, _worker, _clap = self.make_detector(
            QueueWakeStt("unused"), clap=FakeSingleClap()
        )
        self.assertIsNone(detector.process_samples([9.0] + [0.0] * 511, 16_000, 1.0))
        self.assertIsNone(detector.process_samples([0.0] * 512, 16_000, 1.39))
        event = detector.process_samples([0.0] * 512, 16_000, 1.41)
        self.assertIsNotNone(event)
        assert event is not None
        self.assertEqual(event.name, EventName.CLAP_ACTIVATION_DETECTED)

    def test_speech_after_impulse_cancels_single_clap_and_preserves_wake(self) -> None:
        vad = FakeFrameVad()
        detector, _worker, _clap = self.make_detector(
            QueueWakeStt("Bakshi, how are you?"), vad=vad, clap=FakeSingleClap()
        )
        self.assertIsNone(detector.process_samples([9.0] + [0.0] * 511, 16_000, 1.0))
        vad.active = True
        self.assertIsNone(detector.process_samples([0.2] * 512, 16_000, 1.2))
        vad.active = False
        self.assertIsNone(detector.process_samples([1.0] + [0.0] * 511, 16_000, 1.5))
        event = pump_for_event(detector)
        self.assertIsNotNone(event)
        assert event is not None
        self.assertEqual(event.name, EventName.VOICE_WAKE_DETECTED)

    def test_tts_clears_pending_single_clap(self) -> None:
        gate = TtsPlaybackGate(post_playback_ms=0)
        detector, _worker, _clap = self.make_detector(
            QueueWakeStt("unused"), gate=gate, clap=FakeSingleClap(gate)
        )
        self.assertIsNone(detector.process_samples([9.0] + [0.0] * 511, 16_000, 1.0))
        gate.playback_started(1.1)
        self.assertIsNone(detector.process_samples([0.0] * 512, 16_000, 1.2))
        gate.playback_finished(1.3)
        self.assertIsNone(detector.process_samples([0.0] * 512, 16_000, 1.5))

    def test_wake_and_question_are_handed_to_core_once_without_hud_leak(self) -> None:
        phrase = "Bakshi, when is the match between Brazil and India?"
        detector, worker, _clap = self.make_detector(QueueWakeStt(phrase))
        self.assertIsNone(detector.process_samples([1.0] + [0.0] * 511, 16_000, 12.0))
        event = pump_for_event(detector)
        self.assertIsNotNone(event)
        assert event is not None
        self.assertEqual(event.name, EventName.VOICE_WAKE_DETECTED)
        self.assertEqual(dict(event.payload), {})
        self.assertEqual(worker.take_pending_transcript(12.0), phrase)
        self.assertIsNone(worker.take_pending_transcript(12.0))

    def test_a_wake_word_question_not_in_confident_english_is_heard_again(self) -> None:
        # Reliability sprint P1-8: "Bakshi, <Bengali question>" kept the fast model's guess.
        from voice.wake_word import refine_preheard

        class Recognizer:
            def __init__(self, text: str) -> None:
                self.text, self.calls = text, 0

            def transcribe(self, path: Path) -> str:
                self.calls += 1
                self.assertion = path.exists()
                return self.text

        clip = ([0.1] * 1600, 16_000)
        bengali = Recognizer("আজ আবহাওয়া কেমন?")
        self.assertEqual(refine_preheard("Bakshi, aaj abhawa kemon", *clip, -1.1, bengali), "Bakshi, আজ আবহাওয়া কেমন?")
        self.assertTrue(bengali.assertion, "the clip is written for the recognizer")
        english = Recognizer("unused")
        self.assertEqual(refine_preheard("Bakshi, what time is it?", *clip, -0.3, english), "Bakshi, what time is it?")
        self.assertEqual(english.calls, 0, "confident English needs no second decode")
        self.assertEqual(refine_preheard("Bakshi, कितने बजे हैं", *clip, -0.2, Recognizer("Bakshi, कितने बजे हैं?")), "Bakshi, कितने बजे हैं?")

    def test_the_pending_wake_clip_is_refined_once_and_falls_back_on_error(self) -> None:
        phrase = "Bakshi, aaj kemon acho"
        detector, worker, _clap = self.make_detector(QueueWakeStt(phrase))
        worker.refine = lambda text, samples, rate, confidence: "Bakshi, আজ কেমন আছো"
        detector.process_samples([1.0] + [0.0] * 511, 16_000, 12.0)
        self.assertIsNotNone(pump_for_event(detector))
        self.assertEqual(worker.take_pending_transcript(12.0), "Bakshi, আজ কেমন আছো")
        detector2, worker2, _clap2 = self.make_detector(QueueWakeStt(phrase))

        def broken(*_args):
            raise RuntimeError("gpu gone")

        worker2.refine = broken
        detector2.process_samples([1.0] + [0.0] * 511, 16_000, 13.0)
        self.assertIsNotNone(pump_for_event(detector2))
        self.assertEqual(worker2.take_pending_transcript(13.0), phrase)

    def test_ordinary_speech_does_not_emit_wake(self) -> None:
        stt = QueueWakeStt("hello there")
        detector, worker, _clap = self.make_detector(stt)
        detector.process_samples([1.0] + [0.0] * 511, 16_000, 1.0)
        deadline = time.monotonic() + 1.0
        events = []
        while time.monotonic() < deadline and worker.busy:
            event = detector.process_samples([0.0] * 512, 16_000, time.time())
            if event:
                events.append(event)
            time.sleep(0.005)
        self.assertEqual(events, [])
        self.assertFalse(worker.busy)
        self.assertFalse(stt.paths[0].exists())

    def test_shared_tts_gate_suppresses_and_resets_both_detectors(self) -> None:
        gate = TtsPlaybackGate(post_playback_ms=500)
        vad = FakeFrameVad(every_frame=True)
        clap = FakeFrameClap(gate)
        stt = QueueWakeStt("Bakshi")
        detector, worker, _ = self.make_detector(stt, vad=vad, gate=gate, clap=clap)

        gate.playback_started(1.0)
        self.assertIsNone(detector.process_samples([9.0] + [0.0] * 511, 16_000, 1.1))
        self.assertEqual(vad.accepted, 0)
        self.assertGreaterEqual(vad.resets, 1)
        self.assertEqual(worker.submitted_count, 0)
        gate.playback_finished(2.0)
        self.assertIsNone(detector.process_samples([1.0] + [0.0] * 511, 16_000, 2.2))
        self.assertEqual(vad.accepted, 0)
        detector.process_samples([1.0] + [0.0] * 511, 16_000, 2.6)
        wake = pump_for_event(detector)
        self.assertIsNotNone(wake)
        assert wake is not None
        self.assertEqual(wake.name, EventName.VOICE_WAKE_DETECTED)

    def test_single_worker_is_bounded_while_transcription_blocks(self) -> None:
        started = threading.Event()
        release = threading.Event()

        class BlockingStt(QueueWakeStt):
            def transcribe(self, audio_path: Path) -> str:
                self.paths.append(audio_path)
                started.set()
                release.wait(1.0)
                return "ordinary speech"

        stt = BlockingStt()
        vad = FakeFrameVad(every_frame=True)
        detector, worker, _clap = self.make_detector(stt, vad=vad)
        detector.process_samples([0.1] * 512, 16_000, 1.0)
        self.assertTrue(started.wait(1.0))
        for index in range(8):
            detector.process_samples([0.1] * 512, 16_000, 1.1 + index / 100.0)
        self.assertEqual(worker.submitted_count, 1)
        # Only the newest waiting candidate is kept; older ones are replaced.
        self.assertGreaterEqual(worker.dropped_count, 7)
        vad.every_frame = False
        release.set()
        deadline = time.monotonic() + 2.0
        while worker.busy and time.monotonic() < deadline:
            detector.process_samples([0.0] * 512, 16_000, time.time())
            time.sleep(0.005)
        self.assertFalse(worker.busy)
        self.assertEqual(worker.submitted_count, 2)
        self.assertFalse(stt.paths[0].exists())

    def test_wake_spoken_while_noise_is_checked_is_not_lost(self) -> None:
        release = threading.Event()
        lines: list[str] = []

        class SlowThenWake(QueueWakeStt):
            def transcribe(self, audio_path: Path) -> str:
                self.paths.append(audio_path)
                if len(self.paths) == 1:
                    release.wait(1.0)
                    return "television noise"
                return "Hey Bakshi"

        stt = SlowThenWake()
        vad = FakeFrameVad()
        gate = TtsPlaybackGate(post_playback_ms=0)
        worker = BoundedWakeTranscriber(stt, report=lines.append)
        detector = CompositeActivationDetector(clap=FakeFrameClap(gate), wake_vad=vad, wake_worker=worker, tts_gate=gate)
        detector.process_samples([1.0] + [0.0] * 511, 16_000, 1.0)   # noise segment starts checking
        detector.process_samples([1.0] + [0.0] * 511, 16_000, 1.5)   # "Hey Bakshi" arrives while busy
        release.set()
        wake = pump_for_event(detector)
        self.assertIsNotNone(wake)
        assert wake is not None
        self.assertEqual(wake.name, EventName.VOICE_WAKE_DETECTED)
        self.assertEqual([line.split()[1] for line in lines], ["attempt=no_wake", "attempt=wake"])
        self.assertTrue(all("heard=" not in line and "Bakshi" not in line for line in lines))

    def test_quiet_speech_is_boosted_but_hiss_is_not(self) -> None:
        from voice.wake_word import normalize_wake_audio
        quiet, peak, gain = normalize_wake_audio([0.02, -0.035, 0.01])
        self.assertAlmostEqual(peak, 0.035)
        self.assertAlmostEqual(gain, 10.0)
        self.assertAlmostEqual(max(abs(value) for value in quiet), 0.35)
        normal, _, gain = normalize_wake_audio([0.2, -0.35])
        self.assertAlmostEqual(gain, 2.0)
        self.assertAlmostEqual(max(abs(value) for value in normal), 0.7)
        hiss, _, gain = normalize_wake_audio([0.001, -0.002])
        self.assertEqual((gain, hiss), (1.0, (0.001, -0.002)))
        loud, _, gain = normalize_wake_audio([0.9, -0.5])
        self.assertEqual(gain, 1.0)

    def test_timers_still_ring_in_quiet_mode_but_not_with_voice_off(self) -> None:
        voice_on = {"value": True}
        with patch("voice.run_background.activation_enabled", side_effect=lambda: voice_on["value"]), \
                patch("voice.run_background.quiet_mode_enabled", return_value=True), \
                patch("voice.run_background.VoiceStatusFile"), \
                patch("voice.run_background.FasterWhisperSmallAdapter.prewarm"), \
                patch("voice.local_conversation_audio.KokoroMichaelAdapter.prewarm"), \
                patch("voice.run_background.build_adaptive_hud"), \
                patch("voice.run_background.WindowsSessionObserver") as observer:
            observer.return_value.current_state.return_value = SessionState.UNLOCKED
            host = build_activation_host(hud_token="x" * 32)
            self.assertTrue(host.warmup())
            reminders = host.on_idle.__self__
            self.assertFalse(host.dispatcher.activation_enabled())  # wake word paused by Quiet
            self.assertTrue(reminders.enabled())                    # but the timer may speak
            voice_on["value"] = False
            self.assertFalse(reminders.enabled())

    def test_missed_wake_logs_how_close_it_was_as_numbers_only(self) -> None:
        cases = [("Hey Sakshi, what time is it", "nearest_edits=1"),  # near miss: 1 letter off
                 ("pass the salt please", "nearest_edits=")]
        for heard, expected in cases:
            lines: list[str] = []
            worker = BoundedWakeTranscriber(QueueWakeStt(heard), report=lines.append)
            worker.submit([0.1] * 1600, 16_000, 1.0, 0)
            deadline = time.monotonic() + 1.0
            while worker.poll() is None and time.monotonic() < deadline:
                time.sleep(0.005)
            line = lines[0]
            if "attempt=no_wake" not in line:
                continue  # accepted as a wake word: nothing to diagnose
            self.assertIn(expected, line)
            self.assertIn(f"words={len(heard.split())}", line)
            for word in heard.replace(",", "").split():
                self.assertNotIn(word.casefold(), line.casefold().replace("no_wake", "").replace("nearest_edits", "").replace("words", ""))

    def test_nearest_edits_is_none_for_silence_and_small_for_lookalikes(self) -> None:
        parser = WakeWordParser()
        self.assertIsNone(parser.nearest_edits(""))
        self.assertEqual(parser.nearest_edits("Bakshi"), 0)
        self.assertEqual(parser.nearest_edits("okay Bakshy"), 1)
        self.assertEqual(parser.nearest_edits("बख्शी"), 0)
        # A split word is joined: "bak" and "shee" alone are further away than "bakshee".
        self.assertEqual(parser.nearest_edits("bak shee please"), 2)
        self.assertGreaterEqual(parser.nearest_edits("the weather is lovely"), 3)

    def test_wake_check_picks_only_among_the_owners_languages(self) -> None:
        class Scored(QueueWakeStt):
            used: list[str] = []

            def language_scores(self, _path, allowed):
                return {code: {"en": 0.1, "hi": 0.3}.get(code, 0.0) for code in allowed}

            def transcribe_as(self, path, language):
                self.used.append(language)
                return self.transcribe(path)

        for languages, used in ((("en", "hi", "bn"), ["hi"]), ((), [])):
            stt = Scored("हे बख्शी")
            stt.used = []
            worker = BoundedWakeTranscriber(stt, languages=languages)
            worker.submit([0.1] * 1600, 16_000, 1.0, 0)
            deadline = time.monotonic() + 1.0
            while worker.poll() is None and time.monotonic() < deadline:
                time.sleep(0.005)
            self.assertEqual(stt.used, used)

    def test_debug_switch_adds_heard_text_only_when_enabled(self) -> None:
        lines: list[str] = []
        worker = BoundedWakeTranscriber(QueueWakeStt("hello there"), report=lines.append, debug_transcripts=True)
        worker.submit([0.1] * 1600, 16_000, 1.0, 0)
        deadline = time.monotonic() + 1.0
        while worker.poll() is None and time.monotonic() < deadline:
            time.sleep(0.005)
        self.assertIn("heard='hello there'", lines[0])
        self.assertIn("clip_ms=100", lines[0])

    def test_background_host_uses_lazy_composite_detector_by_default(self) -> None:
        host = build_activation_host(hud_token="x" * 32)
        self.assertIsInstance(host.clap_agent.detector, CompositeActivationDetector)
        detector = host.clap_agent.detector
        assert isinstance(detector, CompositeActivationDetector)
        self.assertIsInstance(detector.clap, DoubleClapDetector)
        self.assertEqual(detector.clap.config.required_claps, 2)
        self.assertFalse(detector.wake_worker.busy)

    def test_host_prewarms_before_first_wake_and_quiet_pauses_only_passive_listening(self) -> None:
        with patch("voice.run_background.activation_enabled", return_value=True), \
                patch("voice.run_background.quiet_mode_enabled", return_value=False) as quiet, \
                patch("voice.run_background.VoiceStatusFile"), \
                patch("voice.run_background.FasterWhisperSmallAdapter.prewarm", side_effect=RuntimeError), \
                patch("voice.local_conversation_audio.KokoroMichaelAdapter.prewarm") as tts, \
                patch("voice.run_background.build_adaptive_hud") as adaptive_hud:
            host = build_activation_host(hud_token="x" * 32)
            self.assertTrue(host.warmup_enabled())
            self.assertFalse(host.dispatcher.activation_enabled())
            self.assertFalse(host.warmup())
            self.assertFalse(host.dispatcher.activation_enabled())
            tts.assert_not_called()
            adaptive_hud.return_value.prewarm.assert_not_called()
            with patch("voice.run_background.FasterWhisperSmallAdapter.prewarm"):
                self.assertTrue(host.warmup())
            self.assertTrue(host.dispatcher.activation_enabled())
            # The hidden drop-down panel is loaded only once models are ready.
            adaptive_hud.return_value.prewarm.assert_called_once_with()
            quiet.return_value = True
            # Quiet Mode pauses the wake word and claps only. Models stay loaded and
            # Alt+Space stays allowed, as the HUD promises (live gate 2026-11-27).
            self.assertTrue(host.warmup_enabled())
            self.assertFalse(host.dispatcher.activation_enabled())
            self.assertTrue(host.dispatcher.manual_enabled())
            self.assertTrue(host.clap_agent.request_activation(InteractionEvent(
                EventName.VOICE_WAKE_DETECTED, 5.0, "push-to-talk-hotkey", {"activation_method": "push_to_talk"},
            )))

    def test_startup_marks_report_only_observed_loads_and_ready_time(self) -> None:
        with startup_timing_log() as log, \
                patch("voice.run_background.activation_enabled", return_value=True), \
                patch("voice.run_background.VoiceStatusFile") as status, \
                patch("voice.run_background.VoiceTuningFile"), \
                patch("voice.run_background.FasterWhisperSmallAdapter.prewarm", return_value=300), \
                patch("voice.local_conversation_audio.KokoroMichaelAdapter.prewarm", return_value=400), \
                patch("voice.run_background.build_adaptive_hud"), \
                patch("voice.run_background.time.perf_counter", side_effect=(3, 3, 3.5, 3.5, 4, 4)):
            host = build_activation_host(hud_token="x" * 32, process_started=2.0)
            self.assertTrue(host.warmup())
            status.return_value.update.assert_any_call(modelsReady=True, bargeIn=unittest.mock.ANY, startupReadyMs=2000)
            rows = log.read_text(encoding="utf-8").splitlines()
            self.assertEqual([row.split(" stage=")[1] for row in rows], [
                # All hearing models: fast, Hindi/Bengali (V4) and Bengali-only (v0.2.5).
                "startup_process_start duration_ms=0", "startup_stt_load duration_ms=900",
                "startup_tts_load duration_ms=400", "startup_warmup_done duration_ms=1000",
                "startup_ready duration_ms=2000",
            ])

    def test_failed_warmup_never_publishes_ready_duration(self) -> None:
        with startup_timing_log() as log, \
                patch("voice.run_background.activation_enabled", return_value=True), \
                patch("voice.run_background.VoiceStatusFile") as status, \
                patch("voice.run_background.FasterWhisperSmallAdapter.prewarm", side_effect=RuntimeError("private fixture")), \
                patch("voice.run_background.build_adaptive_hud"):
            host = build_activation_host(hud_token="x" * 32, process_started=time.perf_counter())
            self.assertFalse(host.warmup())
            self.assertTrue(all(not call.kwargs.get("modelsReady") for call in status.return_value.update.call_args_list))
            logged = log.read_text(encoding="utf-8")
            self.assertNotIn("startup_ready", logged)
            self.assertNotIn("private fixture", logged)

    def test_wake_vad_failure_does_not_take_down_clap(self) -> None:
        class BrokenVad(FakeFrameVad):
            def accept(self, samples, sample_rate):
                raise FileNotFoundError("wake model missing")

        detector, _worker, clap = self.make_detector(
            QueueWakeStt("unused"),
            vad=BrokenVad(),
        )
        event = detector.process_samples([9.0] + [0.0] * 511, 16_000, 1.0)
        self.assertIsNotNone(event)
        assert event is not None
        self.assertEqual(event.name, EventName.CLAP_DOUBLE_DETECTED)
        self.assertEqual(clap.calls, 1)
        self.assertIsInstance(detector.last_wake_vad_error, FileNotFoundError)

    def test_wake_vad_recovers_after_a_transient_failure_without_host_restart(self) -> None:
        now = [0.0]

        class FlakyVad(FakeFrameVad):
            def accept(self, samples, sample_rate):
                self.accepted += 1
                if self.accepted == 1:
                    raise RuntimeError("temporary VAD error")
                return [0.2, -0.2] * 800 if samples[0] == 1.0 else None

        vad = FlakyVad()
        worker = BoundedWakeTranscriber(QueueWakeStt("Bakshi"))
        detector = CompositeActivationDetector(
            clap=FakeFrameClap(TtsPlaybackGate(post_playback_ms=0)),
            wake_vad=vad,
            wake_worker=worker,
            tts_gate=TtsPlaybackGate(post_playback_ms=0),
            wake_vad_retry_seconds=0.5,
            clock=lambda: now[0],
        )
        frame = [1.0] + [0.0] * 511
        self.assertIsNone(detector.process_samples(frame, 16_000, 1.0))
        self.assertIsInstance(detector.last_wake_vad_error, RuntimeError)
        now[0] = 0.25
        self.assertIsNone(detector.process_samples(frame, 16_000, 1.25))
        self.assertEqual(vad.accepted, 1)
        now[0] = 0.6
        self.assertIsNone(detector.process_samples(frame, 16_000, 1.6))
        self.assertEqual(vad.accepted, 2)
        self.assertIsNone(detector.last_wake_vad_error)
        event = pump_for_event(detector)
        self.assertIsNotNone(event)
        assert event is not None
        self.assertEqual(event.name, EventName.VOICE_WAKE_DETECTED)


class FixedSession:
    def __init__(self, state: SessionState) -> None:
        self.state = state

    def current_state(self) -> SessionState:
        return self.state


class FakeHud:
    def __init__(self) -> None:
        self.calls = 0

    def open_or_focus(self):
        self.calls += 1
        return HudOpenResult(True, False, True, True, False, hwnd=1)


class FakeListener:
    def __init__(self) -> None:
        self.calls = 0

    def start_listening(self, timestamp: float):
        self.calls += 1
        return InteractionEvent(EventName.VOICE_LISTENING, timestamp, "test")


class FakeAuth:
    def __init__(self) -> None:
        self.calls = 0

    def start(self, timestamp, *, activation_method, session_state):
        self.calls += 1
        return AuthenticationDecision(
            AuthenticationState.IDENTIFYING,
            "Identify yourself.",
            InteractionEvent(EventName.AUTH_STARTED, timestamp, "test"),
        )


class WakeActivationRoutingTests(unittest.TestCase):
    def test_off_switch_drops_queued_activation_before_routing(self) -> None:
        hud, listener, auth = FakeHud(), FakeListener(), FakeAuth()
        controller = WindowsActivationController(
            FixedSession(SessionState.UNLOCKED), hud, listener, auth
        )
        mailbox = ActivationMailbox()
        mailbox.publish(InteractionEvent(EventName.VOICE_WAKE_DETECTED, 3.0, "test"))
        outcome = ActivationDispatcher(
            mailbox, controller, activation_enabled=lambda: False
        ).dispatch_once(0)
        self.assertIsNone(outcome)
        self.assertEqual(hud.calls, 0)
        self.assertEqual(listener.calls, 0)

    def test_unlocked_wake_opens_hud_and_enters_listening(self) -> None:
        hud, listener, auth = FakeHud(), FakeListener(), FakeAuth()
        controller = WindowsActivationController(
            FixedSession(SessionState.UNLOCKED), hud, listener, auth
        )
        mailbox = ActivationMailbox()
        mailbox.publish(InteractionEvent(EventName.VOICE_WAKE_DETECTED, 3.0, "test"))
        outcome = ActivationDispatcher(mailbox, controller).dispatch_once(0)
        self.assertIsNotNone(outcome)
        assert outcome is not None
        self.assertTrue(outcome.listening_started)
        self.assertEqual(hud.calls, 1)
        self.assertEqual(listener.calls, 1)
        self.assertEqual(auth.calls, 0)

    def test_locked_or_unknown_wake_rejects_without_auth_or_unlock(self) -> None:
        for state in (SessionState.LOCKED, SessionState.UNKNOWN):
            with self.subTest(state=state):
                hud, listener, auth = FakeHud(), FakeListener(), FakeAuth()
                controller = WindowsActivationController(FixedSession(state), hud, listener, auth)
                outcome = controller.handle(
                    InteractionEvent(EventName.VOICE_WAKE_DETECTED, 3.0, "test")
                )
                self.assertEqual(outcome.routed_event.name, EventName.ACTIVATION_REJECTED)
                self.assertFalse(outcome.listening_started)
                self.assertEqual(hud.calls, 0)
                self.assertEqual(listener.calls, 0)
                self.assertEqual(auth.calls, 0)
                self.assertIsNone(outcome.authentication)


if __name__ == "__main__":
    unittest.main()
