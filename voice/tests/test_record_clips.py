from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from voice.record_clips import LINES, REPO, check_destination, read_lines, write_manifest
from voice.replay import KINDS, load_manifest


class RecordClipsTests(unittest.TestCase):
    def test_recordings_can_never_go_into_the_repository(self) -> None:
        with self.assertRaises(ValueError):
            check_destination(REPO / "data" / "voice-tests")
        with self.assertRaises(ValueError):
            check_destination(REPO)
        with tempfile.TemporaryDirectory() as temporary:
            self.assertEqual(check_destination(Path(temporary)), Path(temporary).resolve())

    def test_the_line_list_is_valid_and_balanced(self) -> None:
        rows = read_lines(LINES)
        self.assertEqual(len(rows), 70)
        self.assertEqual(len({row["file"] for row in rows}), 70)
        self.assertTrue(all(row["kind"] in KINDS and row["text"] for row in rows))
        for prefix, count in {"en-": 20, "bn-": 20, "mx-": 20, "hi-": 10}.items():
            self.assertEqual(sum(row["file"].startswith(prefix) for row in rows), count, prefix)
        # Every unfinished line marks where to pause.
        self.assertTrue(all("…" in row["text"] for row in rows if row["kind"] == "unfinished"))

    def test_manifest_lists_only_recorded_lines_and_replay_can_read_it(self) -> None:
        rows = read_lines(LINES, only="bn-")
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            (folder / rows[2]["file"]).write_bytes(b"RIFF")
            write_manifest(folder, rows)
            clips = load_manifest(folder)
            self.assertEqual([clip.file for clip in clips], [rows[2]["file"]])
            self.assertEqual(clips[0].lang, "bn")


if __name__ == "__main__":
    unittest.main()
