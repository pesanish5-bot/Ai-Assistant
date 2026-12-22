"""Live voice tuning shared with the HUD (state/voice-tuning.json).

The HUD writes the owner's choices; the voice host reads them at the start of
each turn, so changes apply on the next turn without a restart. Missing or
damaged files and out-of-range values fall back to the configured defaults.
"""

from __future__ import annotations

import json
import threading
from pathlib import Path

from .paths import bakshi_data_dir

END_SILENCE_MS_RANGE = (500, 2000)
TTS_SPEED_RANGE = (0.7, 1.4)
#: Bakshi's built-in voices (Kokoro en v0.19 speaker ids). Keep in sync with
#: TTS_VOICES in core/voiceTuning.ts.
KOKORO_VOICES: dict[str, int] = {"michael": 6, "adam": 5, "george": 9, "lewis": 10}
#: The same names (and more) in Kokoro v1.0 multi-language (different speaker ids).
#: heart/bella/emma: Kokoro's best-rated voices (female), added for Voice 1.5 (2026-12-19).
KOKORO_V1_VOICES: dict[str, int] = {
    "michael": 16, "adam": 11, "george": 26, "lewis": 27,
    "onyx": 17, "fenrir": 14, "echo": 12, "eric": 13, "liam": 15, "puck": 18,
    "fable": 25, "daniel": 24, "heart": 3, "bella": 2, "emma": 21,
}
KOKORO_HINDI_VOICES: dict[str, int] = {"omega": 33, "psi": 34, "alpha": 31, "beta": 32}
#: Paid voices spoken through /api/voice/speak (core/premiumSpeech.ts, core/voiceTuning.ts).
PREMIUM_VOICE_IDS = frozenset({"grok-eve", "grok-ara", "grok-rex", "grok-sal", "grok-leo", "fish"})
#: Mimic 3 Bengali pack speakers; HUD ids bn1..bn16 = speaker 0..15 (core/voiceTuning.ts).
BENGALI_VOICE_COUNT = 16


def voice_tuning_path() -> Path:
    return bakshi_data_dir() / "state" / "voice-tuning.json"


class VoiceTuningFile:
    """Reads the tuning file, re-parsing only when it changes on disk."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path or voice_tuning_path()
        self._lock = threading.Lock()
        self._stamp: tuple[int, int] | None = None
        self._values: dict[str, object] = {}

    def _current(self) -> dict[str, object]:
        try:
            stat = self.path.stat()
        except OSError:
            return {}
        stamp = (stat.st_mtime_ns, stat.st_size)
        with self._lock:
            if stamp != self._stamp:
                try:
                    value = json.loads(self.path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    value = {}
                self._values = value if type(value) is dict else {}
                self._stamp = stamp
            return self._values

    def end_silence_seconds(self, default: float) -> float:
        value = self._current().get("endSilenceMs")
        low, high = END_SILENCE_MS_RANGE
        if type(value) is int and low <= value <= high:
            return value / 1000.0
        return default

    def tts_speed(self, default: float) -> float:
        value = self._current().get("ttsSpeed")
        low, high = TTS_SPEED_RANGE
        if type(value) in (int, float) and low <= float(value) <= high:
            return float(value)
        return default

    def tts_voice(self, default: str) -> str:
        """Voice id chosen in the HUD; anything unknown keeps the default."""
        value = self._current().get("ttsVoice")
        if type(value) is str and (value in KOKORO_V1_VOICES or value in PREMIUM_VOICE_IDS):
            return value
        return default

    def talk_language(self) -> str:
        """"en", "hi" or "bn" when the owner fixed one in the HUD or by voice; else "auto"."""
        value = self._current().get("talkLanguage")
        return value if type(value) is str and value in ("en", "hi", "bn") else "auto"

    def tts_hindi_voice(self) -> str:
        value = self._current().get("ttsHindiVoice")
        return value if type(value) is str and value in KOKORO_HINDI_VOICES else "omega"

    def tts_bengali_speaker(self) -> int:
        """Speaker id 0..15 for the HUD's Bengali voice ("bn1".."bn16"); 0 otherwise."""
        value = self._current().get("ttsBengaliVoice")
        if type(value) is str and value.startswith("bn") and value[2:].isdigit():
            number = int(value[2:])
            if 1 <= number <= BENGALI_VOICE_COUNT:
                return number - 1
        return 0
