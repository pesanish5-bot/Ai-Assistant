"""Recognise speech while the end-of-speech wait is still running.

The capture's second, faster VAD writes a snapshot of the utterance as soon as
~0.3 s of silence suggests the user has finished. ``EarlyTranscriber`` turns
the newest snapshot into text in the background, so by the time the normal
0.8 s wait confirms the end, the transcript is (nearly) ready. The capture
decides whether the snapshot covers the final utterance (``snapshot_covers``);
if the user kept talking, the final audio is transcribed as before.
"""

from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Callable

Span = tuple[int, int]


def snapshot_covers(snapshot: Span | None, final: Span, tolerance: int) -> bool:
    """True when the snapshot holds all the speech of the final utterance.

    Spans are ``(start, end)`` sample offsets from the start of the capture.
    """

    if snapshot is None:
        return False
    return snapshot[0] <= final[0] + tolerance and snapshot[1] >= final[1] - tolerance


class EarlyTranscriber:
    """One background worker that transcribes only the newest snapshot.

    A snapshot superseded before its turn is skipped (its result is ``None``),
    so pauses mid-sentence never queue stale work in front of the real one.
    """

    def __init__(self, transcribe: Callable[[Path], str]) -> None:
        self._transcribe = transcribe
        self._condition = threading.Condition()
        self._pending: Path | None = None
        self._results: dict[Path, str | None] = {}
        self._worker: threading.Thread | None = None
        self._current: Path | None = None
        #: Snapshots offered since the last reset (0: the user never paused).
        self.submitted = 0

    def reset(self) -> None:
        """Forget earlier utterances (called before every capture)."""

        with self._condition:
            self._pending = None
            self._results.clear()
            self.submitted = 0

    def submit(self, path: Path) -> None:
        with self._condition:
            self.submitted += 1
            if self._pending is not None:
                self._results[self._pending] = None  # superseded, never started
            self._pending = path
            if self._worker is None or not self._worker.is_alive():
                self._worker = threading.Thread(target=self._run, name="BakshiEarlyStt", daemon=True)
                self._worker.start()
            self._condition.notify_all()

    def result_for(self, path: Path | None, *, timeout: float) -> str | None:
        """The transcript of exactly ``path``; ``None`` if unknown, skipped, failed or late."""

        if path is None:
            return None
        deadline = time.monotonic() + timeout
        with self._condition:
            while path not in self._results:
                if self._pending != path and not self._running(path):
                    return None
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return None
                self._condition.wait(remaining)
            return self._results[path]

    def done(self, path: Path) -> bool:
        """True once ``path`` has a result, or will never get one (unknown or skipped)."""

        with self._condition:
            return path in self._results or (self._pending != path and not self._running(path))

    def _running(self, path: Path) -> bool:
        return self._current == path

    def _run(self) -> None:
        while True:
            with self._condition:
                while self._pending is None:
                    if not self._condition.wait(30.0) and self._pending is None:
                        self._worker = None
                        return
                path, self._pending = self._pending, None
                self._current = path
            try:
                text = self._transcribe(path)
                result = text.strip() if isinstance(text, str) else None
            except Exception:
                result = None  # The caller transcribes the final audio and reports errors.
            with self._condition:
                self._current = None
                self._results[path] = result
                self._condition.notify_all()
