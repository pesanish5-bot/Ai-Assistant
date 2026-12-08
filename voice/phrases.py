"""Short spoken phrases that should not sound the same every time.

Owner, 2026-12-09: "every time he says the same thing ... it still feels like
an AI". A person waiting for an answer says "one moment", then "let me think",
then "hmm, let me see", never the same line twice in a row. ``PhrasePicker``
deals phrases like a shuffled deck: every phrase is used once before any
repeats, and a new deck never starts with the phrase just said.
"""

from __future__ import annotations

import random
import threading
from typing import Sequence

#: Said while Bakshi is still working on an answer (slow or tool turns).
THINKING_PHRASES: tuple[str, ...] = (
    "One moment.",
    "Let me think.",
    "Hmm, let me see.",
    "Okay, give me a second.",
    "Just a sec.",
    "Let me check that.",
    "Let me think about that.",
    "Alright, let me look.",
    "Hang on, working on it.",
    "Bear with me a moment.",
    "Okay, thinking.",
    "Hmm, one second.",
)

#: Short "I'm still listening" sounds while the user talks for a long time.
LISTENING_PHRASES: tuple[str, ...] = (
    "Mm-hmm.",
    "Hmm.",
    "Yeah.",
    "Okay.",
    "Right.",
    "Uh-huh.",
    "I'm listening.",
    "Go on.",
)


class PhrasePicker:
    """Thread-safe shuffled-deck picker; never repeats the previous phrase."""

    def __init__(self, phrases: Sequence[str], *, rng: random.Random | None = None) -> None:
        if not phrases:
            raise ValueError("PhrasePicker needs at least one phrase")
        self.phrases = tuple(dict.fromkeys(phrases))  # each phrase once per deck
        self._rng = rng or random.Random()
        self._deck: list[str] = []
        self._last: str | None = None
        self._lock = threading.Lock()

    def next(self) -> str:
        with self._lock:
            if not self._deck:
                deck = list(self.phrases)
                self._rng.shuffle(deck)
                # Draws come from the end; keep the last phrase from coming straight back.
                if len(deck) > 1 and deck[-1] == self._last:
                    swap = next(i for i, phrase in enumerate(deck) if phrase != self._last)
                    deck[-1], deck[swap] = deck[swap], deck[-1]
                self._deck = deck
            phrase = self._deck.pop()
            self._last = phrase
            return phrase
