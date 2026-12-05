"""Kokoro's default CPU thread count (measured: 4 beats 8 on the owner's PC)."""

import unittest
from pathlib import Path
from unittest import mock

from voice import local_conversation_audio as audio
from voice import locked_auth_workflow


class DefaultTtsThreadsTests(unittest.TestCase):
    def threads_for(self, cores):
        with mock.patch.object(audio.os, "cpu_count", return_value=cores):
            return audio.default_tts_threads()

    def test_big_cpus_use_four_threads(self):
        self.assertEqual(self.threads_for(20), 4)  # i7-13650HX: 8 threads measured 0.7 s slower
        self.assertEqual(self.threads_for(32), 4)

    def test_small_cpus_use_half_their_cores_but_at_least_two(self):
        self.assertEqual(self.threads_for(6), 3)
        self.assertEqual(self.threads_for(4), 2)
        self.assertEqual(self.threads_for(2), 2)

    def test_unknown_core_count_falls_back_to_two(self):
        self.assertEqual(self.threads_for(None), 2)

    def test_locked_auth_speaker_uses_default_threads(self):
        with (
            mock.patch.multiple(
                locked_auth_workflow,
                EncryptedFileSpeakerProfileStore=mock.DEFAULT,
                ProtectedAttemptThrottler=mock.DEFAULT,
                ProtectedSecurityEventLog=mock.DEFAULT,
                SherpaOnnxSpeakerEmbeddingBackend=mock.DEFAULT,
            ),
            mock.patch.object(audio, "default_voice_model_root", return_value=Path("models")),
        ):
            for cores, expected_threads in [(20, 4), (6, 3)]:
                with (
                    self.subTest(cores=cores),
                    mock.patch.object(audio.os, "cpu_count", return_value=cores),
                ):
                    workflow = locked_auth_workflow.build_locked_authentication_workflow(
                        speaker_name="Test Speaker", stt=mock.Mock()
                    )
                    self.assertEqual(workflow.speaker.speaker.threads, expected_threads)


if __name__ == "__main__":
    unittest.main()
