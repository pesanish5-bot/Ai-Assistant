"""The voice host asks Windows not to slow it down (efficiency mode made speech break up)."""

from __future__ import annotations

import os
import unittest

from voice.run_background import keep_voice_responsive


class ResponsiveTests(unittest.TestCase):
    def test_windows_accepts_above_normal_priority_without_efficiency_mode(self) -> None:
        self.assertEqual(keep_voice_responsive(), os.name == "nt")


if __name__ == "__main__":
    unittest.main()
