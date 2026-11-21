"""Named audio I/O profiles that preset barge-in and device heuristics.

Profiles do not claim AEC. They encode safe defaults for common setups so an
Echo Dot / Bluetooth speaker does not keep self-triggering interruption.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping


@dataclass(frozen=True, slots=True)
class AudioProfile:
    name: str
    barge_in: str
    barge_in_margin: float
    barge_in_hold_ms: int
    note: str


PROFILES: Mapping[str, AudioProfile] = {
    "laptop": AudioProfile(
        name="laptop",
        barge_in="auto",
        barge_in_margin=2.0,
        barge_in_hold_ms=240,
        note="Built-in speakers/mic; barge-in stays available.",
    ),
    "wired": AudioProfile(
        name="wired",
        barge_in="on",
        barge_in_margin=1.8,
        barge_in_hold_ms=220,
        note="Wired headset/speakers; barge-in is reliable enough to keep on.",
    ),
    "bluetooth": AudioProfile(
        name="bluetooth",
        barge_in="off",
        barge_in_margin=3.0,
        barge_in_hold_ms=320,
        note="Wireless delay; barge-in defaults off. Use Alt+Space or Esc/STOP.",
    ),
    "echo_dot": AudioProfile(
        name="echo_dot",
        barge_in="off",
        barge_in_margin=3.5,
        barge_in_hold_ms=360,
        note="Echo Dot Bluetooth delay; barge-in off until AEC exists.",
    ),
}


def resolve_audio_profile(name: str | None) -> AudioProfile | None:
    if not name:
        return None
    return PROFILES.get(name.strip().lower())
