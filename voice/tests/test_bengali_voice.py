"""Bengali replies are spoken with the Mimic 3 Bengali pack (owner request 2026-12-09)."""

from __future__ import annotations

import json
import types
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from voice.local_conversation_audio import (
    BENGALI_MODEL_FILE,
    bengali_voice_directory,
    KokoroMichaelAdapter,
    resample_linear,
)
from voice.speech_text import BENGALI_NOTICE, bengali_speech, speakable_language_text, speakable_language_units, split_english_in_bengali
from voice.tuning import VoiceTuningFile


def bengali_pack(folder: Path) -> Path:
    pack = folder / "vits-mimic3-bn-multi_low"
    (pack / "espeak-ng-data").mkdir(parents=True)
    (pack / BENGALI_MODEL_FILE).write_bytes(b"onnx")
    (pack / "tokens.txt").write_text("a 1\n", encoding="utf-8")
    return pack


class FakeEngine:
    def __init__(self, rate: int) -> None:
        self.sample_rate = rate


def fake_sherpa(created: list[object]) -> types.ModuleType:
    module = types.ModuleType("sherpa_onnx")

    class Config:
        def __init__(self, **kwargs) -> None:
            self.__dict__.update(kwargs)

        def validate(self) -> bool:
            return True

    module.OfflineTtsVitsModelConfig = Config
    module.OfflineTtsModelConfig = Config
    module.OfflineTtsConfig = Config
    module.GenerationConfig = lambda: types.SimpleNamespace(sid=0, speed=1.0, silence_scale=0.2)

    def offline_tts(config):
        engine = FakeEngine(22050)
        engine.config = config
        created.append(engine)
        return engine

    module.OfflineTts = offline_tts
    return module


class BengaliVoiceTests(unittest.TestCase):
    def adapter(self, folder: Path, *, with_pack: bool, speaker: int = 0) -> KokoroMichaelAdapter:
        kokoro = folder / "kokoro"
        kokoro.mkdir()
        return KokoroMichaelAdapter(
            model_directory=kokoro,
            bengali_model_directory=bengali_pack(folder) if with_pack else folder / "missing",
            bengali_speaker_provider=lambda: speaker,
        )

    def test_bengali_letters_pick_the_bengali_voice_only_when_the_pack_is_installed(self) -> None:
        with TemporaryDirectory() as folder:
            (Path(folder) / "a").mkdir()
            (Path(folder) / "b").mkdir()
            installed = self.adapter(Path(folder) / "a", with_pack=True)
            missing = self.adapter(Path(folder) / "b", with_pack=False)
            self.assertTrue(installed.bengali_available())
            self.assertEqual(installed.language_for("আমি বকশী।"), "bn")
            self.assertEqual(installed.language_for("Hello there."), "en")
            self.assertEqual(installed.language_for("৫০%"), "en", "Bengali digits alone are not Bengali speech")
            self.assertFalse(missing.bengali_available())
            self.assertEqual(missing.language_for("আমি বকশী।"), "en")

    def test_engine_uses_the_hud_speaker_and_the_reply_speed(self) -> None:
        created: list[object] = []
        sherpa = fake_sherpa(created)
        with TemporaryDirectory() as folder:
            adapter = self.adapter(Path(folder), with_pack=True, speaker=7)
            english = object()
            generation = types.SimpleNamespace(sid=3, speed=1.15, silence_scale=0.2)
            engine, unit_generation = adapter._engine_for(sherpa, english, generation, "আপনার টাইমার শেষ।")
            self.assertIs(engine, created[0])
            self.assertEqual(unit_generation.sid, 7)
            self.assertEqual(unit_generation.speed, 1.15)
            self.assertTrue(engine.config.model.vits.model.endswith(BENGALI_MODEL_FILE))
            # Loaded once, reused for the next Bengali sentence; English is untouched.
            adapter._engine_for(sherpa, english, generation, "ধন্যবাদ।")
            self.assertEqual(len(created), 1)
            self.assertIs(adapter._engine_for(sherpa, english, generation, "Thanks.")[0], english)

    def test_speaker_out_of_range_falls_back_to_the_first_voice(self) -> None:
        with TemporaryDirectory() as folder:
            self.assertEqual(self.adapter(Path(folder), with_pack=True, speaker=40).current_bengali_speaker(), 0)

    def test_text_passes_through_only_with_a_bengali_voice(self) -> None:
        reply = "আমি বকশী। Hello."
        self.assertEqual(speakable_language_text(reply), BENGALI_NOTICE)
        self.assertEqual(speakable_language_text(reply, bengali_voice=True), reply)
        units = ["Here you go.", "আমি বকশী।", "Anything else?"]
        self.assertEqual(list(speakable_language_units(iter(units), bengali_voice=True)), units)

    def test_piper_is_preferred_when_present_and_either_can_be_chosen(self) -> None:
        with TemporaryDirectory() as folder:
            root = Path(folder)
            mimic = bengali_pack(root)
            self.assertEqual(bengali_voice_directory(root), mimic)
            piper = root / "vits-piper-bn_BD-google-medium"
            (piper / "espeak-ng-data").mkdir(parents=True)
            (piper / "model.onnx").write_bytes(b"onnx")
            (piper / "tokens.txt").write_text("a 1\n", encoding="utf-8")
            self.assertEqual(bengali_voice_directory(root), piper)
            self.assertEqual(bengali_voice_directory(root, "mimic3"), mimic)
            self.assertEqual(bengali_voice_directory(root, "piper"), piper)
            created: list[object] = []
            adapter = KokoroMichaelAdapter(model_directory=root / "kokoro", bengali_model_directory=piper)
            self.assertTrue(adapter.bengali_available())
            engine, _ = adapter._engine_for(fake_sherpa(created), object(), types.SimpleNamespace(sid=0, speed=1.0), "ধন্যবাদ।")
            self.assertTrue(engine.config.model.vits.model.endswith("model.onnx"))
        with TemporaryDirectory() as folder:
            self.assertEqual(bengali_voice_directory(Path(folder)).name, "vits-mimic3-bn-multi_low")

    def test_a_bengali_mm_hmm_never_waits_for_the_voice_to_load(self) -> None:
        import sys
        from unittest.mock import patch
        with TemporaryDirectory() as folder, patch.dict(sys.modules, {
            "sherpa_onnx": fake_sherpa([]), "sounddevice": types.ModuleType("sounddevice"),
        }):
            adapter = self.adapter(Path(folder), with_pack=True)
            prepared: list[str] = []
            adapter.prepare_language = prepared.append  # type: ignore[method-assign]
            self.assertEqual(adapter.play_backchannel("হুম।"), 0.0)
            self.assertEqual(prepared, ["হুম।"], "loaded in the background for next time")

    def test_english_words_in_a_bengali_sentence_go_to_the_english_voice(self) -> None:
        self.assertEqual(split_english_in_bengali("আমি তোমাকে WhatsApp এ মেসেজ পাঠাবো।"), ["আমি তোমাকে", "WhatsApp", "এ মেসেজ পাঠাবো।"])
        self.assertEqual(split_english_in_bengali("Google Drive, Gmail দুটোই দেখো।"), ["Google Drive, Gmail", "দুটোই দেখো।"])
        # Reliability sprint P1-9: technical terms are never cut at their dot or plus.
        self.assertEqual(split_english_in_bengali("আমি WhatsApp এ API ও Next.js চাই।"), ["আমি", "WhatsApp", "এ", "API", "ও", "Next.js", "চাই।"])
        self.assertEqual(split_english_in_bengali("Node.js আর C++ শেখো।"), ["Node.js", "আর", "C++", "শেখো।"])
        self.assertEqual(split_english_in_bengali("আমি WhatsApp খুলছি."), ["আমি", "WhatsApp", "খুলছি."])
        self.assertEqual(split_english_in_bengali("শুধু বাংলা।"), ["শুধু বাংলা।"])
        self.assertEqual(split_english_in_bengali("Only English, no change."), ["Only English, no change."])
        units = list(speakable_language_units(iter(["তোমার meeting টা কখন?", "Sure."]), bengali_voice=True))
        self.assertEqual(units, ["তোমার", "meeting", "টা কখন?", "Sure."])

    def test_clock_times_in_bengali_become_words(self) -> None:
        cases = {
            "মিটিং 4:30 এ": "মিটিং সাড়ে চারটে এ",
            "মিটিং ১৬:০০": "মিটিং চারটে",
            "ট্রেন 1:30": "ট্রেন দেড়টা",
            "ক্লাস 10:45": "ক্লাস পৌনে এগারোটা",
            "ক্লাস 9:15": "ক্লাস সোয়া নটা",
            "অ্যালার্ম 7:05": "অ্যালার্ম সাতটা বেজে 5",
            "স্কোর 3.25": "স্কোর 3.25",
            "সময় 25:99": "সময় 25:99",
            "Meeting at 4:30": "Meeting at 4:30",
        }
        for text, spoken in cases.items():
            with self.subTest(text=text):
                self.assertEqual(bengali_speech(text), spoken)
        self.assertEqual(speakable_language_text("মিটিং 4:30 এ", bengali_voice=True), "মিটিং সাড়ে চারটে এ")
        self.assertEqual(list(speakable_language_units(iter(["কাল 9:15 এ।"]), bengali_voice=True)), ["কাল সোয়া নটা এ।"])

    def test_resample_keeps_duration(self) -> None:
        one_second = np.sin(np.linspace(0, 440 * 2 * np.pi, 22050)).astype(np.float32)
        out = resample_linear(np, one_second, 22050, 24000)
        self.assertEqual(len(out), 24000)
        self.assertEqual(out.dtype, np.float32)
        self.assertIs(resample_linear(np, one_second, 24000, 24000), one_second)

    def test_hud_choice_maps_to_speaker_ids(self) -> None:
        with TemporaryDirectory() as folder:
            path = Path(folder) / "voice-tuning.json"
            tuning = VoiceTuningFile(path)
            self.assertEqual(tuning.tts_bengali_speaker(), 0)
            for value, expected in (("bn1", 0), ("bn16", 15), ("bn17", 0), ("x", 0), (5, 0)):
                path.write_text(json.dumps({"ttsBengaliVoice": value}), encoding="utf-8")
                self.assertEqual(VoiceTuningFile(path).tts_bengali_speaker(), expected, value)


if __name__ == "__main__":
    unittest.main()
