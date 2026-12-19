"""Short spoken phrases that should not sound the same every time.

Owner, 2026-12-09: "every time he says the same thing ... it still feels like
an AI". A person waiting for an answer says "one moment", then "let me think",
then "hmm, let me see", never the same line twice in a row. ``PhrasePicker``
deals phrases like a shuffled deck: every phrase is used once before any
repeats, and a new deck never starts with the phrase just said.
"""

from __future__ import annotations

import random
import re
import threading
from typing import Sequence

#: Greetings, thanks and "how are you" in English, Hinglish and Banglish.
_SMALL_TALK = re.compile(
    r"^(?:hi+|hey+|hello+|yo|hiya|namaste|namaskar|good (?:morning|afternoon|evening|night)"
    r"|how are you(?: doing)?(?: today)?|how's it going|what's up|sup|wassup"
    r"|thanks?(?: you)?(?: so much| a lot)?|thank you|ok(?:ay)?|cool|nice|great|bye(?: bye)?"
    r"|kaise ho|kya haal hai|kemon acho|ki khobor|dhonnobad|shukriya|dhanyavaad"
    r"|नमस्ते|कैसे हो|धन्यवाद|শুভেচ্ছা|কেমন আছো|কেমন আছেন|ধন্যবাদ|নমস্কার)"
    r"(?: (?:bakshi|bakhshi|buddy|bro|man|there))?$",
)


#: "Bakshi," before a closing phrase ("Bakshi, stop listening").
_WAKE_LEAD = r"(?:(?:hey|ok(?:ay)?|hi) )?(?:bakshi|bakhshi|bukshi|বকশী|বকশি|बख्शी) "

#: Ends a conversation-mode session (the reply to it is still spoken).
_GOODBYE = re.compile(
    rf"^(?:{_WAKE_LEAD})?(?:(?:ok(?:ay)?|thanks?|thank you|alright|cool) )?"
    r"(?:goodbye|good bye|bye(?: bye)?|bye for now|see you(?: later)?|talk (?:to you )?later"
    r"|stop listening|that's all|that is all|that's it|that is it|go to sleep|you can go"
    r"|alvida|chalo bye|accha bye|tata|আসি|টাটা|अलविदा)"
    r"(?: (?:bakshi|bakhshi|buddy|bro|then|for now))?$",
)


def _plain(command: str) -> str:
    # Strip punctuation only: \w would also drop Devanagari/Bengali vowel signs.
    text = re.sub(r"[.,!?;:\"()\[\]{}।॥…–—-]+", " ", command.casefold())
    return " ".join(text.split())


#: Ends the session at once, on the PC, without asking the brain (privacy).
_STOP_LISTENING = re.compile(
    rf"^(?:{_WAKE_LEAD})?(?:(?:ok(?:ay)?|please|just) )?"
    r"(?:stop listening|go to sleep|stop the conversation|end the conversation|mic off|turn off the mic"
    r"|শোনা বন্ধ করো|চুপ করে থাকো|सुनना बंद करो|सो जाओ|sunna band karo|so jao)"
    r"(?: (?:now|please|bakshi|bakhshi))*$",
)


def is_stop_listening(command: str) -> bool:
    """True for "stop listening" and the like: the session ends before the brain hears it."""
    return bool(_STOP_LISTENING.match(_plain(command)))


def is_goodbye(command: str) -> bool:
    """True when the user is closing the conversation ("bye", "that's all")."""
    return bool(_GOODBYE.match(_plain(command)))


def is_small_talk(command: str) -> bool:
    """True for greetings, thanks and other very short chit-chat."""
    return bool(_SMALL_TALK.match(_plain(command)))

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

#: V6: the same, for a user speaking Bengali or Hindi (short: under a second).
BENGALI_LISTENING_PHRASES: tuple[str, ...] = ("হুম।", "হ্যাঁ।", "আচ্ছা।", "বলো।")
HINDI_LISTENING_PHRASES: tuple[str, ...] = ("हम्म।", "हाँ।", "अच्छा।", "बोलिए।")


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
