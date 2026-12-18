"""V4: the fast model picks en/hi/bn; Hindi and Bengali go to the stronger GPU model."""

from __future__ import annotations

import unittest
from pathlib import Path

from voice.config import VoiceConfigError, VoiceSettings
from voice.local_conversation_audio import FasterWhisperSmallAdapter, LanguageRoutedStt, conversation_stt


class FakeWhisper:
    def __init__(self, name: str, *, language: str = "en", device: str | None = "cuda",
                 fail: bool = False, detect_fails: bool = False) -> None:
        self.name, self.language, self.active_device = name, language, device
        self.fail, self.detect_fails = fail, detect_fails
        self.model_size, self.calls = name, []

    def detect_language(self, _path: Path, allowed: tuple[str, ...]) -> str:
        if self.detect_fails:
            raise RuntimeError("no model")
        self.calls.append(("detect", allowed))
        return self.language

    def transcribe(self, _path: Path) -> str:
        self.calls.append(("auto",))
        return f"{self.name}:auto"

    def transcribe_as(self, _path: Path, language: str) -> str:
        if self.fail:
            raise RuntimeError("gpu gone")
        self.calls.append(("as", language))
        return f"{self.name}:{language}"

    def prewarm(self) -> int:
        if self.fail:
            raise RuntimeError("not on disk")
        return 300


PATH = Path("utterance.wav")


class LanguageRoutingTests(unittest.TestCase):
    def test_english_stays_on_the_fast_model_and_bengali_goes_to_the_strong_one(self) -> None:
        small, turbo = FakeWhisper("small", language="en"), FakeWhisper("turbo")
        router = LanguageRoutedStt(small, ("en", "hi", "bn"), turbo)
        self.assertEqual(router.transcribe(PATH), "small:en")
        self.assertEqual(small.calls[0], ("detect", ("en", "hi", "bn")))
        small.language = "bn"
        self.assertEqual(router.transcribe(PATH), "turbo:bn")
        small.language = "hi"
        self.assertEqual(router.transcribe(PATH), "turbo:hi")
        self.assertEqual(router.last_language, "hi")

    def test_without_a_gpu_or_strong_model_everything_stays_on_the_fast_model(self) -> None:
        cpu = FakeWhisper("small", language="bn", device="cpu")
        self.assertEqual(LanguageRoutedStt(cpu, ("en", "bn"), FakeWhisper("turbo")).transcribe(PATH), "small:bn")
        self.assertEqual(LanguageRoutedStt(FakeWhisper("small", language="bn"), ("en", "bn")).transcribe(PATH), "small:bn")

    def test_a_failing_strong_model_is_dropped_and_the_turn_still_heard(self) -> None:
        router = LanguageRoutedStt(FakeWhisper("small", language="bn"), ("en", "bn"), FakeWhisper("turbo", fail=True))
        self.assertEqual(router.transcribe(PATH), "small:bn")
        self.assertIsNone(router.indic)

    def test_a_failed_language_check_falls_back_to_the_normal_decode(self) -> None:
        router = LanguageRoutedStt(FakeWhisper("small", detect_fails=True), ("en", "bn"), FakeWhisper("turbo"))
        self.assertEqual(router.transcribe(PATH), "small:auto")

    def test_prewarm_loads_both_and_survives_a_missing_strong_model(self) -> None:
        self.assertEqual(LanguageRoutedStt(FakeWhisper("small"), ("en", "bn"), FakeWhisper("turbo")).prewarm(), 600)
        router = LanguageRoutedStt(FakeWhisper("small"), ("en", "bn"), FakeWhisper("turbo", fail=True))
        self.assertEqual(router.prewarm(), 300)
        self.assertIsNone(router.indic)


class ConversationSttTests(unittest.TestCase):
    def primary(self, device: str = "auto", model: str = "small") -> FasterWhisperSmallAdapter:
        return FasterWhisperSmallAdapter(model_root=Path("models"), model_size=model, device=device)

    def test_defaults_route_en_hi_bn_with_turbo_on_the_gpu(self) -> None:
        stt = conversation_stt(self.primary(), VoiceSettings.from_env({}), Path("models"))
        assert isinstance(stt, LanguageRoutedStt)
        self.assertEqual(stt.languages, ("en", "hi", "bn"))
        assert stt.indic is not None
        self.assertEqual((stt.indic.model_size, stt.indic.device), ("large-v3-turbo", "cuda"))

    def test_forced_language_auto_or_one_language_keeps_the_plain_model(self) -> None:
        for env in ({"BAKSHI_VOICE_STT_LANGUAGE": "bn"}, {"BAKSHI_VOICE_STT_LANGUAGES": "auto"},
                    {"BAKSHI_VOICE_STT_LANGUAGES": "en"}):
            with self.subTest(env=env):
                primary = self.primary()
                self.assertIs(conversation_stt(primary, VoiceSettings.from_env(env), Path("models")), primary)

    def test_no_strong_model_on_cpu_when_off_or_already_the_main_model(self) -> None:
        cases = [
            (self.primary(device="cpu"), {}),
            (self.primary(), {"BAKSHI_VOICE_STT_INDIC_MODEL": "off"}),
            (self.primary(model="large-v3-turbo"), {}),
        ]
        for primary, env in cases:
            with self.subTest(env=env, device=primary.device, model=primary.model_size):
                stt = conversation_stt(primary, VoiceSettings.from_env(env), Path("models"))
                assert isinstance(stt, LanguageRoutedStt)
                self.assertIsNone(stt.indic)

    def test_settings_are_checked(self) -> None:
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_STT_LANGUAGES": " EN, bn ,en"}).stt_languages, ("en", "bn"))
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_STT_INDIC_MODEL": "turbo"}).stt_indic_model, "large-v3-turbo")
        description = VoiceSettings.from_env({}).describe()
        self.assertEqual((description["sttLanguages"], description["sttIndicModel"]), ("en,hi,bn", "large-v3-turbo"))
        for name, value in (("BAKSHI_VOICE_STT_LANGUAGES", "english"), ("BAKSHI_VOICE_STT_INDIC_MODEL", "huge")):
            with self.subTest(name=name), self.assertRaises(VoiceConfigError):
                VoiceSettings.from_env({name: value})


if __name__ == "__main__":
    unittest.main()
