from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from voice import doctor
from voice.barge_in_check import PassageResult, play_passage, verdict
from voice.config import VoiceSettings
from voice.conversation import VoicePipelineError, VoicePipelineStage


def _make_models(root: Path, *, small_bytes: int = 2_000_000, base_bytes: int | None = None, kokoro: bool = True) -> None:
    snapshot = root / "models--Systran--faster-whisper-small" / "snapshots" / "abc"
    snapshot.mkdir(parents=True)
    (snapshot / "model.bin").write_bytes(b"\0" * small_bytes)
    if base_bytes is not None:
        base = root / "models--Systran--faster-whisper-base" / "snapshots" / "abc"
        base.mkdir(parents=True)
        (base / "model.bin").write_bytes(b"\0" * base_bytes)
    sherpa = root / "sherpa-onnx"
    sherpa.mkdir()
    (sherpa / "silero_vad.onnx").write_bytes(b"\0" * 200_000)
    if kokoro:
        directory = sherpa / "kokoro-en-v0_19"
        (directory / "espeak-ng-data").mkdir(parents=True)
        for name in ("model.onnx", "voices.bin", "tokens.txt"):
            (directory / name).write_bytes(b"\0")


class FakeSoundDevice:
    class default:
        device = (0, 1)

    def __init__(self, output_name: str = "Speakers (Realtek(R) Audio)", input_ok: bool = True) -> None:
        self.devices = [
            {"name": "Microphone Array", "max_input_channels": 2, "max_output_channels": 0, "hostapi": 0},
            {"name": output_name, "max_input_channels": 0, "max_output_channels": 2, "hostapi": 0},
        ]
        self.input_ok = input_ok
        self.opened_streams = 0

    def query_devices(self):
        return self.devices

    def check_input_settings(self, **_settings) -> None:
        if not self.input_ok:
            raise ValueError("Invalid sample rate")

    def InputStream(self, *args, **kwargs):  # pragma: no cover - must never be called
        self.opened_streams += 1
        raise AssertionError("the doctor must not open a microphone stream")

    def OutputStream(self, *args, **kwargs):  # pragma: no cover - must never be called
        self.opened_streams += 1
        raise AssertionError("the doctor must not open a speaker stream")


class DoctorTests(unittest.TestCase):
    def test_bad_setting_is_reported_as_a_failure_naming_the_variable(self) -> None:
        settings, check = doctor.check_settings({"ULTRON_VOICE_STT_BEAM": "fast"})
        self.assertIsNone(settings)
        self.assertEqual(check.level, doctor.FAIL)
        self.assertIn("ULTRON_VOICE_STT_BEAM", check.detail)

    def test_healthy_model_folder_passes(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            _make_models(root)
            checks = doctor.check_models(root, VoiceSettings())
        self.assertTrue(all(check.level == doctor.OK for check in checks), [check.line() for check in checks])

    def test_interrupted_download_of_the_selected_model_is_a_failure(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            _make_models(root, small_bytes=0)
            checks = doctor.check_models(root, VoiceSettings())
        failed = [check for check in checks if check.level == doctor.FAIL]
        self.assertEqual(len(failed), 1)
        self.assertIn("interrupted download", failed[0].detail)

    def test_empty_files_for_an_unselected_model_are_only_a_warning(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            _make_models(root, base_bytes=0)
            self.assertFalse(any("'base'" in check.name for check in doctor.check_models(root, VoiceSettings())))
            checks = doctor.check_models(root, VoiceSettings(), all_models=True)
        self.assertEqual([check.level for check in checks if "'base'" in check.name], [doctor.WARN])
        self.assertFalse(any(check.level == doctor.FAIL for check in checks))

    def test_missing_models_and_missing_folder_are_failures(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            _make_models(root, kokoro=False)
            checks = doctor.check_models(root, VoiceSettings(stt_model="large-v3-turbo"))
            names = {check.name for check in checks if check.level == doctor.FAIL}
            self.assertEqual(names, {"speech recognition model 'large-v3-turbo'", "voice model (Kokoro)"})
            missing = doctor.check_models(root / "absent", VoiceSettings())
        self.assertEqual([check.level for check in missing], [doctor.FAIL])

    def test_gpu_is_not_required_when_cpu_is_selected(self) -> None:
        self.assertEqual(doctor.check_gpu(VoiceSettings(stt_device="cpu")).level, doctor.OK)

    def test_missing_gpu_is_a_warning_in_auto_mode_and_a_failure_when_cuda_is_forced(self) -> None:
        fake = mock.Mock()
        fake.get_cuda_device_count.return_value = 0
        with mock.patch.dict("sys.modules", {"ctranslate2": fake}):
            self.assertEqual(doctor.check_gpu(VoiceSettings(stt_device="auto")).level, doctor.WARN)
            self.assertEqual(doctor.check_gpu(VoiceSettings(stt_device="cuda")).level, doctor.FAIL)

    def test_audio_devices_are_reported_without_opening_a_stream(self) -> None:
        fake = FakeSoundDevice()
        checks = doctor.check_audio_devices(VoiceSettings(), fake)
        self.assertEqual([check.level for check in checks], [doctor.OK, doctor.OK])
        self.assertIn("Microphone Array", checks[0].detail)
        self.assertEqual(fake.opened_streams, 0)

    def test_wireless_speaker_gets_an_interruption_warning_unless_barge_in_is_off(self) -> None:
        fake = FakeSoundDevice(output_name="Speakers (Echo\r\nDot-34K)")
        checks = doctor.check_audio_devices(VoiceSettings(), fake)
        self.assertEqual(checks[-1].level, doctor.WARN)
        self.assertIn("barge_in_check", checks[-1].detail)
        self.assertNotIn("\n", checks[1].detail)
        quiet = doctor.check_audio_devices(VoiceSettings(barge_in="off"), fake)
        self.assertTrue(all(check.level == doctor.OK for check in quiet))

    def test_unusable_microphone_and_bad_device_index_are_failures(self) -> None:
        checks = doctor.check_audio_devices(VoiceSettings(), FakeSoundDevice(input_ok=False))
        self.assertEqual(checks[0].level, doctor.FAIL)
        checks = doctor.check_audio_devices(VoiceSettings(microphone_device=1, speaker_device=0), FakeSoundDevice())
        self.assertEqual([check.level for check in checks], [doctor.FAIL, doctor.FAIL])

    def test_server_that_is_not_running_is_a_warning_not_a_failure(self) -> None:
        with mock.patch.dict(os.environ, {"ULTRON_LOCAL_BASE_URL": "http://127.0.0.1:9"}):
            check = doctor.check_core(timeout_seconds=0.5)
        self.assertEqual(check.level, doctor.WARN)

    def test_non_loopback_server_address_is_refused(self) -> None:
        with mock.patch.dict(os.environ, {"ULTRON_LOCAL_BASE_URL": "http://example.com"}):
            self.assertEqual(doctor.check_core().level, doctor.FAIL)


class FakeDetector:
    echo_gain = 0.12


class FakeMonitor:
    """Fires after a set number of playback blocks, like a user speaking mid-reply."""

    def __init__(self, trigger_after: int | None = None, failure: str | None = None) -> None:
        self.detector = FakeDetector()
        self.trigger_after = trigger_after
        self.failure = failure
        self.blocks = 0
        self.triggered = False
        self.started = False
        self.closed = False

    def start(self) -> None:
        self.started = True

    def note_playback(self, rms: float) -> None:
        self.blocks += 1
        if self.trigger_after is not None and self.blocks >= self.trigger_after:
            self.triggered = True

    def close(self) -> None:
        self.closed = True


class FakeTts:
    """Writes ten blocks, checking ``playback_allowed`` before each like the real adapter."""

    def __init__(self, clock: dict[str, float]) -> None:
        self.on_playback_level = None
        self.playback_allowed = None
        self.clock = clock
        self.blocks_written = 0

    def speak(self, text: str) -> None:
        for _ in range(10):
            if self.playback_allowed is not None and not self.playback_allowed():
                raise VoicePipelineError(VoicePipelineStage.TTS, "stopped")
            self.clock["now"] += 0.05
            self.blocks_written += 1
            self.on_playback_level(0.2)


class BargeInCheckTests(unittest.TestCase):
    def test_uninterrupted_passage_plays_to_the_end_and_releases_everything(self) -> None:
        clock = {"now": 0.0}
        tts, monitor = FakeTts(clock), FakeMonitor()
        result = play_passage(tts, monitor, "hello", clock=lambda: clock["now"])
        self.assertEqual(result, PassageResult(False, None, 0.12, None))
        self.assertEqual(tts.blocks_written, 10)
        self.assertTrue(monitor.started and monitor.closed)
        self.assertIsNone(tts.on_playback_level)
        self.assertIsNone(tts.playback_allowed)

    def test_interruption_stops_playback_and_reports_the_delay(self) -> None:
        clock = {"now": 0.0}
        tts, monitor = FakeTts(clock), FakeMonitor(trigger_after=4)
        result = play_passage(tts, monitor, "hello", clock=lambda: clock["now"])
        self.assertTrue(result.triggered)
        self.assertEqual(tts.blocks_written, 4)
        self.assertAlmostEqual(result.seconds_to_trigger, 0.15, places=2)
        self.assertTrue(monitor.closed)

    def test_playback_failure_that_is_not_an_interruption_is_raised(self) -> None:
        class BrokenTts(FakeTts):
            def speak(self, text: str) -> None:
                raise VoicePipelineError(VoicePipelineStage.TTS, "no speaker")

        monitor = FakeMonitor()
        with self.assertRaises(VoicePipelineError):
            play_passage(BrokenTts({"now": 0.0}), monitor, "hello")
        self.assertTrue(monitor.closed)

    def test_verdicts(self) -> None:
        quiet = PassageResult(False, None, 0.1, None)
        fired = PassageResult(True, 1.4, 0.1, None)
        self.assertEqual(verdict([quiet] * 3, [fired] * 2, 2.2)[0], "works")

        outcome, advice = verdict([quiet, fired, quiet], [fired] * 2, 2.2)
        self.assertEqual(outcome, "self_triggers")
        self.assertTrue(any("ULTRON_VOICE_BARGE_IN_MARGIN=3.3" in line for line in advice))
        # At the ceiling there is no higher margin to suggest.
        self.assertFalse(any("MARGIN=" in line for line in verdict([fired], [fired], 6.0)[1]))

        outcome, advice = verdict([quiet] * 3, [fired, quiet], 2.0)
        self.assertEqual(outcome, "misses")
        self.assertTrue(any("ULTRON_VOICE_BARGE_IN_MARGIN=1.5" in line for line in advice))
        self.assertFalse(any("MARGIN=" in line for line in verdict([quiet], [quiet], 1.3)[1]))

        broken = PassageResult(False, None, None, "PortAudioError")
        self.assertEqual(verdict([broken], [], 2.2)[0], "no_microphone")


if __name__ == "__main__":
    unittest.main()
