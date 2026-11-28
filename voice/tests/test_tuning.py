from __future__ import annotations

import json
import os
import types
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from voice.local_conversation_audio import (
    HINDI_SPEAKER_ID,
    MICHAEL_SPEAKER_ID,
    KokoroMichaelAdapter,
    SileroVadMicrophoneCapture,
)
from voice.tuning import KOKORO_V1_VOICES, KOKORO_VOICES, VoiceTuningFile


class VoiceTuningTests(unittest.TestCase):
    def test_missing_damaged_and_out_of_range_files_keep_the_defaults(self) -> None:
        with TemporaryDirectory() as folder:
            path = Path(folder) / "voice-tuning.json"
            tuning = VoiceTuningFile(path)
            self.assertEqual(tuning.end_silence_seconds(0.8), 0.8)
            self.assertEqual(tuning.tts_speed(1.0), 1.0)
            path.write_text("{not json", encoding="utf-8")
            self.assertEqual(tuning.end_silence_seconds(0.8), 0.8)
            path.write_text(json.dumps({"endSilenceMs": 50, "ttsSpeed": 9}), encoding="utf-8")
            self.assertEqual(tuning.end_silence_seconds(0.8), 0.8)
            self.assertEqual(tuning.tts_speed(1.0), 1.0)
            path.write_text(json.dumps({"endSilenceMs": "900", "ttsSpeed": True}), encoding="utf-8")
            self.assertEqual(tuning.end_silence_seconds(0.8), 0.8)
            self.assertEqual(tuning.tts_speed(1.0), 1.0)

    def test_valid_values_apply_and_a_later_change_is_picked_up(self) -> None:
        with TemporaryDirectory() as folder:
            path = Path(folder) / "voice-tuning.json"
            path.write_text(json.dumps({"endSilenceMs": 1000, "ttsSpeed": 1.15}), encoding="utf-8")
            tuning = VoiceTuningFile(path)
            self.assertEqual(tuning.end_silence_seconds(0.8), 1.0)
            self.assertEqual(tuning.tts_speed(1.0), 1.15)
            path.write_text(json.dumps({"endSilenceMs": 650}), encoding="utf-8")
            stat = path.stat()
            os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000))
            self.assertEqual(tuning.end_silence_seconds(0.8), 0.65)
            self.assertEqual(tuning.tts_speed(1.0), 1.0)

    def test_capture_reads_the_live_end_of_speech_wait(self) -> None:
        live = {"value": 1.2}
        capture = SileroVadMicrophoneCapture(
            model_path=Path("unused.onnx"), silence_seconds=0.8, silence_seconds_provider=lambda: live["value"],
        )
        self.assertEqual(capture.current_silence_seconds(), 1.2)
        live["value"] = 99.0  # nonsense from a broken provider is ignored
        self.assertEqual(capture.current_silence_seconds(), 0.8)

        def broken() -> float:
            raise OSError("file vanished")

        capture.silence_seconds_provider = broken
        self.assertEqual(capture.current_silence_seconds(), 0.8)

    def test_voice_choice_uses_only_known_kokoro_voices(self) -> None:
        with TemporaryDirectory() as folder:
            path = Path(folder) / "voice-tuning.json"
            tuning = VoiceTuningFile(path)
            self.assertEqual(tuning.tts_voice("michael"), "michael")
            for bad in ("Adam", "bella", "../x", 5, None, True, ["george"]):
                path.write_text(json.dumps({"ttsVoice": bad}), encoding="utf-8")
                stat = path.stat()
                os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000))
                self.assertEqual(tuning.tts_voice("michael"), "michael", bad)
            path.write_text(json.dumps({"ttsVoice": "george"}), encoding="utf-8")
            stat = path.stat()
            os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 2_000_000))
            self.assertEqual(tuning.tts_voice("michael"), "george")
            self.assertEqual(KOKORO_VOICES, {"michael": 6, "adam": 5, "george": 9, "lewis": 10})
            # Kokoro v1.0 voices are valid choices too.
            path.write_text(json.dumps({"ttsVoice": "onyx"}), encoding="utf-8")
            stat = path.stat()
            os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 3_000_000))
            self.assertEqual(tuning.tts_voice("michael"), "onyx")
            self.assertTrue(set(KOKORO_VOICES) < set(KOKORO_V1_VOICES))

    def test_voice_names_resolve_per_model_and_hindi_text_gets_a_hindi_voice(self) -> None:
        # Kokoro v1.0 (multi-language) has more voices and different speaker ids.
        with TemporaryDirectory() as folder:
            old_dir = Path(folder) / "kokoro-en-v0_19"
            new_dir = Path(folder) / "kokoro-multi-lang-v1_0"
            old_dir.mkdir()
            new_dir.mkdir()
            (new_dir / "lexicon-us-en.txt").write_text("", encoding="utf-8")
            old = KokoroMichaelAdapter(model_directory=old_dir)
            new = KokoroMichaelAdapter(model_directory=new_dir)
            self.assertFalse(old.multilang)
            self.assertTrue(new.multilang)
            for voice, old_id, new_id in (("michael", 6, 16), ("george", 9, 26), ("onyx", 6, 17), ("nobody", 6, 16)):
                old.speaker_provider = lambda voice=voice: voice
                new.speaker_provider = lambda voice=voice: voice
                self.assertEqual(old.current_speaker(), old_id, voice)
                self.assertEqual(new.current_speaker(), new_id, voice)
            self.assertEqual(new.language_for("Your timer is done."), "en")
            self.assertEqual(new.language_for("आपका टाइमर पूरा हो गया है।"), "hi")
            self.assertEqual(old.language_for("आपका टाइमर पूरा हो गया है।"), "en", "the old model has no Hindi")
            self.assertEqual(HINDI_SPEAKER_ID, 33)

    def test_a_hindi_question_starts_loading_the_hindi_voice_in_the_background(self) -> None:
        # The Hindi engine takes ~6 s to load; start while the AI is still thinking.
        with TemporaryDirectory() as folder:
            new_dir = Path(folder) / "kokoro-multi-lang-v1_0"
            new_dir.mkdir()
            (new_dir / "lexicon-us-en.txt").write_text("", encoding="utf-8")
            adapter = KokoroMichaelAdapter(model_directory=new_dir)
            loads: list[str] = []
            adapter._build_tts = lambda _sherpa, language: loads.append(language) or object()  # type: ignore[method-assign]
            self.assertIsNone(adapter.prepare_language("What time is it?"))
            worker = adapter.prepare_language("अभी कितने बजे हैं?")
            self.assertIsNotNone(worker)
            worker.join(5.0)  # type: ignore[union-attr]
            self.assertEqual(loads, ["hi"])
            self.assertIsNone(adapter.prepare_language("और एक सवाल"), "loaded once")
            old = KokoroMichaelAdapter(model_directory=Path(folder))
            self.assertIsNone(old.prepare_language("अभी कितने बजे हैं?"), "the old model has no Hindi")

    def test_voice_choice_is_read_for_every_unit(self) -> None:
        live = {"value": 9}
        adapter = KokoroMichaelAdapter(model_directory=Path("."), speaker_provider=lambda: live["value"])

        class GenerationConfig:
            pass

        sherpa = types.SimpleNamespace(GenerationConfig=GenerationConfig)
        self.assertEqual(adapter._generation_config(sherpa).sid, 9)
        live["value"] = 5
        self.assertEqual(adapter._generation_config(sherpa).sid, 5)
        live["value"] = 3  # not one of Ultron's voices: keep Michael
        self.assertEqual(adapter._generation_config(sherpa).sid, MICHAEL_SPEAKER_ID)

        def broken() -> int:
            raise OSError("file vanished")

        adapter.speaker_provider = broken
        self.assertEqual(adapter._generation_config(sherpa).sid, MICHAEL_SPEAKER_ID)
        self.assertEqual(KokoroMichaelAdapter(model_directory=Path("."))._generation_config(sherpa).sid, MICHAEL_SPEAKER_ID)

    def test_hindi_voice_is_read_per_unit_without_changing_english(self) -> None:
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "lexicon-us-en.txt").touch()
            path = root / "voice-tuning.json"
            tuning = VoiceTuningFile(path)
            adapter = KokoroMichaelAdapter(model_directory=root, hindi_speaker_provider=tuning.tts_hindi_voice)
            hindi_engine = object()
            adapter._tts_hindi = hindi_engine
            sherpa = types.SimpleNamespace(GenerationConfig=types.SimpleNamespace)
            english = object()
            config = types.SimpleNamespace(speed=0.9)
            self.assertEqual(adapter._engine_for(sherpa, english, config, "English"), (english, config))
            for name, sid in ((None, 33), ("psi", 34), ("alpha", 31), ("beta", 32), ("george", 33)):
                path.write_text(json.dumps({"ttsHindiVoice": name}), encoding="utf-8")
                tuning._stamp = None
                engine, chosen = adapter._engine_for(sherpa, english, config, "नमस्ते")
                self.assertIs(engine, hindi_engine)
                self.assertEqual(chosen.sid, sid)
                self.assertEqual(chosen.speed, 0.9)

    def test_speaker_meter_reports_ultrons_own_voice_level(self) -> None:
        # The HUD orb spins with Ultron's voice; the meter must never break playback.
        import numpy as np

        adapter = KokoroMichaelAdapter(model_directory=Path("."))
        levels: list[float] = []
        adapter.on_speaker_meter = levels.append
        adapter._report_playback_level(np, np.full(800, 0.1, dtype=np.float32))
        adapter._report_playback_level(np, np.full(800, 0.9, dtype=np.float32))
        adapter._report_playback_level(np, np.zeros(0, dtype=np.float32))
        self.assertEqual(len(levels), 2)
        self.assertAlmostEqual(levels[0], 0.5, places=2)
        self.assertEqual(levels[1], 1.0, "clamped")
        echo: list[float] = []
        adapter.on_playback_level = echo.append
        adapter._report_playback_level(np, np.full(800, 0.1, dtype=np.float32))
        self.assertAlmostEqual(echo[0], 0.1, places=3, msg="the barge-in reference stays the raw RMS")

        def broken(_level: float) -> None:
            raise RuntimeError("HUD down")

        adapter.on_speaker_meter = broken
        adapter._report_playback_level(np, np.full(800, 0.1, dtype=np.float32))  # must not raise

    def test_voice_speed_is_read_for_every_unit(self) -> None:
        live = {"value": 1.2}
        adapter = KokoroMichaelAdapter(model_directory=Path("."), speed=1.0, speed_provider=lambda: live["value"])

        class GenerationConfig:
            pass

        sherpa = types.SimpleNamespace(GenerationConfig=GenerationConfig)
        self.assertEqual(adapter._generation_config(sherpa).speed, 1.2)
        live["value"] = 0.9
        self.assertEqual(adapter._generation_config(sherpa).speed, 0.9)
        live["value"] = 7.0
        self.assertEqual(adapter._generation_config(sherpa).speed, 1.0)
