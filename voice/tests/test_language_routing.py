"""V4: the fast model picks en/hi/bn; Hindi and Bengali go to the stronger GPU model."""

from __future__ import annotations

import unittest
from pathlib import Path

from voice.config import VoiceConfigError, VoiceSettings
from voice.local_conversation_audio import FasterWhisperSmallAdapter, LanguageRoutedStt, conversation_stt


class FakeWhisper:
    def __init__(self, name: str, *, language: str = "en", device: str | None = "cuda",
                 fail: bool = False, detect_fails: bool = False, scores: dict[str, float] | None = None,
                 confidence: float | None = None) -> None:
        self.name, self.language, self.active_device = name, language, device
        self.confidence, self.last_confidence = confidence, None
        self.fail, self.detect_fails, self.scores = fail, detect_fails, scores
        self.model_size, self.calls = name, []

    def language_scores(self, _path: Path, allowed: tuple[str, ...]) -> dict[str, float]:
        if self.detect_fails:
            raise RuntimeError("no model")
        self.calls.append(("detect", allowed))
        if self.scores is not None:
            return {code: self.scores.get(code, 0.0) for code in allowed}
        return {code: 0.9 if code == self.language else 0.0 for code in allowed}

    def transcribe(self, _path: Path) -> str:
        self.calls.append(("auto",))
        return f"{self.name}:auto"

    def transcribe_as(self, _path: Path, language: str) -> str:
        if self.fail:
            raise RuntimeError("gpu gone")
        self.calls.append(("as", language))
        self.last_confidence = self.confidence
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

    def test_after_hindi_an_unsure_turn_stays_hindi_but_clear_english_and_bengali_switch(self) -> None:
        def router(scores: dict[str, float]) -> LanguageRoutedStt:
            return LanguageRoutedStt(FakeWhisper("small", scores=scores, confidence=-0.3), ("en", "hi", "bn"),
                                     FakeWhisper("turbo", confidence=-0.8), FakeWhisper("bangla"))  # type: ignore[arg-type]
        unsure = {"hi": 0.5, "bn": 0.25}
        cold = router(unsure)
        cold.transcribe(PATH)
        self.assertEqual(cold.last_language, "bn", "without earlier Hindi the measured rule stays")
        stt = router({"hi": 0.9})
        stt.indic.confidence = -0.3  # type: ignore[union-attr]
        for scores, heard in ((None, "hi"), (unsure, "hi"), ({"en": 0.5, "hi": 0.2}, "hi"), ({"en": 0.9, "hi": 0.1}, "en"),
                              ({"bn": 0.8, "hi": 0.1}, "bn"), (unsure, "bn")):
            stt.primary.scores = scores or stt.primary.scores  # type: ignore[attr-defined]
            stt.transcribe(PATH)
            self.assertEqual(stt.last_language, heard, scores)

    def test_a_fixed_language_is_never_guessed_except_clear_english(self) -> None:
        choice = ["hi"]
        small = FakeWhisper("small", scores={"bn": 0.9, "hi": 0.1})
        stt = LanguageRoutedStt(small, ("en", "hi", "bn"), FakeWhisper("turbo"), FakeWhisper("bangla"), lambda: choice[0])  # type: ignore[arg-type]
        self.assertEqual(stt.transcribe(PATH), "turbo:hi")
        small.scores = {"en": 0.6, "hi": 0.25}
        self.assertEqual(stt.transcribe(PATH), "turbo:hi")
        small.scores = {"en": 0.9, "hi": 0.02}
        self.assertEqual(stt.transcribe(PATH), "small:en")
        choice[0], small.scores = "bn", {"hi": 0.9}
        self.assertEqual(stt.transcribe(PATH), "bangla:auto")
        choice[0] = "en"
        self.assertEqual(stt.transcribe(PATH), "small:en")
        choice[0] = "auto"
        self.assertEqual(stt.transcribe(PATH), "turbo:hi")

    def test_video_boilerplate_never_replaces_unclear_hindi(self) -> None:
        small = FakeWhisper("small", scores={"hi": 0.9}, confidence=-0.1)
        small.transcribe_as = lambda _path, _language: "Thanks for watching, please subscribe!"  # type: ignore[method-assign]
        small.last_confidence = -0.1
        stt = LanguageRoutedStt(small, ("en", "hi", "bn"), FakeWhisper("turbo", confidence=-0.9))
        self.assertEqual(stt.transcribe(PATH), "turbo:hi")
        self.assertEqual(stt.last_language, "hi")

    def test_a_failed_language_check_falls_back_to_the_normal_decode(self) -> None:
        router = LanguageRoutedStt(FakeWhisper("small", detect_fails=True), ("en", "bn"), FakeWhisper("turbo"))
        self.assertEqual(router.transcribe(PATH), "small:auto")

    def test_prewarm_loads_both_and_survives_a_missing_strong_model(self) -> None:
        self.assertEqual(LanguageRoutedStt(FakeWhisper("small"), ("en", "bn"), FakeWhisper("turbo")).prewarm(), 600)
        router = LanguageRoutedStt(FakeWhisper("small"), ("en", "bn"), FakeWhisper("turbo", fail=True))
        self.assertEqual(router.prewarm(), 300)
        self.assertIsNone(router.indic)


class BengaliModelTests(unittest.TestCase):
    def router(self, scores: dict[str, float], confidence: float | None = None, **bengali: object) -> LanguageRoutedStt:
        return LanguageRoutedStt(FakeWhisper("small", scores=scores, confidence=confidence), ("en", "hi", "bn"),
                                 FakeWhisper("turbo"), FakeWhisper("bengali", **bengali))  # type: ignore[arg-type]

    def test_bengali_even_when_taken_for_english_or_hindi_goes_to_the_bengali_model(self) -> None:
        # Taken for English: only with a big Bengali share and a weak English decode.
        for scores, confidence in (({"bn": 0.9}, None), ({"en": 0.5, "bn": 0.3}, -1.0), ({"hi": 0.6, "bn": 0.15}, -1.0)):
            with self.subTest(scores=scores):
                router = self.router(scores, confidence)
                router.indic.confidence = confidence  # type: ignore[union-attr]
                self.assertEqual(router.transcribe(PATH), "bengali:auto")
                self.assertEqual(router.last_language, "bn")

    def test_english_is_kept_when_the_english_decode_is_confident_or_bengali_only_a_little_likely(self) -> None:
        # Live, "How are you?" was sent to the Bengali model and came back in Bengali (2026-12-19).
        for scores, confidence in (({"en": 0.6, "bn": 0.4}, -0.3), ({"en": 0.6, "bn": 0.2}, -1.2),
                                   ({"en": 0.5, "bn": 0.45}, -0.7), ({"en": 0.5, "bn": 0.45}, None)):
            with self.subTest(scores=scores, confidence=confidence):
                router = self.router(scores, confidence)
                self.assertEqual(router.transcribe(PATH), "small:en")
                self.assertEqual(router.last_language, "en")
                self.assertTrue(router.last_route.startswith("en_bn"))

    def test_confident_hindi_is_kept_even_with_some_bengali_score(self) -> None:
        # Reliability sprint P1-7: hi 0.80 / bn 0.17 went to the Bengali-only model.
        router = self.router({"hi": 0.8, "bn": 0.17})
        router.indic.confidence = -0.3  # type: ignore[union-attr]
        self.assertEqual(router.transcribe(PATH), "turbo:hi")
        self.assertEqual(router.last_language, "hi")
        self.assertEqual(router.last_route, "hi_bn0.21_lp-0.30_dindic", "the route names the decoder used")
        router = self.router({"hi": 0.4, "bn": 0.3})
        router.indic.confidence = -1.0  # type: ignore[union-attr]
        self.assertEqual(router.transcribe(PATH), "bengali:auto", "a big Bengali share and a weak Hindi decode")
        self.assertTrue(router.last_route.endswith("_dbengali"))

    def test_english_and_hindi_with_a_little_bengali_score_stay_where_they_were(self) -> None:
        self.assertEqual(self.router({"en": 0.9, "bn": 0.04}).transcribe(PATH), "small:en")
        self.assertEqual(self.router({"hi": 0.9, "bn": 0.02}).transcribe(PATH), "turbo:hi")

    def test_a_failing_or_missing_bengali_model_falls_back_and_cpu_never_uses_it(self) -> None:
        router = self.router({"bn": 0.9}, fail=True)
        self.assertEqual(router.prewarm(), 600)
        self.assertIsNone(router.bengali)
        self.assertEqual(router.transcribe(PATH), "turbo:bn")
        cpu = LanguageRoutedStt(FakeWhisper("small", device="cpu", scores={"bn": 0.9}), ("en", "bn"),
                                bengali=FakeWhisper("bengali"))  # type: ignore[arg-type]
        self.assertEqual(cpu.transcribe(PATH), "small:bn")

    def test_no_bengali_model_when_bengali_is_not_one_of_the_languages(self) -> None:
        self.assertIsNone(LanguageRoutedStt(FakeWhisper("small"), ("en", "hi"), bengali=FakeWhisper("b")).bengali)  # type: ignore[arg-type]


class ConversationSttTests(unittest.TestCase):
    def primary(self, device: str = "auto", model: str = "small") -> FasterWhisperSmallAdapter:
        return FasterWhisperSmallAdapter(model_root=Path("models"), model_size=model, device=device)

    def test_defaults_route_en_hi_bn_with_turbo_on_the_gpu(self) -> None:
        stt = conversation_stt(self.primary(), VoiceSettings.from_env({}), Path("models"))
        assert isinstance(stt, LanguageRoutedStt)
        self.assertEqual(stt.languages, ("en", "hi", "bn"))
        assert stt.indic is not None
        self.assertEqual((stt.indic.model_size, stt.indic.device), ("large-v3-turbo", "cuda"))
        assert stt.bengali is not None
        self.assertEqual((stt.bengali.model_size, stt.bengali.device, stt.bengali.language),
                         ("OmiKhan/bangla-asr-whisper-medium-ct2", "cuda", "bn"))
        # The two big models are 8-bit on the GPU so all three fit a 6 GB card.
        self.assertEqual((stt.primary.cuda_compute_type, stt.indic.cuda_compute_type, stt.bengali.cuda_compute_type),
                         ("float16", "int8_float16", "int8_float16"))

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
        self.assertIsNone(conversation_stt(self.primary(device="cpu"), VoiceSettings.from_env({}), Path("models")).bengali)  # type: ignore[union-attr]
        off = conversation_stt(self.primary(), VoiceSettings.from_env({"BAKSHI_VOICE_STT_BENGALI_MODEL": "off"}), Path("models"))
        self.assertIsNone(off.bengali)  # type: ignore[union-attr]

    def test_settings_are_checked(self) -> None:
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_STT_LANGUAGES": " EN, bn ,en"}).stt_languages, ("en", "bn"))
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_STT_INDIC_MODEL": "turbo"}).stt_indic_model, "large-v3-turbo")
        description = VoiceSettings.from_env({}).describe()
        self.assertEqual((description["sttLanguages"], description["sttIndicModel"]), ("en,hi,bn", "large-v3-turbo"))
        self.assertEqual(description["sttBengaliModel"], "OmiKhan/bangla-asr-whisper-medium-ct2")
        self.assertEqual(description["ttsBengaliPack"], "auto")
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_BENGALI_VOICE_PACK": "Mimic3"}).tts_bengali_pack, "mimic3")
        for name, value in (("BAKSHI_VOICE_STT_LANGUAGES", "english"), ("BAKSHI_VOICE_STT_INDIC_MODEL", "huge"),
                            ("BAKSHI_VOICE_STT_BENGALI_MODEL", "../models"), ("BAKSHI_VOICE_STT_BENGALI_MODEL", "a/b/c"),
                            ("BAKSHI_VOICE_BENGALI_VOICE_PACK", "best")):
            with self.subTest(name=name), self.assertRaises(VoiceConfigError):
                VoiceSettings.from_env({name: value})


class ByLanguageWhisper(FakeWhisper):
    """Confidence depends on the language it is told to decode in."""

    def __init__(self, name: str, confidences: dict[str, float], **kwargs: object) -> None:
        super().__init__(name, **kwargs)  # type: ignore[arg-type]
        self.confidences = confidences

    def transcribe_as(self, path: Path, language: str) -> str:
        text = super().transcribe_as(path, language)
        self.last_confidence = self.confidences[language]
        return text


class EnglishTakenForHindiTests(unittest.TestCase):
    def test_a_weak_hindi_decode_is_rechecked_as_english(self) -> None:
        small = ByLanguageWhisper("small", {"hi": -1.0, "en": -0.3}, language="hi", device="cpu")
        router = LanguageRoutedStt(small, ("en", "hi", "bn"))
        self.assertEqual(router.transcribe(PATH), "small:en")
        self.assertEqual(router.last_language, "en")
        self.assertTrue(router.last_route.endswith("_en"))

    def test_clear_hindi_stays_hindi(self) -> None:
        small = ByLanguageWhisper("small", {"hi": -0.4, "en": -0.2}, language="hi")
        turbo = ByLanguageWhisper("turbo", {"hi": -0.3, "en": -0.1})
        router = LanguageRoutedStt(small, ("en", "hi", "bn"), turbo)
        self.assertEqual(router.transcribe(PATH), "turbo:hi")
        self.assertNotIn(("as", "en"), small.calls)

    def test_weak_hindi_kept_when_english_is_no_better(self) -> None:
        small = ByLanguageWhisper("small", {"hi": -0.9, "en": -1.1}, language="hi")
        turbo = ByLanguageWhisper("turbo", {"hi": -0.9, "en": -1.1})
        router = LanguageRoutedStt(small, ("en", "hi", "bn"), turbo)
        self.assertEqual(router.transcribe(PATH), "turbo:hi")
        self.assertEqual(router.last_language, "hi")


class GpuLostTests(unittest.TestCase):
    def test_big_models_are_released_once_hearing_falls_back_to_the_cpu(self) -> None:
        small = FakeWhisper("small", language="en")
        router = LanguageRoutedStt(small, ("en", "hi", "bn"), FakeWhisper("turbo"), FakeWhisper("bangla"))
        router.transcribe(PATH)
        self.assertIsNotNone(router.indic)
        small.active_device = "cpu"
        self.assertEqual(router.transcribe(PATH), "small:en")
        self.assertIsNone(router.indic)
        self.assertIsNone(router.bengali)


if __name__ == "__main__":
    unittest.main()
