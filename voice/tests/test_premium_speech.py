import io
import json
import struct
import tempfile
import time
import unittest
from types import SimpleNamespace
from pathlib import Path

import urllib.error

from voice.premium_speech import (
    SAMPLE_RATE, PremiumHearing, PremiumSpeechEngine, _why, set_premium_fallback_reporter,
)
from voice.state import VoiceStatusFile


def no_resample(_np, data, _source, _target):
    return data


class FakeLocal:
    sample_rate = SAMPLE_RATE

    def __init__(self):
        self.spoken = []

    def generate(self, text, generation, callback=None):
        self.spoken.append(text)
        samples = [0.25, 0.25]
        if callback:
            callback(samples, 1.0)
        return SimpleNamespace(samples=samples)


class Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def refusal(status, message):
    body = io.BytesIO(json.dumps({"error": message}).encode())
    return urllib.error.HTTPError("http://localhost", status, "Refused", {}, body)


class PremiumSpeechTest(unittest.TestCase):
    def test_streams_paid_pcm_and_sends_the_chosen_voice(self):
        sent = {}

        def opener(request, timeout):
            sent.update(json.loads(request.data))
            return Response(struct.pack("<4h", 0, 16384, -16384, 32767))

        local = FakeLocal()
        heard = []
        engine = PremiumSpeechEngine("grok-eve", (local, None), no_resample, endpoint="http://localhost:3000/api/voice/speak", opener=opener)
        audio = engine.generate("Hello there.", None, lambda samples, _p: heard.append(list(samples)) or 1)
        self.assertEqual(sent, {"text": "Hello there.", "voice": "grok-eve"})
        self.assertEqual(len(audio.samples), 4)
        self.assertAlmostEqual(float(audio.samples[1]), 0.5)
        self.assertEqual(local.spoken, [])
        self.assertTrue(heard)

    def test_refused_paid_voice_speaks_locally(self):
        def opener(request, timeout):
            raise OSError("403 switched off")

        local = FakeLocal()
        engine = PremiumSpeechEngine("fish", (local, None), no_resample, endpoint="http://localhost:3000/api/voice/speak", opener=opener)
        audio = engine.generate("Still talking.", None, lambda samples, _p: 1)
        self.assertEqual(local.spoken, ["Still talking."])
        self.assertEqual(len(audio.samples), 2)

    def test_empty_paid_audio_falls_back_too(self):
        local = FakeLocal()
        engine = PremiumSpeechEngine("fish", (local, None), no_resample, endpoint="http://localhost:3000/api/voice/speak", opener=lambda r, timeout: Response(b""))
        engine.generate("Hi.", None)
        self.assertEqual(local.spoken, ["Hi."])

    def test_cancel_stops_reading(self):
        engine = PremiumSpeechEngine("grok-ara", (FakeLocal(), None), no_resample, endpoint="http://localhost:3000/api/voice/speak",
                                     opener=lambda r, timeout: Response(b"\x00\x10" * 10_000))
        calls = []
        engine.generate("Long.", None, lambda samples, _p: (calls.append(1), 0)[1])
        self.assertEqual(len(calls), 1)


class PremiumFallbackStatusTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "voice-status.json"
        writer = VoiceStatusFile(self.path)
        set_premium_fallback_reporter(lambda fallback: writer.update(premiumFallback=fallback))
        self.addCleanup(set_premium_fallback_reporter, None)
        self.local = FakeLocal()

    def engine(self, opener):
        return PremiumSpeechEngine("fish", (self.local, None), no_resample,
                                   endpoint="http://localhost/api/voice/speak", opener=opener)

    def fallback(self):
        return json.loads(self.path.read_text(encoding="utf-8"))["premiumFallback"]

    def test_refusal_records_status_and_next_paid_sentence_clears_it(self):
        def refused(_request, timeout):
            raise refusal(502, "Fish refused the voice request (403).")

        before = round(time.time() * 1000)
        self.engine(refused).generate("Local.", None)
        fallback = self.fallback()
        self.assertEqual(fallback["voice"], "fish")
        self.assertEqual(fallback["reason"], "502 Fish refused the voice request (403).")
        self.assertEqual(fallback["kind"], "speak")
        self.assertLessEqual(before, fallback["at"])
        self.assertLessEqual(fallback["at"], round(time.time() * 1000))
        self.assertEqual(self.local.spoken, ["Local."])

        # A new engine is selected for each sentence; an interrupted one does not clear the notice.
        self.engine(lambda r, timeout: Response(b"\x00\x10")).generate("Cancelled.", None, lambda *_: 0)
        self.assertEqual(self.fallback(), fallback)
        self.engine(lambda r, timeout: Response(b"\x00\x10")).generate("Paid.", None)
        self.assertIsNone(self.fallback())
        self.assertEqual(self.local.spoken, ["Local."])

    def test_empty_audio_and_failed_first_read_record_the_fallback(self):
        self.engine(lambda r, timeout: Response(b"")).generate("Empty.", None)
        self.assertEqual(self.fallback()["reason"], "No paid audio received.")

        class FailedStream(Response):
            def read(self, _size):
                raise TimeoutError("private detail")

        self.engine(lambda r, timeout: FailedStream()).generate("Slow.", None)
        self.assertEqual(self.fallback()["reason"], "TimeoutError")
        self.assertEqual(self.local.spoken, ["Empty.", "Slow."])

    def test_refusal_never_writes_arbitrary_error_text(self):
        fake_key = "sk-test-" + "x" * 40
        for status, message, expected in (
            (502, "Fish refused the voice request (403). " + fake_key, "502"),
            (502, fake_key * 8, "502"),
            (403, "Premium voice is switched off.", "403 Premium voice is switched off."),
            (429, "Today's paid voice minutes are used up.", "429 Today's paid voice minutes are used up."),
        ):
            with self.subTest(status=status, expected=expected):
                def refused(_request, timeout):
                    raise refusal(status, message)

                self.engine(refused).generate("Local.", None)
                self.assertEqual(self.fallback()["reason"], expected)
                self.assertNotIn(fake_key, self.path.read_text(encoding="utf-8"))
                self.assertLessEqual(len(self.fallback()["reason"]), 160)

    def test_hearing_fallback_records_the_same_safe_status(self):
        wav = self.path.with_suffix(".wav")
        wav.write_bytes(b"RIFF....WAVE")

        def refused(_request, timeout):
            raise refusal(429, "Today's paid voice minutes are used up.")

        hearing = PremiumHearing(FakeRecogniser(), lambda: True, endpoint="http://localhost", opener=refused)
        self.assertEqual(hearing.transcribe(wav), "local text")
        self.assertEqual(self.fallback()["kind"], "hear")
        self.assertEqual(self.fallback()["voice"], "grok")
        self.assertEqual(self.fallback()["reason"], "429 Today's paid voice minutes are used up.")

    def test_diagnostic_failure_does_not_prevent_local_speech(self):
        def broken(_fallback):
            raise RuntimeError("status unavailable")

        set_premium_fallback_reporter(broken)
        self.engine(lambda r, timeout: Response(b"")).generate("Local.", None)
        self.assertEqual(self.local.spoken, ["Local."])


class FakeRecogniser:
    def __init__(self) -> None:
        self.calls: list[str] = []
        self.last_language, self.last_route, self.last_confidence = "en", "en_bn0.01_dfast", -0.2
        self.indic = SimpleNamespace(released=0)
        self.indic.release = lambda: setattr(self.indic, "released", self.indic.released + 1)
        self.primary = SimpleNamespace(prewarm=lambda: self.calls.append("small") or 11)

    def transcribe(self, _path: object) -> str:
        self.calls.append("local")
        return "local text"

    def prewarm(self) -> int:
        self.calls.append("all")
        return 33


class PremiumHearingTest(unittest.TestCase):
    def setUp(self) -> None:
        import tempfile
        from pathlib import Path

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.wav = Path(folder.name) / "q.wav"
        self.wav.write_bytes(b"RIFF....WAVE")

    def test_grok_hears_when_a_grok_voice_is_picked_and_big_models_are_released_once(self) -> None:
        local, sent = FakeRecogniser(), []

        def opener(request: object, timeout: float) -> Response:
            sent.append(request)
            return Response(json.dumps({"text": " play Arijit Singh ", "language": "en"}).encode())

        hearing = PremiumHearing(local, lambda: True, endpoint="http://local/api/voice/hear", opener=opener)
        self.assertEqual(hearing.transcribe(self.wav), "play Arijit Singh")
        self.assertEqual(hearing.transcribe(self.wav), "play Arijit Singh")
        self.assertEqual((hearing.last_language, hearing.last_route), ("en", "en_grok"))
        self.assertEqual(sent[0].data, b"RIFF....WAVE")
        self.assertEqual(local.calls, [])
        self.assertEqual(local.indic.released, 1)

    def test_refused_or_offline_grok_hears_locally(self) -> None:
        local = FakeRecogniser()

        def opener(_request: object, timeout: float) -> Response:
            raise OSError("403 switched off")

        hearing = PremiumHearing(local, lambda: True, endpoint="http://local", opener=opener)
        self.assertEqual(hearing.transcribe(self.wav), "local text")
        self.assertEqual(hearing.last_route, "en_bn0.01_dfast")
        self.assertEqual(local.indic.released, 0)

    def test_going_back_to_a_local_voice_reloads_the_big_models_once(self) -> None:
        import threading

        local, grok, loaded = FakeRecogniser(), [True], threading.Event()
        loads: list[str] = []
        local.indic.prewarm = lambda: (loads.append("indic"), loaded.set())
        hearing = PremiumHearing(local, lambda: grok[0], endpoint="http://local")
        hearing.prewarm()
        grok[0] = False
        hearing.transcribe(self.wav)
        self.assertTrue(loaded.wait(5))
        hearing.transcribe(self.wav)
        self.assertEqual(loads, ["indic"])

    def test_without_a_grok_voice_nothing_leaves_the_pc(self) -> None:
        local = FakeRecogniser()
        hearing = PremiumHearing(local, lambda: False, endpoint="http://local", opener=lambda *_a, **_k: self.fail("sent"))
        self.assertEqual(hearing.transcribe(self.wav), "local text")
        self.assertEqual(hearing.prewarm(), 33)

    def test_with_a_grok_voice_only_the_small_model_is_preloaded(self) -> None:
        local = FakeRecogniser()
        self.assertEqual(PremiumHearing(local, lambda: True).prewarm(), 11)
        self.assertEqual(local.calls, ["small"])


class WhyTest(unittest.TestCase):
    def test_reason_shows_status_and_server_message(self) -> None:
        body = io.BytesIO(json.dumps({"error": "Fish refused the voice request (402)."}).encode())
        error = urllib.error.HTTPError("http://x", 502, "Bad Gateway", {}, body)
        self.assertEqual(_why(error), "502 Fish refused the voice request (402).")
        self.assertEqual(_why(TimeoutError()), "TimeoutError")
        self.assertEqual(_why(urllib.error.URLError(TimeoutError())), "TimeoutError")
        self.assertEqual(_why(urllib.error.URLError("private connection detail")), "Voice server unavailable.")


if __name__ == "__main__":
    unittest.main()
