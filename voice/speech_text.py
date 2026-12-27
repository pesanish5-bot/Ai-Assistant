"""Turn display-oriented answers into short, pronounceable local TTS text."""

from __future__ import annotations

import queue
import re
import threading
from typing import Iterator


class _IdleTick(str):
    """Marks a pause in the model's stream: no new text for a moment."""


#: Yielded by `idle_ticks` when the stream goes quiet; never spoken.
IDLE_TICK = _IdleTick("")

_BENGALI = re.compile(r"[ঀ-৿]")
#: Spoken instead of Bengali text when the Bengali voice pack is not installed.
BENGALI_NOTICE = "I've written that in Bengali on screen."


_CLOCK = re.compile(r"(?<![\d০-৯:])([\d০-৯]{1,2}):([\d০-৯]{2})(?![\d০-৯:])")
#: "o'clock" forms of 1-12 as spoken in Kolkata ("চারটে").
_BENGALI_HOURS = ("বারোটা", "একটা", "দুটো", "তিনটে", "চারটে", "পাঁচটা", "ছটা", "সাতটা", "আটটা", "নটা", "দশটা", "এগারোটা", "বারোটা")


def _bengali_clock(match: re.Match[str]) -> str:
    hour, minute = (int(part.translate(str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789"))) for part in match.groups())
    if hour > 23 or minute > 59:
        return match.group(0)
    hour = hour % 12 or 12
    if minute == 0:
        return _BENGALI_HOURS[hour]
    if minute == 30:
        return {1: "দেড়টা", 2: "আড়াইটে"}.get(hour, "সাড়ে " + _BENGALI_HOURS[hour])
    if minute == 15:
        return "সোয়া " + _BENGALI_HOURS[hour]
    if minute == 45:
        return "পৌনে " + _BENGALI_HOURS[hour % 12 + 1]
    return f"{_BENGALI_HOURS[hour]} বেজে {minute}"


def bengali_speech(text: str) -> str:
    """Clock times as Bengali words in Bengali text: the voice reads "4:30" wrongly, "সাড়ে চারটে" right (V5)."""
    return _CLOCK.sub(_bengali_clock, text) if _BENGALI.search(text) else text


# One English term, kept whole: "Next.js", "Node.js", "C++", "C#", "GPT-5" (reliability sprint P1-9).
_LATIN_TERM = r"[A-Za-z][A-Za-z0-9'’+#-]*(?:\.[A-Za-z0-9]+)*"
_LATIN_RUN = re.compile(rf"{_LATIN_TERM}(?:[ ,]+{_LATIN_TERM})*")


def split_english_in_bengali(unit: str) -> list[str]:
    """A Bengali unit with English words, cut so the English voice says them (V5).

    The Bengali voice garbles Latin letters ("WhatsApp"), while asking the model
    to write them in Bengali script made it answer English questions in Bengali.
    """
    if not _BENGALI.search(unit) or not _LATIN_RUN.search(unit):
        return [unit]
    pieces: list[str] = []
    at = 0
    for match in _LATIN_RUN.finditer(unit):
        pieces += [unit[at:match.start()], match.group(0)]
        at = match.end()
    pieces.append(unit[at:])
    out: list[str] = []
    for piece in (part.strip() for part in pieces):
        if not piece:
            continue
        if out and not any(char.isalnum() for char in piece):
            out[-1] += piece  # punctuation stays with the words before it
        else:
            out.append(piece)
    return out


def speakable_language_text(text: str, *, bengali_voice: bool = False) -> str:
    """A whole reply: without a Bengali voice, Bengali becomes the notice (the screen shows the real text)."""
    if bengali_voice:
        return bengali_speech(text)
    return BENGALI_NOTICE if _BENGALI.search(text) else text


def speakable_language_units(units: Iterator[str], *, bengali_voice: bool = False) -> Iterator[str]:
    """Stream form: without a Bengali voice, the first Bengali unit becomes the notice, later ones are skipped."""
    if bengali_voice:
        for unit in units:
            yield from split_english_in_bengali(bengali_speech(unit))
        return
    noticed = False
    for unit in units:
        if _BENGALI.search(unit):
            if not noticed:
                noticed = True
                yield BENGALI_NOTICE
            continue
        yield unit


def idle_ticks(chunks: Iterator[str], idle_seconds: float) -> Iterator[str]:
    """Pass the stream through, adding IDLE_TICK whenever it pauses for `idle_seconds`.

    The stream is read on one daemon thread; its errors are re-raised here.
    """
    items: queue.Queue[tuple[str, object]] = queue.Queue()

    def read() -> None:
        try:
            for chunk in chunks:
                items.put(("item", chunk))
            items.put(("done", None))
        except BaseException as error:  # re-raised on the consumer's thread
            items.put(("error", error))

    threading.Thread(target=read, name="BakshiStreamReader", daemon=True).start()
    while True:
        try:
            kind, value = items.get(timeout=idle_seconds)
        except queue.Empty:
            yield IDLE_TICK
            continue
        if kind == "item":
            yield value  # type: ignore[misc]
        elif kind == "done":
            return
        else:
            raise value  # type: ignore[misc]


_SENTENCE_BOUNDARY = re.compile(r"(?<=[.!?…।॥])(?:[\"')\]]+)?(?:\s+|$)")
_CLAUSE_BREAKS = (", ", "; ", ": ", " — ")
# Shortest unit worth synthesising on its own.
_MIN_UNIT = 12
# A unit may be cut just before one of these words: it starts a new phrase.
_BREAK_BEFORE = frozenset(
    "and but or so because which who that when where while if then with without "
    "for from in on at to of by about after before is are was were will can "
    "should would could".split()
)
_NUMBER_WORDS = frozenset(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen "
    "fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty "
    "fifty sixty seventy eighty ninety hundred thousand million billion point "
    "and o'clock percent".split()
)
_WORD_EDGES = "\"'()[],.;:!?…—-"


def _is_number(token: str) -> bool:
    word = token.strip(_WORD_EDGES).lower()
    return bool(word) and (word in _NUMBER_WORDS or any(ch.isdigit() for ch in word))


def _idle_cut(buffer: str, limit: int) -> int:
    """Last space after complete words (MIN_UNIT..limit long) where a stalled first unit may end.

    The word after the space may still be arriving, so the cut is always before
    it; never right after a number word (the number may continue).
    """
    best = -1
    for at in (index for index, char in enumerate(buffer) if char == " "):
        head = buffer[:at].strip()
        if len(head) < _MIN_UNIT:
            continue
        if len(head) > limit:
            break
        if _is_number(head.rsplit(" ", 1)[-1]):
            continue
        best = at
    return best


def _clause_ends(buffer: str, minimum: int, limit: int) -> list[int]:
    """Ends (after the punctuation) of clause breaks whose unit is minimum..limit long."""
    ends: list[int] = []
    for delim in _CLAUSE_BREAKS:
        start = 0
        while (at := buffer.find(delim, start)) != -1:
            start = at + 1
            end = at + len(delim.rstrip())  # keep the punctuation, drop the space
            if minimum <= len(buffer[:end].strip()) <= limit:
                ends.append(end)
    return sorted(ends)


def _word_cut(buffer: str, limit: int) -> int:
    """Index of a space to cut at so the unit is at most ``limit`` characters, or -1.

    Only spaces followed by a complete word are considered (the word may still
    be arriving otherwise), never between two number words, and a space just
    before a phrase-starting word such as "is" or "when" is preferred.
    """
    plain = -1
    phrase = -1
    for match in re.finditer(r" (\S+)(?=\s)", buffer):
        at = match.start()
        head = buffer[:at].strip()
        if len(head) > limit:
            break
        if len(head) < _MIN_UNIT:
            continue
        before = head.rsplit(" ", 1)[-1]
        after = match.group(1)
        if _is_number(before) and _is_number(after):
            continue
        plain = at
        if after.strip(_WORD_EDGES).lower() in _BREAK_BEFORE:
            phrase = at
    return phrase if phrase != -1 else plain


def iter_speakable_units(
    chunks: Iterator[str], *, soft_limit: int = 72, first_limit: int = 32,
) -> Iterator[str]:
    """Yield complete sentences as streamed text arrives; flush a long clause if needed.

    The soft limit is intentionally below a long spoken breath so first audio is
    not held waiting for a full multi-clause sentence when the model streams slowly.

    Local Kokoro synthesises a whole unit before its first sound (~0.6 s plus
    ~16 ms per character on CPU), so the first unit is at most ``first_limit``
    characters: a sentence, else its first clause, else a cut between words.
    The next unit is synthesised while the previous one plays, so each later
    unit may be at most twice the previous one (and never under
    ``first_limit``) until that reaches ``soft_limit``; then units are whole
    sentences again. This keeps every unit ready before the previous one ends.
    """

    if soft_limit < 40:
        raise ValueError("soft_limit is too small")
    if not 0 <= first_limit <= soft_limit:
        raise ValueError("first_limit must be between 0 and soft_limit")
    buffer = ""
    # Current unit length cap while units are still growing; None = whole sentences.
    limit: int | None = first_limit or None
    first = True

    def take(end: int, skip: int) -> str:
        nonlocal buffer, limit, first
        unit = buffer[:end].strip()
        buffer = buffer[skip:].lstrip()
        if unit and limit is not None:
            grown = max(first_limit, 2 * len(unit))
            limit = grown if grown < soft_limit else None
        first = False
        return unit

    for chunk in chunks:
        if chunk is IDLE_TICK:
            # The model paused mid first unit: speak its complete words now.
            if first and limit is not None and (cut := _idle_cut(buffer, limit)) != -1:
                unit = take(cut, cut + 1)
                if unit:
                    yield unit
            continue
        if not chunk:
            continue
        buffer += chunk
        while True:
            match = _SENTENCE_BOUNDARY.search(buffer)
            if limit is not None:
                if match and len(buffer[: match.end()].strip()) <= limit:
                    unit = take(match.end(), match.end())
                else:
                    # Cut only once the text is past the limit: until then the
                    # sentence may still end in time. The first unit takes its
                    # first clause at once (earliest audio).
                    past_limit = len(buffer.strip()) > limit
                    clauses = _clause_ends(buffer, _MIN_UNIT, limit)
                    if clauses and (first or past_limit):
                        # First unit: earliest audio; later ones: fewest cuts.
                        end = clauses[0] if first else clauses[-1]
                        unit = take(end, end)
                    elif not past_limit:
                        break  # wait for more text
                    elif (cut := _word_cut(buffer, limit)) != -1:
                        unit = take(cut, cut + 1)
                    elif match:
                        unit = take(match.end(), match.end())  # nowhere safe to cut
                    elif len(buffer) >= soft_limit:
                        limit = None  # e.g. one long number: fall back to the soft limit
                        continue
                    else:
                        break  # wait for more text
                if unit:
                    yield unit
                continue
            if match:
                unit = buffer[: match.end()].strip()
                buffer = buffer[match.end() :]
                if unit:
                    yield unit
                continue
            if len(buffer) >= soft_limit:
                split_at = -1
                delim_len = 1
                for delim in (", ", "; ", ": ", " — ", " - ", " "):
                    at = buffer.rfind(delim)
                    if at > split_at:
                        split_at = at
                        delim_len = len(delim)
                if split_at < soft_limit // 3:
                    break
                unit = buffer[:split_at].strip()
                buffer = buffer[split_at + delim_len :].lstrip()
                if unit:
                    first = False
                    yield unit
                continue
            break
    if buffer.strip():
        yield buffer.strip()

# Emoji, pictographs, flags and their joiners. OpenRouter models write them (Gemini
# didn't) and the voices read them out by name ("nerd face with glasses", 2026-12-19).
# Pictographs incl. ⏰ ⏳ ⌛ (U+23xx) and ▪ ◼ bullets (reliability sprint P1-11).
_EMOJI_CHAR = (
    "[\U0001F000-\U0001FAFF\U00002300-\U000023FF\U00002600-\U000027BF\U00002B00-\U00002BFF"
    "\U000025AA-\U000025FE\U0001F1E6-\U0001F1FF\U000E0020-\U000E007F]"
)
_EMOJI_TAIL = "[\U0000FE0F\U0001F3FB-\U0001F3FF]*"
# A whole sequence (family, flag, skin tone): ZWJ is removed only between pictographs,
# never inside Bengali or Hindi words, where it shapes conjuncts.
_EMOJI = re.compile(f"{_EMOJI_CHAR}{_EMOJI_TAIL}(?:\U0000200D{_EMOJI_CHAR}{_EMOJI_TAIL})*")
# "1️⃣ Book the room": the number is kept, the keycap dropped.
_KEYCAP = re.compile("([0-9#*])\U0000FE0F?\U000020E3")


_POINTS_TO_SCREEN = re.compile(r"\b(?:board|screen)\b|बोर्ड|स्क्रीन|বোর্ড|স্ক্রিন", re.I)


def without_board(chunks: Iterator[str]) -> Iterator[str]:
    """Leave out what stands between ``` lines: in a lesson that is the board, shown and not read.

    When nothing is said after it and nothing pointed to it, a few words say where it is.
    """
    buffer, writing = "", False
    said, after = "", True
    for chunk in chunks:
        if chunk is IDLE_TICK:
            yield chunk
            continue
        buffer += chunk
        while (at := buffer.find("```")) != -1:
            if not writing and buffer[:at]:
                said += buffer[:at]
                yield buffer[:at] + "\n"
            after = False
            buffer, writing = buffer[at + 3 :], not writing
        # The last characters may be the start of the next ```.
        keep = len(buffer) - len(buffer.rstrip("`"))
        ready, buffer = buffer[: len(buffer) - keep], buffer[len(buffer) - keep :]
        if ready and not writing:
            said, after = said + ready, after or bool(ready.strip())
            yield ready
    if buffer and not writing:
        yield buffer
    elif not after and not _POINTS_TO_SCREEN.search(said):
        yield "\n" + ("স্ক্রিনে দেখুন।" if re.search(r"[\u0980-\u09FF]", said) else "स्क्रीन पर देखिए।" if re.search(r"[\u0900-\u097F]", said) else "It is on your screen.")


#: Signs a voice skips or misreads; only for text in Latin letters.
_SIGNS = {"=": " equals ", "≤": " is at most ", "≥": " is at least ", "≠": " is not equal to ", "×": " times ", "÷": " divided by ", "√": " the square root of ",
          "²": " squared", "³": " cubed", "Σ": " the sum of ", "∪": " union ", "∩": " intersection ", "∞": " infinity "}


def _signs_in_words(text: str) -> str:
    if re.search(r"[\u0900-\u09FF]", text):
        return text
    # Not 24/7, 50/50 or a date ("on 5/1"; "on 3/4 of them" is a fraction).
    text = re.sub(r"(?<![\d/])(?:(?<!\bon )(?<!\buntil )(?<!\bbefore )|(?=\d+/\d+ of\b))(?!24/7\b)(\d{1,4})/(?!\1\b)(\d{1,4})(?![\d/])", r"\1 over \2", text, flags=re.I)
    return re.sub("[" + "".join(_SIGNS) + "]", lambda sign: _SIGNS[sign.group()], text)


def for_speech(text: str, *, max_characters: int = 1500) -> str:
    if max_characters < 80:
        raise ValueError("speech limit is too small")
    spoken = re.sub(r"```[\s\S]*?(?:```|$)", " Code is shown on screen. ", text)
    spoken = re.sub(r"`([^`]+)`", r"\1", spoken)
    spoken = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", spoken)
    spoken = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", spoken)
    spoken = re.sub(r"https?://\S+", " a link shown on screen ", spoken)
    spoken = re.sub(r"(?m)^\s{0,3}(?:#{1,6}\s*|[-*+]\s+|\d+[.)]\s+|>\s*)", "", spoken)
    spoken = re.sub(r"[*_~]+", "", spoken)
    spoken = _signs_in_words(spoken)
    spoken = _KEYCAP.sub(r"\1", spoken)
    spoken = _EMOJI.sub(" ", spoken)
    spoken = re.sub("[\U0000FE0F\U000020E3]", "", spoken)
    spoken = re.sub(r"\s+", " ", spoken).strip()
    if not spoken:
        return "I put the details on screen."
    if len(spoken) > max_characters:
        boundary = max(spoken.rfind(". ", 0, max_characters), spoken.rfind("? ", 0, max_characters))
        spoken = spoken[: boundary + 1 if boundary > max_characters // 2 else max_characters].rstrip()
        spoken += " You can read the rest on screen."
    return spoken
