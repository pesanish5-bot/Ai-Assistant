"""Small "mm-hmm" sounds while the user talks for a long time.

Owner, 2026-12-09: when he talks for a long time Bakshi should, in between,
go "hmm", "okay, I'm listening", "continue" - like a real conversation.

How it works: the microphone capture calls ``Backchannel`` whenever the user
pauses briefly *inside* an utterance (a short gap, long before the end-of-turn
silence). After the user has talked for ``first_after`` seconds, and at most
once every ``min_gap`` seconds, it plays one short listening phrase and
returns how long it plays. The capture ignores the microphone for that long
(plus a short tail), so Bakshi's own "mm-hmm" never ends up in the user's
transcript and never ends the turn.
"""

from __future__ import annotations

import random
from typing import Callable

from .phrases import LISTENING_PHRASES, PhrasePicker

#: Pause inside speech that counts as a natural breath/thought gap (seconds).
PAUSE_SECONDS = 0.35
#: Extra microphone time ignored after the sound ends (room echo, speaker tail).
ECHO_TAIL_SECONDS = 0.25


class Backchannel:
    """Decides when to say "mm-hmm" and plays it through ``play``."""

    def __init__(
        self,
        play: Callable[[str], float],
        *,
        first_after: float = 6.0,
        min_gap: float = 7.0,
        chance: float = 0.75,
        rng: random.Random | None = None,
        phrases: PhrasePicker | None = None,
    ) -> None:
        self.play = play
        self.first_after = first_after
        self.min_gap = min_gap
        self.chance = chance
        self._rng = rng or random.Random()
        self.phrases = phrases or PhrasePicker(LISTENING_PHRASES, rng=self._rng)
        self._last_at: float | None = None
        #: Phrases played in the current utterance (for tests and the debug log).
        self.played: list[str] = []

    def reset(self) -> None:
        """A new utterance starts."""
        self._last_at = None
        self.played = []

    def __call__(self, spoken_seconds: float) -> float:
        """The user paused after ``spoken_seconds`` of this utterance. Returns seconds to ignore the mic."""
        if self.first_after <= 0 or spoken_seconds < self.first_after:
            return 0.0
        if self._last_at is not None and spoken_seconds - self._last_at < self.min_gap:
            return 0.0
        # Not at every chance, so it does not sound mechanical; a skipped pause
        # still counts, so the next one comes a little later.
        self._last_at = spoken_seconds
        if self._rng.random() > self.chance:
            return 0.0
        phrase = self.phrases.next()
        try:
            duration = float(self.play(phrase))
        except Exception:
            return 0.0  # a listening sound must never break the user's turn
        if duration <= 0:
            return 0.0
        self.played.append(phrase)
        return duration + ECHO_TAIL_SECONDS
