"""Does a transcript sound finished? Step V2 of docs/VOICE-CONVERSATION-PLAN.md.

Pure text, local only. The capture asks this about the early transcript when
the normal end-of-speech silence is reached: an "unfinished" ending ("and…",
"because…", "मतलब…", "মানে…", a trailing comma) makes Bakshi keep listening
up to the hold limit instead of answering half a sentence.
"""

from __future__ import annotations

import string
import unicodedata

FINISHED = "finished"
UNFINISHED = "unfinished"
UNSURE = "unsure"

# Connectives, fillers, articles and prepositions a sentence rarely ends on.
# Romanised Hindi/Bengali too (Whisper often writes mixed speech in Latin letters),
# and Urdu script (Whisper often takes spoken Hindi for Urdu).
_UNFINISHED_WORDS = frozenset("""
and or but so because cause cuz like if then when while with the a an to of for about
which whose than as at from into my your our their um uh uhm umm erm er hmm basically i
is are was were that
और तो मतलब क्योंकि कि लेकिन पर या फिर जैसे अगर जब यानी की का के में से वो वह मैं हम
aur toh to matlab kyunki kyonki ki lekin par ya phir fir jaise agar jab yaani yani
আর মানে কারণ তো যে যেটা যেটার কিন্তু তারপর বা অথবা এবং যদি তাহলে যেমন আসলে মানেটা
ar aar mane maane karon karan kintu tarpor tarpore jodi tahole jemon asole
اور تو مطلب کیونکہ کہ لیکن یا پھر جیسے اگر جب
""".split())

_UNFINISHED_PAIRS = frozenset({"i mean", "kind of", "sort of", "such as", "rather than"})
# Finished when a full stop follows: "I think so.", "That's what it is.", "I like that."
_SOFT_WORDS = frozenset({"so", "then", "like", "is", "are", "was", "were", "that"})

_TRAILING_OPEN = ("...", "…", ",", "-", "–", "—", "،")
_FINAL_MARKS = (".", "!", "?", "।", "॥", "؟")
# Split on spaces, not with \w: Bengali and Hindi vowel signs are not "word" characters.
_PUNCTUATION = string.punctuation.replace("'", "") + "…।॥،؟“”‘’"


def classify(text: str) -> str:
    """``finished``, ``unfinished`` or ``unsure`` for the end of ``text``.

    - A question mark always counts as finished ("and?" means "go on").
    - A trailing comma, dash or ellipsis, or a last word from the lists, is unfinished.
    - Other sentence-ending punctuation is finished; no punctuation is unsure.
    """

    cleaned = unicodedata.normalize("NFC", text or "").strip().casefold()
    if not cleaned:
        return UNSURE
    if cleaned.endswith(("?", "؟")):
        return FINISHED
    if cleaned.endswith(_TRAILING_OPEN):
        return UNFINISHED
    words = [word for word in (part.strip(_PUNCTUATION) for part in cleaned.split()) if word]
    if not words:
        return UNSURE
    if words[-1] in _UNFINISHED_WORDS or " ".join(words[-2:]) in _UNFINISHED_PAIRS:
        if words[-1] in _SOFT_WORDS and cleaned.endswith(_FINAL_MARKS):
            return FINISHED
        return UNFINISHED
    return FINISHED if cleaned.endswith(_FINAL_MARKS) else UNSURE
