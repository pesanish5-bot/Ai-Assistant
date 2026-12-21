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
import logging
import urllib.request
from types import SimpleNamespace
from typing import Callable

from .local_endpoint import local_base_url

LOG = logging.getLogger("bakshi.voice.premium")
SAMPLE_RATE = 24_000
_CHUNK_BYTES = 4_800  # 0.1 s of audio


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
            LOG.info("paid voice unavailable, using the local voice: %s", type(error).__name__)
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
