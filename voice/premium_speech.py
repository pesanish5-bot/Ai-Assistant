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
import re
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from typing import Callable

from .local_endpoint import local_base_url
from .tuning import PREMIUM_VOICE_IDS

SAMPLE_RATE = 24_000
_CHUNK_BYTES = 4_800  # 0.1 s of audio
_fallback_reporter: Callable[[dict[str, object] | None], None] | None = None


def set_premium_fallback_reporter(reporter: Callable[[dict[str, object] | None], None] | None) -> None:
    """The background host owns the status file; sentence engines share its reporter."""
    global _fallback_reporter
    _fallback_reporter = reporter


def _publish_fallback(voice: str, reason: str | None, *, kind: str = "speak") -> None:
    if voice not in PREMIUM_VOICE_IDS and voice != "grok":
        return
    if reason is not None:
        voice_detail = f" voice={voice}" if kind == "speak" else ""
        print(f"bakshi.voice.premium {kind}_fallback{voice_detail} reason={reason}", flush=True)
    if _fallback_reporter is not None:
        try:
            _fallback_reporter(None if reason is None else {
                "voice": voice, "reason": reason, "at": round(time.time() * 1000), "kind": kind,
            })
        except Exception:
            pass  # A diagnostic must never prevent speech or hearing.


def _why(error: Exception) -> str:
    """Only status codes and known local-server messages may leave this boundary."""
    code = getattr(error, "code", None)
    if type(code) is not int or not 100 <= code <= 599:
        cause = error.reason if isinstance(error, urllib.error.URLError) else error
        if isinstance(cause, TimeoutError):
            return "TimeoutError"
        if isinstance(error, (urllib.error.URLError, ConnectionError)):
            return "Voice server unavailable."
        return "Voice request failed."
    try:
        message = json.loads(error.read()).get("error", "")  # type: ignore[attr-defined]
    except Exception:
        message = ""
    if message in ("FISH_API_KEY is not set.", "XAI_API_KEY is not set."):
        message = "API key is not set."
    if not isinstance(message, str) or not (
        message in (
            "Premium voice is switched off.", "Today's paid voice minutes are used up.",
            "API key is not set.", "Only Bakshi's voice host can use this.",
            "Expected JSON.", "Expected a paid voice id and up to 2000 characters of text.",
            "Expected one WAV recording of a question.", "The paid voice could not speak.",
            "Grok could not hear that.", "Grok sent no transcript.",
        ) or re.fullmatch(r"(?:Fish refused the voice|Grok refused the (?:voice|hearing)) request \((?:[1-5][0-9]{2}|0)\)\.", message)
    ):
        message = ""
    return f"{code} {message}".strip()[:160]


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
            _publish_fallback(self.voice, _why(error))
            return self._local(np, text, callback)
        pieces: list[object] = []
        pending = b""
        reason = "No paid audio received."
        cancelled = False
        with response:  # type: ignore[attr-defined]
            while True:
                try:
                    chunk = response.read(_CHUNK_BYTES)  # type: ignore[attr-defined]
                except Exception as error:
                    if pieces:
                        raise  # Audio already started; don't repeat the sentence locally.
                    reason = _why(error)
                    break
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
                    cancelled = True
                    break  # cancelled or interrupted: closing the stream stops the paid audio
        if not pieces:
            _publish_fallback(self.voice, reason)
            return self._local(np, text, callback)
        if not cancelled:
            _publish_fallback(self.voice, None)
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
        #: Grok hears, so the big Hindi/Bengali models are out of memory (or were never loaded).
        self._released = False

    @property
    def active_device(self) -> str | None:
        return getattr(self.local, "active_device", None)

    def prewarm(self) -> int:
        if self._grok_wanted():
            # Only the small model (wake check and fallback): the big Hindi/Bengali models
            # stay out, keeping ~2 GB of the graphics card free, until Grok stops hearing.
            self._released = True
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
        if self._released and not self._grok_wanted():
            # The owner went back to a local voice: load the big models now, not in the middle
            # of the first Hindi question (11 s to hear one on 2026-12-22).
            self._released = False
            threading.Thread(target=self._reload_big_models, name="bakshi-stt-reload", daemon=True).start()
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
            _publish_fallback("grok", _why(error), kind="hear")
            return None
        text, language = (body.get("text"), body.get("language")) if isinstance(body, dict) else (None, None)
        if not isinstance(text, str):
            _publish_fallback("grok", "No paid transcript received.", kind="hear")
            return None
        return text.strip(), language if isinstance(language, str) and language else None

    def _reload_big_models(self) -> None:
        for name in ("indic", "bengali"):
            prewarm = getattr(getattr(self.local, name, None), "prewarm", None)
            if callable(prewarm):
                try:
                    prewarm()
                except Exception:  # the next Hindi or Bengali turn tries again and reports it
                    pass

    def _release_big_models(self) -> None:
        if self._released:
            return
        self._released = True
        for name in ("indic", "bengali"):
            release = getattr(getattr(self.local, name, None), "release", None)
            if callable(release):
                release()
