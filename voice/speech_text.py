"""Turn display-oriented answers into short, pronounceable local TTS text."""

from __future__ import annotations

import re
from typing import Iterator


_SENTENCE_BOUNDARY = re.compile(r"(?<=[.!?…])(?:[\"')\]]+)?(?:\s+|$)")
_CLAUSE_BREAKS = (", ", "; ", ": ", " — ")


def _early_clause_end(buffer: str, minimum: int) -> int:
    """Index just after the first clause break at or beyond ``minimum`` characters, or -1."""
    best = -1
    end = -1
    for delim in _CLAUSE_BREAKS:
        at = buffer.find(delim, minimum)
        if at != -1 and (best == -1 or at < best):
            best = at
            end = at + len(delim.rstrip())  # keep the punctuation, drop the space
    return end


def iter_speakable_units(
    chunks: Iterator[str], *, soft_limit: int = 72, first_clause_min: int = 12,
) -> Iterator[str]:
    """Yield complete sentences as streamed text arrives; flush a long clause if needed.

    The soft limit is intentionally below a long spoken breath so first audio is
    not held waiting for a full multi-clause sentence when the model streams slowly.
    The very first unit is released earlier, at its first clause break after
    ``first_clause_min`` characters: local TTS synthesises a whole unit before
    the first sound, so a shorter opening phrase is heard sooner.
    """

    if soft_limit < 40:
        raise ValueError("soft_limit is too small")
    buffer = ""
    first = True
    for chunk in chunks:
        if not chunk:
            continue
        buffer += chunk
        while True:
            match = _SENTENCE_BOUNDARY.search(buffer)
            clause_end = _early_clause_end(buffer, first_clause_min) if first else -1
            if match and (clause_end == -1 or match.end() <= clause_end):
                unit = buffer[: match.end()].strip()
                buffer = buffer[match.end() :]
                if unit:
                    first = False
                    yield unit
                continue
            if clause_end != -1:
                unit = buffer[:clause_end].strip()
                buffer = buffer[clause_end:].lstrip()
                if unit:
                    first = False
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

def for_speech(text: str, *, max_characters: int = 900) -> str:
    if max_characters < 80:
        raise ValueError("speech limit is too small")
    spoken = re.sub(r"```[\s\S]*?```", " Code is shown on screen. ", text)
    spoken = re.sub(r"`([^`]+)`", r"\1", spoken)
    spoken = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", spoken)
    spoken = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", spoken)
    spoken = re.sub(r"https?://\S+", " a link shown on screen ", spoken)
    spoken = re.sub(r"(?m)^\s{0,3}(?:#{1,6}\s*|[-*+]\s+|\d+[.)]\s+|>\s*)", "", spoken)
    spoken = re.sub(r"[*_~]+", "", spoken)
    spoken = re.sub(r"\s+", " ", spoken).strip()
    if not spoken:
        return "I put the details on screen."
    if len(spoken) > max_characters:
        boundary = max(spoken.rfind(". ", 0, max_characters), spoken.rfind("? ", 0, max_characters))
        spoken = spoken[: boundary + 1 if boundary > max_characters // 2 else max_characters].rstrip()
        spoken += " You can read the rest on screen."
    return spoken
