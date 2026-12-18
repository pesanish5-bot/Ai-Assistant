from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from voice.config import VoiceConfigError, VoiceSettings
from voice.state import (
    ALLOWED_TRANSITIONS,
    InvalidVoiceTransition,
    StateChange,
    VoiceState,
    VoiceStateMachine,
    VoiceStatusFile,
)


class VoiceSettingsTests(unittest.TestCase):
    def test_defaults_match_the_documented_values(self) -> None:
        settings = VoiceSettings.from_env({})
        self.assertEqual(settings.stt_model, "small")
        self.assertEqual(settings.stt_device, "auto")
        self.assertIsNone(settings.stt_language)
        self.assertEqual(settings.stt_beam_size, 5)
        self.assertEqual(settings.stt_hotwords, "Bakshi")
        self.assertEqual(settings.vad_threshold, 0.45)
        self.assertEqual(settings.end_silence_ms, 800)
        self.assertEqual(settings.wake_silence_ms, 600)
        self.assertEqual(settings.follow_up_turns, 3)
        self.assertEqual(settings.tts_gain, 1.8)
        self.assertEqual(settings.barge_in, "auto")
        self.assertIsNone(settings.microphone_device)
        self.assertIsNone(settings.speaker_device)

    def test_reads_and_normalizes_overrides(self) -> None:
        settings = VoiceSettings.from_env({
            "BAKSHI_VOICE_STT_MODEL": " Turbo ",
            "BAKSHI_VOICE_STT_DEVICE": "CUDA",
            "BAKSHI_VOICE_STT_LANGUAGE": "EN",
            "BAKSHI_VOICE_STT_BEAM": "1",
            "BAKSHI_VOICE_STT_HOTWORDS": "Bakshi, Kokoro ,, Tailscale",
            "BAKSHI_VOICE_BARGE_IN": "off",
            "BAKSHI_VOICE_MIC_DEVICE": "1",
            "BAKSHI_VOICE_SPEAKER_DEVICE": "3",
            "BAKSHI_VOICE_TTS_SPEED": "1.1",
        })
        self.assertEqual(settings.stt_model, "large-v3-turbo")
        self.assertEqual(settings.stt_device, "cuda")
        self.assertEqual(settings.stt_language, "en")
        self.assertEqual(settings.stt_beam_size, 1)
        self.assertEqual(settings.stt_hotwords, "Bakshi, Kokoro, Tailscale")
        self.assertEqual(settings.barge_in, "off")
        self.assertEqual((settings.microphone_device, settings.speaker_device), (1, 3))
        self.assertEqual(settings.tts_speed, 1.1)
        self.assertIsNone(VoiceSettings.from_env({"BAKSHI_VOICE_STT_LANGUAGE": "auto"}).stt_language)

    def test_every_bad_value_names_its_setting(self) -> None:
        for name, value in [
            ("BAKSHI_VOICE_STT_MODEL", "enormous"),
            ("BAKSHI_VOICE_STT_DEVICE", "tpu"),
            ("BAKSHI_VOICE_STT_LANGUAGE", "english!"),
            ("BAKSHI_VOICE_STT_BEAM", "0"),
            ("BAKSHI_VOICE_VAD_THRESHOLD", "1.5"),
            ("BAKSHI_VOICE_VAD_THRESHOLD", "loud"),
            ("BAKSHI_VOICE_END_SILENCE_MS", "100"),
            ("BAKSHI_VOICE_WAKE_SILENCE_MS", "abc"),
            ("BAKSHI_VOICE_EARLY_STT_MS", "900"),
            ("BAKSHI_VOICE_HOLD_MS", "9000"),
            ("BAKSHI_VOICE_FOLLOW_UP_TURNS", "9"),
            ("BAKSHI_VOICE_TTS_GAIN", "10"),
            ("BAKSHI_VOICE_TTS_SPEED", "3"),
            ("BAKSHI_VOICE_BARGE_IN", "maybe"),
            ("BAKSHI_VOICE_BARGE_IN_MARGIN", "0.5"),
            ("BAKSHI_VOICE_MIC_DEVICE", "front"),
            ("BAKSHI_VOICE_SPEAKER_DEVICE", "-2"),
        ]:
            with self.subTest(name=name, value=value):
                with self.assertRaises(VoiceConfigError) as raised:
                    VoiceSettings.from_env({name: value})
                self.assertIn(name, str(raised.exception))

    def test_description_is_plain_data(self) -> None:
        description = VoiceSettings.from_env({}).describe()
        json.dumps(description)
        self.assertEqual(description["sttLanguage"], "auto")
        self.assertEqual(description["earlySttMs"], 300)
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_EARLY_STT_MS": "0"}).early_stt_ms, 0)
        self.assertEqual(description["holdMs"], 2500)
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_HOLD_MS": "0"}).hold_ms, 0)


class VoiceStateMachineTests(unittest.TestCase):
    def test_a_normal_turn_and_an_interruption_are_valid_paths(self) -> None:
        changes: list[StateChange] = []
        machine = VoiceStateMachine(on_change=changes.append, strict=True)
        for state, reason in [
            (VoiceState.LISTENING_FOR_WAKE_WORD, "models_ready"),
            (VoiceState.PROCESSING, "wake"),
            (VoiceState.SPEAKING, "tts"),
            (VoiceState.INTERRUPTED, "barge_in"),
            (VoiceState.LISTENING, "microphone"),
            (VoiceState.PROCESSING, "stt"),
            (VoiceState.SPEAKING, "tts"),
            (VoiceState.LISTENING_FOR_WAKE_WORD, "session_ended"),
        ]:
            machine.to(state, reason)
        self.assertEqual(len(changes), 8)
        self.assertTrue(all(change.valid for change in changes))
        self.assertEqual(machine.invalid_transitions, 0)
        self.assertEqual(changes[3].previous, VoiceState.SPEAKING)
        self.assertEqual(changes[3].reason, "barge_in")

    def test_repeating_the_current_state_is_not_a_change(self) -> None:
        machine = VoiceStateMachine()
        self.assertIsNone(machine.to(VoiceState.IDLE))
        self.assertEqual(machine.history(), [])

    def test_unexpected_transitions_fail_in_strict_mode_and_are_recorded_in_production(self) -> None:
        with self.assertRaises(InvalidVoiceTransition):
            VoiceStateMachine(strict=True).to(VoiceState.INTERRUPTED, "nothing was happening")

        machine = VoiceStateMachine()
        change = machine.to(VoiceState.INTERRUPTED, "nothing was happening")
        self.assertIsNotNone(change)
        self.assertFalse(change.valid)
        self.assertEqual(machine.invalid_transitions, 1)
        self.assertIs(machine.state, VoiceState.INTERRUPTED, "production never strands the assistant")

    def test_every_state_has_an_exit_and_error_always_recovers(self) -> None:
        for state in VoiceState:
            self.assertTrue(ALLOWED_TRANSITIONS[state], state)
            if state is not VoiceState.ERROR:
                self.assertIn(VoiceState.ERROR, ALLOWED_TRANSITIONS[state])
        self.assertIn(VoiceState.IDLE, ALLOWED_TRANSITIONS[VoiceState.ERROR])

    def test_a_failing_observer_does_not_break_the_transition(self) -> None:
        def explode(change: StateChange) -> None:
            raise RuntimeError("observer bug")

        machine = VoiceStateMachine(on_change=explode)
        machine.to(VoiceState.LISTENING)
        self.assertIs(machine.state, VoiceState.LISTENING)

    def test_status_file_reflects_state_and_diagnostic_fields(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "runtime" / "voice-status.json"
            status = VoiceStatusFile(path, static={"settings": {"sttModel": "small"}})
            machine = VoiceStateMachine(on_change=status.on_change)
            machine.to(VoiceState.LISTENING, "microphone")
            status.update(sttActiveDevice="cuda")
            document = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(document["state"], "listening")
            self.assertEqual(document["previous"], "idle")
            self.assertEqual(document["reason"], "microphone")
            self.assertEqual(document["sttActiveDevice"], "cuda")
            self.assertEqual(document["settings"], {"sttModel": "small"})
            self.assertEqual(list(path.parent.glob("*.tmp")), [])


if __name__ == "__main__":
    unittest.main()
