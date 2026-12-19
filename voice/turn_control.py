"""Coordinated cancel + privacy-safe turn latency marks for one voice reply."""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from .paths import bakshi_runtime_dir


def language_label(text: str) -> str:
    """en / hi / bn, or mixed-hi / mixed-bn when two or more Latin words join them."""

    bengali = len(re.findall(r"[ঀ-৿]", text))
    hindi = len(re.findall(r"[ऀ-ॿ]", text))
    latin_words = len(re.findall(r"[A-Za-z]{2,}", text))
    if not bengali and not hindi:
        return "en" if latin_words else "none"
    base = "bn" if bengali >= hindi else "hi"
    return f"mixed-{base}" if latin_words >= 2 else base


def voice_interrupt_path() -> Path:
    return bakshi_runtime_dir() / "voice-interrupt.json"


def clear_voice_interrupt(path: Path | None = None) -> None:
    target = path or voice_interrupt_path()
    try:
        target.unlink(missing_ok=True)
    except OSError:
        pass


def request_voice_interrupt(path: Path | None = None) -> int:
    target = path or voice_interrupt_path()
    requested_at = int(time.time() * 1000)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(target.suffix + f".{requested_at}.tmp")
    try:
        temporary.write_text(json.dumps({"requestedAt": requested_at}), encoding="utf-8")
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
    return requested_at


def voice_interrupt_requested(since_ms: float, path: Path | None = None) -> bool:
    target = path or voice_interrupt_path()
    try:
        value = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if type(value) is not dict:
        return False
    requested_at = value.get("requestedAt")
    return isinstance(requested_at, (int, float)) and float(requested_at) > since_ms


@dataclass(slots=True)
class TurnControl:
    """In-memory cancel for the active turn, optionally mirrored by a runtime stamp file."""

    interrupt_path: Path | None = None
    clock_ms: Callable[[], float] = lambda: time.time() * 1000
    _turn_started_ms: float = field(default=0.0, init=False)
    _cancelled: bool = field(default=False, init=False)

    def begin_turn(self) -> None:
        self._cancelled = False
        self._turn_started_ms = self.clock_ms()
        clear_voice_interrupt(self.interrupt_path)

    def request_cancel(self) -> None:
        self._cancelled = True
        if self.interrupt_path is not None:
            request_voice_interrupt(self.interrupt_path)

    def is_cancelled(self) -> bool:
        if self._cancelled:
            return True
        if self.interrupt_path is None:
            return False
        if voice_interrupt_requested(self._turn_started_ms, self.interrupt_path):
            self._cancelled = True
            return True
        return False


class TurnLatencySession:
    """Report stage durations and absolute marks without transcripts or audio."""

    def __init__(
        self,
        reporter: Callable[[str, int], None] | None = None,
        *,
        clock: Callable[[], float] = time.perf_counter,
    ) -> None:
        self.reporter = reporter
        self.clock = clock
        self.started = clock()
        self.marks: dict[str, int] = {}
        self.notes: dict[str, str] = {}

    def note(self, key: str, value: object) -> None:
        """A short label for the turn summary (language, barge-in …). Never text or audio."""
        self.notes[key] = re.sub(r"[^A-Za-z0-9_.-]", "_", str(value))[:24]

    def mark(self, name: str) -> int:
        elapsed = round((self.clock() - self.started) * 1000)
        self.marks[name] = elapsed
        self._emit(f"mark_{name}", elapsed)
        if name in {"completion", "cancellation"} and "summarised" not in self.notes:
            self._emit_summary(name)
        if name == "completion":
            for metric, start, end in (
                ("speech_end_to_stt", "last_user_speech", "final_transcript"),
                ("stt_to_first_delta", "final_transcript", "first_text_delta"),
                ("first_delta_to_audio_write", "first_text_delta", "first_audio_write"),
                ("speech_end_to_audio_write", "last_user_speech", "first_audio_write"),
                # A spoken "One moment." while the answer is slow; never counted as the answer.
                ("speech_end_to_filler", "last_user_speech", "filler_audio_write"),
            ):
                if start in self.marks and end in self.marks and self.marks[end] >= self.marks[start]:
                    self._emit(metric, self.marks[end] - self.marks[start])
        return elapsed

    def _emit_summary(self, outcome: str) -> None:
        """One line per turn for docs/VOICE-CONVERSATION-PLAN.md (V0): the numbers the
        acceptance tests need, readable without joining many log lines."""

        fields = {"outcome": "answered" if outcome == "completion" else "cancelled"}
        for key, start, end in (
            ("answer_ms", "last_user_speech", "first_audio_write"),
            ("filler_ms", "last_user_speech", "filler_audio_write"),
            ("stt_ms", "last_user_speech", "final_transcript"),
            ("model_ms", "final_transcript", "first_text_delta"),
            ("tts_ms", "first_text_delta", "first_audio_write"),
        ):
            if start in self.marks and end in self.marks and self.marks[end] >= self.marks[start]:
                fields[key] = str(self.marks[end] - self.marks[start])
        if "last_user_speech" not in self.marks:
            fields["speech_end"] = "missing"  # never a made-up number (reliability sprint P2-15)
        fields.update(self.notes)
        self.notes["summarised"] = "1"
        # Commas, never spaces: a stage name stays one token, like every other timing line.
        self._emit("turn_summary," + ",".join(f"{key}={value}" for key, value in fields.items()), self.marks.get(outcome, 0))

    def mark_ago(self, name: str, milliseconds_ago: float) -> int:
        """A mark for something that happened before this turn began (the wake clip's
        end, for "Bakshi, <question>" in one breath); may be negative."""
        elapsed = round((self.clock() - self.started) * 1000 - max(0.0, milliseconds_ago))
        self.marks[name] = elapsed
        self._emit(f"mark_{name}", elapsed)
        return elapsed

    def stage(self, name: str, started: float) -> int:
        duration = round((self.clock() - started) * 1000)
        self._emit(name, duration)
        return duration

    def _emit(self, stage: str, duration_ms: int) -> None:
        if self.reporter is None:
            return
        try:
            self.reporter(stage, duration_ms)
        except Exception:
            pass
