"""Keep listening while Bakshi thinks, so more words or "stop" are heard.

The microphone used to be closed from the end of the question until the answer
was playing: a pause for breath cut the user off, the rest of the sentence was
lost, and "stop" did nothing (owner, 2026-12-24). Nothing is dropped on a mere
sound: the answer is only given up once real words were recognised.
"""

from __future__ import annotations

import tempfile
import threading
from pathlib import Path
from typing import Callable


class ThinkingListener:
    """One background recording at a time, from the question until the first sound of the answer."""

    def __init__(
        self,
        capture: object,
        transcribe: Callable[[Path], str],
        on_words: Callable[[str], bool],
        *,
        allowed: Callable[[], bool] | None = None,
    ) -> None:
        self._capture = capture
        self._transcribe = transcribe
        #: Gets the recognised words; False when they were nothing to act on.
        self._on_words = on_words
        self._allowed = allowed
        self._stop = threading.Event()
        self._speaking = threading.Event()
        self._lock = threading.Lock()

    @property
    def speaking(self) -> bool:
        """The user is talking, or what they said is still being recognised."""
        return self._speaking.is_set()

    def start(self, delay_seconds: float = 0.0) -> None:
        # A new stop event per run: an old run that is still closing keeps its own.
        self._stop = threading.Event()
        self._speaking = threading.Event()
        threading.Thread(target=self._run, args=(self._stop, self._speaking, delay_seconds),
                         name="BakshiThinkingListener", daemon=True).start()

    def close(self) -> None:
        with self._lock:  # words are either delivered before this, or never
            self._stop.set()
        self._speaking.clear()

    def _run(self, stop: threading.Event, speaking: threading.Event, delay_seconds: float) -> None:
        if stop.wait(delay_seconds):
            return
        capture = self._capture
        try:
            with tempfile.TemporaryDirectory(prefix="bakshi-thinking-", ignore_cleanup_errors=True) as temporary:
                path = Path(temporary) / "more.wav"
                while not stop.is_set():
                    try:
                        capture.capture(  # type: ignore[attr-defined]
                            path, timeout_seconds=60.0, on_speech=speaking.set,
                            allowed=lambda: not stop.is_set() and (self._allowed is None or self._allowed()),
                        )
                        text = self._transcribe(path)
                    except Exception as error:
                        # Too short or unclear: a cough, a key. Anything else ends the listening only.
                        if type(error).__name__ != "UnclearSpeechError":
                            return
                        text = ""
                    with self._lock:
                        if stop.is_set():
                            return
                        if text.strip() and self._on_words(text.strip()):
                            stop.set()
                            return
                    speaking.clear()
        except Exception:
            return  # an extra ear; it must never fail the answer
        finally:
            speaking.clear()
