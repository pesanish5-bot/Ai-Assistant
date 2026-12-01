"""Kokoro's default CPU thread count (measured: 4 beats 8 on the owner's PC)."""

import unittest
from unittest import mock

from voice import local_conversation_audio as audio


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


if __name__ == "__main__":
    unittest.main()
