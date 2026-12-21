import io
import json
import struct
import unittest
from types import SimpleNamespace

import urllib.error

from voice.premium_speech import SAMPLE_RATE, PremiumHearing, PremiumSpeechEngine, _why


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


if __name__ == "__main__":
    unittest.main()
