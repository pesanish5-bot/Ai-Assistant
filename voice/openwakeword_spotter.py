"""Optional OpenWakeWord adapter for the shared mic stream.

Default Ultron still uses Silero VAD + Whisper. When
``ULTRON_VOICE_WAKE_ENGINE=openwakeword`` and the ``openwakeword`` package is
installed, this spotter can emit wake events with far less CPU. Missing
packages fail closed back to the Whisper path.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Sequence

from .interaction import EventName, InteractionEvent

_LOGGER = logging.getLogger(__name__)


@dataclass(slots=True)
class OpenWakeWordSpotter:
    """Frame-level spotter. Returns a wake event when the model fires."""

    model_name: str = "hey_jarvis"
    threshold: float = 0.5
    _model: object | None = field(default=None, init=False, repr=False)
    _available: bool | None = field(default=None, init=False)
    _error: str | None = field(default=None, init=False)

    @property
    def available(self) -> bool:
        if self._available is None:
            self._ensure_model()
        return bool(self._available)

    @property
    def error(self) -> str | None:
        return self._error

    def _ensure_model(self) -> None:
        if self._available is not None:
            return
        try:
            from openwakeword.model import Model  # type: ignore
            self._model = Model(wakeword_models=[self.model_name])
            self._available = True
            self._error = None
        except Exception as error:
            self._available = False
            self._error = type(error).__name__
            _LOGGER.warning("openwakeword unavailable; keeping Whisper wake path (%s)", self._error)

    def reset(self) -> None:
        model = self._model
        if model is None:
            return
        reset = getattr(model, "reset", None)
        if reset is not None:
            try:
                reset()
            except Exception:
                pass

    def process_samples(
        self,
        samples: Sequence[float],
        sample_rate: int,
        timestamp: float,
    ) -> InteractionEvent | None:
        if sample_rate != 16_000:
            return None
        self._ensure_model()
        if not self._available or self._model is None:
            return None
        try:
            import numpy as np
            frame = np.asarray(samples, dtype=np.float32)
            # openWakeWord expects int16 PCM chunks; convert conservatively.
            pcm = np.clip(frame * 32767.0, -32768, 32767).astype(np.int16)
            scores = self._model.predict(pcm)  # type: ignore[attr-defined]
            if not isinstance(scores, dict):
                return None
            score = max((float(value) for value in scores.values()), default=0.0)
            if score < self.threshold:
                return None
            return InteractionEvent(
                EventName.VOICE_WAKE_DETECTED,
                timestamp,
                "openwakeword",
                {"score": round(score, 3)},
            )
        except Exception as error:
            self._error = type(error).__name__
            return None
