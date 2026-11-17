"""Explicit, testable state machine for the voice pipeline.

The pipeline previously implied its state through a scattering of HUD events.
This module names the states, lists the transitions that are allowed, and
records every change with a reason, so "what was Ultron doing when it went
quiet?" has a direct answer in the log and in the status file.
"""

from __future__ import annotations

import json
import os
import threading
import time
from collections import deque
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import Callable, Mapping


class VoiceState(StrEnum):
    IDLE = "idle"
    LISTENING_FOR_WAKE_WORD = "listening_for_wake_word"
    LISTENING = "listening"
    PROCESSING = "processing"
    SPEAKING = "speaking"
    INTERRUPTED = "interrupted"
    ERROR = "error"


_S = VoiceState

#: Every transition the pipeline is allowed to make. Anything else is a bug
#: and is reported instead of silently accepted.
ALLOWED_TRANSITIONS: Mapping[VoiceState, frozenset[VoiceState]] = {
    _S.IDLE: frozenset({_S.LISTENING_FOR_WAKE_WORD, _S.LISTENING, _S.PROCESSING, _S.SPEAKING, _S.ERROR}),
    _S.LISTENING_FOR_WAKE_WORD: frozenset({_S.IDLE, _S.LISTENING, _S.PROCESSING, _S.SPEAKING, _S.ERROR}),
    _S.LISTENING: frozenset({_S.PROCESSING, _S.SPEAKING, _S.IDLE, _S.LISTENING_FOR_WAKE_WORD, _S.ERROR}),
    _S.PROCESSING: frozenset({_S.SPEAKING, _S.LISTENING, _S.INTERRUPTED, _S.IDLE, _S.LISTENING_FOR_WAKE_WORD, _S.ERROR}),
    _S.SPEAKING: frozenset({_S.LISTENING, _S.PROCESSING, _S.INTERRUPTED, _S.IDLE, _S.LISTENING_FOR_WAKE_WORD, _S.ERROR}),
    _S.INTERRUPTED: frozenset({_S.LISTENING, _S.IDLE, _S.LISTENING_FOR_WAKE_WORD, _S.ERROR}),
    _S.ERROR: frozenset({_S.IDLE, _S.LISTENING_FOR_WAKE_WORD, _S.LISTENING}),
}


@dataclass(frozen=True, slots=True)
class StateChange:
    previous: VoiceState
    current: VoiceState
    reason: str
    at: float
    #: False when the transition is not in ``ALLOWED_TRANSITIONS``.
    valid: bool


class InvalidVoiceTransition(RuntimeError):
    pass


class VoiceStateMachine:
    """Thread-safe holder of the current voice state."""

    def __init__(
        self,
        *,
        initial: VoiceState = VoiceState.IDLE,
        on_change: Callable[[StateChange], None] | None = None,
        strict: bool = False,
        clock: Callable[[], float] = time.time,
        history: int = 50,
    ) -> None:
        self._state = initial
        self._since = clock()
        self._on_change = on_change
        self._strict = strict
        self._clock = clock
        self._lock = threading.Lock()
        self._history: deque[StateChange] = deque(maxlen=history)
        self.invalid_transitions = 0

    @property
    def state(self) -> VoiceState:
        with self._lock:
            return self._state

    @property
    def since(self) -> float:
        with self._lock:
            return self._since

    def history(self) -> list[StateChange]:
        with self._lock:
            return list(self._history)

    def to(self, target: VoiceState, reason: str = "") -> StateChange | None:
        """Move to ``target``. Returns the change, or ``None`` when already there.

        In production an unexpected transition is recorded and still applied:
        refusing to leave a state would strand the assistant, which is worse
        than a logged anomaly. Tests run ``strict`` so such bugs fail loudly.
        """

        with self._lock:
            previous = self._state
            if previous is target:
                return None
            valid = target in ALLOWED_TRANSITIONS[previous]
            if not valid:
                self.invalid_transitions += 1
                if self._strict:
                    raise InvalidVoiceTransition(f"{previous.value} -> {target.value} ({reason})")
            change = StateChange(previous, target, reason[:80], self._clock(), valid)
            self._state = target
            self._since = change.at
            self._history.append(change)
        if self._on_change is not None:
            try:
                self._on_change(change)
            except Exception:
                pass  # Observers must never break the voice turn.
        return change


class VoiceStatusFile:
    """Mirror the current state to a small local JSON file for diagnostics.

    The file holds state names, timings, and configuration only. It never
    contains transcripts, replies, or audio.
    """

    def __init__(self, path: Path, *, static: Mapping[str, object] | None = None) -> None:
        self.path = path
        self._static = dict(static or {})
        self._extra: dict[str, object] = {}
        self._lock = threading.Lock()
        self._last: StateChange | None = None

    def update(self, **fields: object) -> None:
        """Merge diagnostic fields (for example the active STT device) and rewrite."""

        with self._lock:
            self._extra.update(fields)
        self._write()

    def on_change(self, change: StateChange) -> None:
        with self._lock:
            self._last = change
        self._write()

    def _write(self) -> None:
        with self._lock:
            last = self._last
            document = {
                "state": (last.current if last else VoiceState.IDLE).value,
                "previous": last.previous.value if last else None,
                "reason": last.reason if last else "",
                "since": round(last.at * 1000) if last else None,
                "updatedAt": round(time.time() * 1000),
                "pid": os.getpid(),
                **self._static,
                **self._extra,
            }
            temporary = self.path.with_suffix(self.path.suffix + f".{os.getpid()}.tmp")
            try:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                temporary.write_text(json.dumps(document, separators=(",", ":")), encoding="utf-8")
                temporary.replace(self.path)
            except OSError:
                pass  # Diagnostics are best-effort.
            finally:
                try:
                    temporary.unlink(missing_ok=True)
                except OSError:
                    pass
