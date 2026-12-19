"""Small "mm-hmm" sounds while the user is mid-thought.

Owner, 2026-12-09: when he talks for a long time Bakshi should, in between,
go "hmm", "okay, I'm listening", "continue" - like a real conversation.

V6 (2026-12-19, plan 7.2): only while the capture waits out a sentence that
sounds unfinished (the V2 hold), never at an ordinary breath and never when
the turn is finished; in the language of the last words heard (হুম, हाँ,
Mm-hmm); at most one per ``min_gap`` seconds and ``max_per_turn`` per turn.
The capture ignores the microphone while it plays (plus a short tail), so
Bakshi's own sound never ends up in the user's transcript. Phrases are kept
short (under a second), which is how it stays out of the user's way: it is
not stopped mid-sound when the user speaks again (that needs echo
cancellation, see V8).
"""

from __future__ import annotations

import random
import re
from typing import Callable

from .phrases import BENGALI_LISTENING_PHRASES, HINDI_LISTENING_PHRASES, LISTENING_PHRASES, PhrasePicker

#: How long into an unfinished-sentence hold before "mm-hmm" (seconds; the user
#: has then been quiet for about the end-of-turn wait plus this). 0.3 s caught users
#: who were only drawing breath, and the sound's mic mute swallowed their next words
#: (reliability sprint P1-13).
HOLD_ACK_SECONDS = 0.7
#: Extra microphone time ignored after the sound ends (room echo, speaker tail).
ECHO_TAIL_SECONDS = 0.25

_BENGALI = re.compile(r"[\u0985-\u09B9\u09CE\u09DC-\u09DF\u09F0\u09F1]")  # Bengali letters
_DEVANAGARI = re.compile(r"[\u0900-\u097F]")


def language_of(text: str) -> str:
    """"bn", "hi" or "en" from the script of the user's last words."""
    if _BENGALI.search(text or ""):
        return "bn"
    return "hi" if _DEVANAGARI.search(text or "") else "en"


class Backchannel:
    """Decides when to say "mm-hmm" and plays it through ``play``."""

    def __init__(
        self,
        play: Callable[[str], float],
        *,
        first_after: float = 6.0,
        min_gap: float = 8.0,
        max_per_turn: int = 2,
        chance: float = 0.5,
        rng: random.Random | None = None,
        phrases: PhrasePicker | None = None,
        language: Callable[[], str] | None = None,
    ) -> None:
        self.play = play
        self.first_after = first_after
        self.min_gap = min_gap
        self.max_per_turn = max_per_turn
        self.chance = chance
        self.language = language
        self._rng = rng or random.Random()
        self.phrases = phrases or PhrasePicker(LISTENING_PHRASES, rng=self._rng)
        self._by_language = {
            "en": self.phrases,
            "bn": PhrasePicker(BENGALI_LISTENING_PHRASES, rng=self._rng),
            "hi": PhrasePicker(HINDI_LISTENING_PHRASES, rng=self._rng),
        }
        self._last_at: float | None = None
        #: Phrases played in the current utterance (for tests and the debug log).
        self.played: list[str] = []

    def reset(self) -> None:
        """A new utterance starts."""
        self._last_at = None
        self.played = []

    def __call__(self, spoken_seconds: float) -> float:
        """The user paused mid-thought after ``spoken_seconds`` of this turn. Returns seconds to ignore the mic."""
        if self.first_after <= 0 or spoken_seconds < self.first_after or len(self.played) >= self.max_per_turn:
            return 0.0
        if self._last_at is not None and spoken_seconds - self._last_at < self.min_gap:
            return 0.0
        # Not at every chance, so it does not sound mechanical; a skipped pause
        # still counts, so the next one comes a little later.
        self._last_at = spoken_seconds
        if self._rng.random() > self.chance:
            return 0.0
        try:
            language = self.language() if self.language is not None else "en"
        except Exception:
            language = "en"
        phrase = self._by_language.get(language, self.phrases).next()
        try:
            duration = float(self.play(phrase))
        except Exception:
            return 0.0  # a listening sound must never break the user's turn
        if duration <= 0:
            return 0.0
        self.played.append(phrase)
        return duration + ECHO_TAIL_SECONDS
