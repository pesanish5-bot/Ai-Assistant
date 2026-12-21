import io
import json
import struct
import unittest
from types import SimpleNamespace

from voice.premium_speech import SAMPLE_RATE, PremiumSpeechEngine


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


if __name__ == "__main__":
    unittest.main()
