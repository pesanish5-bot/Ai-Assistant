"""Bakshi's own voice, spoken by Grok or Fish.

Only the sound changes (owner, 2026-12-21): the voice host still hears with Whisper,
asks the brain, shows everything in the HUD and moves the orb. Each sentence goes to
the local Bakshi server (``/api/voice/speak``), which holds the keys, the owner switch
and the daily minutes, and streams back 24 kHz 16-bit mono PCM. When that is refused
or fails before any sound, the sentence is spoken with the local voice instead, so
Bakshi is never silent.
"""

from __future__ import annotations

import json
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from typing import Callable

from .local_endpoint import local_base_url

SAMPLE_RATE = 24_000
_CHUNK_BYTES = 4_800  # 0.1 s of audio


def _why(error: Exception) -> str:
    """Status and the local server's own message (never a key), so the log says why."""
    code = getattr(error, "code", None)
    try:
        message = json.loads(error.read()).get("error", "") if code else ""  # type: ignore[attr-defined]
    except Exception:
        message = ""
    reason = f"{code} {message}".strip() if code else type(error).__name__
    return reason.replace("\n", " ")[:160]


class PremiumSpeechEngine:
    """Has the same ``generate(text, generation, callback)`` shape as a sherpa-onnx engine."""

    sample_rate = SAMPLE_RATE

    def __init__(
        self,
        voice: str,
        fallback: tuple[object, object],
        resample: Callable[[object, object, int, int], object],
        *,
        endpoint: str | None = None,
        timeout: float = 15.0,
        opener: Callable[..., object] = urllib.request.urlopen,
    ) -> None:
        self.voice = voice
        self.fallback_engine, self.fallback_generation = fallback
        self.resample = resample
        self.endpoint = endpoint or local_base_url() + "/api/voice/speak"
        self.timeout = timeout
        self.opener = opener

    def generate(self, text: str, _generation: object, callback: Callable[[object, float], int] | None = None) -> object:
        import numpy as np

        request = urllib.request.Request(
            self.endpoint,
            data=json.dumps({"text": text, "voice": self.voice}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            response = self.opener(request, timeout=self.timeout)
        except Exception as error:  # refused (switch off, minutes used up, no key) or offline
            print(f"bakshi.voice.premium speak_fallback voice={self.voice} reason={_why(error)}", flush=True)
            return self._local(np, text, callback)
        pieces: list[object] = []
        pending = b""
        with response:  # type: ignore[attr-defined]
            while True:
                chunk = response.read(_CHUNK_BYTES)  # type: ignore[attr-defined]
                if not chunk:
                    break
                pending += chunk
                usable = len(pending) - len(pending) % 2
                samples = np.frombuffer(pending[:usable], dtype="<i2").astype(np.float32) / 32768.0
                pending = pending[usable:]
                if samples.size == 0:
                    continue
                pieces.append(samples)
                if callback is not None and callback(samples, 0.0) == 0:
                    break  # cancelled or interrupted: closing the stream stops the paid audio
        if not pieces:
            return self._local(np, text, callback)
        return SimpleNamespace(samples=np.concatenate(pieces), sample_rate=SAMPLE_RATE)

    def _local(self, np: object, text: str, callback: Callable[[object, float], int] | None) -> object:
        """The local voice for this sentence, converted to this engine's rate."""
        rate = int(getattr(self.fallback_engine, "sample_rate", SAMPLE_RATE))

        def at_our_rate(samples: object) -> object:
            data = np.asarray(samples, dtype=np.float32)  # type: ignore[attr-defined]
            return self.resample(np, data, rate, SAMPLE_RATE) if rate != SAMPLE_RATE else data

        wrapped = None if callback is None else (lambda samples, progress: callback(at_our_rate(samples), progress))
        audio = self.fallback_engine.generate(text, self.fallback_generation, wrapped)  # type: ignore[attr-defined]
        return SimpleNamespace(samples=at_our_rate(getattr(audio, "samples", ())), sample_rate=SAMPLE_RATE)


class PremiumHearing:
    """Grok hears the question when a Grok voice is picked (owner, 2026-12-21: "do all of
    this using Grok"). The wake word, claps and the small local model stay on the PC; the
    question recorded after waking goes to ``/api/voice/hear``. A refusal (switch off, no
    key, minutes used up) or any failure hears it locally, so Bakshi always hears.
    """

    def __init__(
        self,
        local: object,
        use_grok: Callable[[], bool],
        *,
        endpoint: str | None = None,
        timeout: float = 10.0,
        opener: Callable[..., object] = urllib.request.urlopen,
    ) -> None:
        self.local = local
        self.use_grok = use_grok
        self.endpoint = endpoint
        self.timeout = timeout
        self.opener = opener
        self.last_language: str | None = None
        self.last_route: str | None = None
        self.last_confidence: float | None = None
        self._released = False

    @property
    def active_device(self) -> str | None:
        return getattr(self.local, "active_device", None)

    def prewarm(self) -> int:
        if self._grok_wanted():
            # Only the small model (wake check and fallback): the big Hindi/Bengali models
            # load on first local need, keeping ~2 GB of the graphics card free.
            return getattr(self.local, "primary", self.local).prewarm()  # type: ignore[attr-defined]
        return self.local.prewarm()  # type: ignore[attr-defined]

    def transcribe(self, audio_path: Path) -> str:
        if self._grok_wanted():
            heard = self._hear(audio_path)
            if heard is not None:
                text, language = heard
                self.last_language, self.last_route, self.last_confidence = language, f"{language or 'xx'}_grok", 0.0
                self._release_big_models()
                return text
        text = self.local.transcribe(audio_path)  # type: ignore[attr-defined]
        for name in ("last_language", "last_route", "last_confidence"):
            setattr(self, name, getattr(self.local, name, None))
        return text

    def _grok_wanted(self) -> bool:
        try:
            return bool(self.use_grok())
        except Exception:
            return False

    def _hear(self, audio_path: Path) -> tuple[str, str | None] | None:
        endpoint = self.endpoint or local_base_url() + "/api/voice/hear"
        try:
            request = urllib.request.Request(
                endpoint, data=Path(audio_path).read_bytes(), method="POST", headers={"Content-Type": "audio/wav"},
            )
            with self.opener(request, timeout=self.timeout) as response:  # type: ignore[attr-defined]
                body = json.loads(response.read())
        except Exception as error:  # refused, offline or slow: hear it locally
            print(f"bakshi.voice.premium hear_fallback reason={_why(error)}", flush=True)
            return None
        text, language = body.get("text"), body.get("language")
        if not isinstance(text, str):
            return None
        return text.strip(), language if isinstance(language, str) and language else None

    def _release_big_models(self) -> None:
        if self._released:
            return
        self._released = True
        for name in ("indic", "bengali"):
            release = getattr(getattr(self.local, name, None), "release", None)
            if callable(release):
                release()
