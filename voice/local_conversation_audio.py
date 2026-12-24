"""Concrete local VAD, STT, and TTS adapters for conversational voice."""

from __future__ import annotations

import os
import logging
import queue
import re
import sys
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Callable, Iterable, Iterator

from .conversation import (
    UnclearSpeechError,
    UtteranceTimeoutError,
    VoiceConversationStoppedError,
    VoiceMicrophoneError,
    VoicePipelineError,
    VoicePipelineStage,
)
from .audio_devices import preferred_input_device, selected_output_device
from .backchannel import HOLD_ACK_SECONDS
from .config import is_model_repo_id
from .early_transcript import snapshot_covers
from .turn_end import FINISHED, UNFINISHED, UNSURE
from .premium_speech import PremiumSpeechEngine
from .tuning import KOKORO_HINDI_VOICES, KOKORO_V1_VOICES, KOKORO_VOICES, PREMIUM_VOICE_IDS


SAMPLE_RATE = 16_000
#: How far an early snapshot may end before the final utterance and still count.
#: Extra wait when the text neither sounds finished nor unfinished (the owner was cut off mid-thought, 2026-12-23).
UNSURE_HOLD_SECONDS = 0.6
LONG_TURN_SECONDS = 8.0
EARLY_SNAPSHOT_TOLERANCE_SAMPLES = int(0.12 * SAMPLE_RATE)
MICHAEL_SPEAKER_ID = 6
#: Michael, Adam, George, Lewis (see voice/tuning.py KOKORO_VOICES).
BAKSHI_SPEAKER_IDS = frozenset({6, 5, 9, 10})
#: hm_omega in Kokoro v1.0: used for replies written in Devanagari (Hindi).
HINDI_SPEAKER_ID = KOKORO_HINDI_VOICES["omega"]
_DEVANAGARI = re.compile(r"[ऀ-ॿ]")
def resample_linear(numpy_module: object, samples: object, source_rate: int, target_rate: int) -> object:
    """Linear-interpolation resample; enough for speech between 22.05 and 24 kHz."""
    np = numpy_module
    count = len(samples)  # type: ignore[arg-type]
    if count == 0 or source_rate == target_rate:
        return samples
    length = max(1, round(count * target_rate / source_rate))
    positions = np.linspace(0, count - 1, length)  # type: ignore[attr-defined]
    return np.interp(positions, np.arange(count), samples).astype(np.float32)  # type: ignore[attr-defined]


#: Bengali letters (not just the script's digits or the danda).
_BENGALI_LETTER = re.compile(r"[অ-হৎড়-য়ৰৱ]")
#: The Mimic 3 Bengali voice pack (sherpa-onnx "vits-mimic3-bn-multi_low").
BENGALI_VOICE_DIRECTORY = "vits-mimic3-bn-multi_low"
BENGALI_MODEL_FILE = "bn-multi_low.onnx"
#: Bengali voice packs, best first (V5, 2026-12-19): test lines spoken and heard
#: back by the Bengali Whisper came back 1-2% wrong with Piper "medium" (16 voices,
#: CC BY-SA data, converted for sherpa-onnx) against 4-11% with Mimic 3 "low".
BENGALI_VOICE_PACKS = (
    ("vits-piper-bn_BD-google-medium", "model.onnx"),
    (BENGALI_VOICE_DIRECTORY, BENGALI_MODEL_FILE),
)


def bengali_model_file(directory: Path) -> str:
    """The voice file inside a Bengali pack folder (Piper or Mimic 3 layout)."""
    return next((name for _folder, name in BENGALI_VOICE_PACKS if (directory / name).exists()), BENGALI_MODEL_FILE)


def bengali_voice_directory(sherpa_root: Path, pack: str = "auto") -> Path:
    """The Bengali voice folder: the best one present, or the chosen one (piper / mimic3)."""
    folders = [folder for folder, _name in BENGALI_VOICE_PACKS if pack == "auto" or pack in folder]
    for folder in folders:
        if (sherpa_root / folder / dict(BENGALI_VOICE_PACKS)[folder]).exists():
            return sherpa_root / folder
    return sherpa_root / (folders[-1] if folders else BENGALI_VOICE_DIRECTORY)
#: Block RMS (after gain) that counts as full level on the HUD speaker meter.
SPEAKER_METER_FULL_RMS = 0.2
_LOGGER = logging.getLogger(__name__)


def default_voice_model_root() -> Path:
    configured = os.environ.get("BAKSHI_VOICE_MODEL_DIR")
    if configured:
        return Path(configured)
    return Path.home() / ".cache" / "bakshi-voice" / "models"


def default_tts_threads() -> int:
    """Use up to half the logical cores for Kokoro, at most 4.

    Measured on the owner's i7-13650HX (20 logical cores, P- and E-cores), time to
    first audio: 2 threads 3.36 s, 4 threads 1.95 s, 6 threads 1.94 s (less steady),
    8 threads 2.66 s. Beyond 4 the extra threads land on slower cores and cost time.
    """
    cores = os.cpu_count() or 4
    return max(2, min(4, cores // 2))


class SileroVadMicrophoneCapture:
    """Capture one microphone utterance, endpointed locally by sherpa Silero VAD.

    With ``early_seconds`` set, a second VAD with that shorter silence runs on
    the same audio. Each time it sees a likely end of speech it writes a
    snapshot next to the destination and calls ``on_early(path)``, so the
    caller can start recognition while the normal wait finishes. After the
    capture, ``last_early_snapshot`` names the snapshot that covers the final
    utterance, or is ``None`` when the user kept talking after it.
    """

    supports_early_transcript = True

    def __init__(
        self,
        *,
        model_path: Path,
        device: int | None = None,
        threshold: float = 0.45,
        silence_seconds: float = 1.1,
        timeout_seconds: float = 12.0,
        max_utterance_seconds: float = 20.0,
        block_size: int = 512,
        clock: Callable[[], float] = time.perf_counter,
        capture_allowed: Callable[[], bool] | None = None,
        on_audio_level: Callable[[float], None] | None = None,
        silence_seconds_provider: Callable[[], float] | None = None,
        early_seconds: float = 0.3,
        hold_seconds: float = 0.0,
    ) -> None:
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        if not 3.0 <= max_utterance_seconds <= 60.0:
            raise ValueError("max_utterance_seconds must be between 3 and 60")
        if block_size <= 0:
            raise ValueError("block_size must be positive")
        self.model_path = model_path.expanduser().resolve()
        self.device = device
        self.threshold = threshold
        self.silence_seconds = silence_seconds
        # ``timeout_seconds`` bounds how long we wait for speech to *begin*.
        # Once speech starts the user gets ``max_utterance_seconds`` to finish,
        # so a slow start no longer cuts a sentence in half.
        self.timeout_seconds = timeout_seconds
        self.max_utterance_seconds = max_utterance_seconds
        self.block_size = block_size
        self.clock = clock
        self.capture_allowed = capture_allowed
        self.on_audio_level = on_audio_level
        #: Live HUD tuning; read at the start of every capture.
        self.silence_seconds_provider = silence_seconds_provider
        self.last_end_silence_ms: int | None = None
        #: 0 disables early snapshots (one VAD, as before).
        self.early_seconds = early_seconds
        self.last_early_snapshot: Path | None = None
        #: V2: total silence to wait while the early text sounds unfinished
        #: (needs early snapshots and ``turn_end``; at or below the normal wait = off).
        self.hold_seconds = hold_seconds
        #: Called on a short pause inside speech with the seconds spoken so far;
        #: returns how long to ignore the microphone (a "mm-hmm" is playing).
        self.on_pause: Callable[[float], float] | None = None

    def current_silence_seconds(self) -> float:
        if self.silence_seconds_provider is None:
            return self.silence_seconds
        try:
            value = float(self.silence_seconds_provider())
        except Exception:
            return self.silence_seconds
        return value if 0.3 <= value <= 3.0 else self.silence_seconds

    def capture(
        self, destination: Path, *, timeout_seconds: float | None = None,
        on_early: Callable[[Path], None] | None = None,
        turn_end: Callable[[Path], str | None] | None = None,
        on_speech: Callable[[], None] | None = None,
        allowed: Callable[[], bool] | None = None,
    ) -> None:
        """``turn_end(snapshot)`` gives the ``voice.turn_end`` verdict on a snapshot's
        text, or ``None`` while it is still being recognised. ``on_speech`` is called
        when a voice is first heard; ``allowed`` ends this one recording when False."""

        self._capture(destination, timeout_seconds=timeout_seconds, source=None, on_early=on_early, turn_end=turn_end,
                      on_speech=on_speech, allowed=allowed)

    def capture_from(
        self, source: object, destination: Path, *, timeout_seconds: float | None = None,
    ) -> None:
        """Endpoint an utterance from an already-open audio source.

        Used after a barge-in: the monitor that heard the interruption keeps
        its microphone stream open and hands over its blocks (pre-roll first),
        so the first words are not lost while a new stream is opened.
        """

        self._capture(destination, timeout_seconds=timeout_seconds, source=source)

    def _capture(
        self, destination: Path, *, timeout_seconds: float | None, source: object | None,
        on_early: Callable[[Path], None] | None = None,
        turn_end: Callable[[Path], str | None] | None = None,
        on_speech: Callable[[], None] | None = None,
        allowed: Callable[[], bool] | None = None,
    ) -> None:
        start_deadline_seconds = self.timeout_seconds if timeout_seconds is None else timeout_seconds
        if start_deadline_seconds <= 0:
            raise ValueError("capture timeout must be positive")
        silence_seconds = self.current_silence_seconds()
        utterance_budget = self.max_utterance_seconds + silence_seconds + 0.5
        if not self.model_path.is_file():
            raise VoicePipelineError(
                VoicePipelineStage.CAPTURE,
                f"Silero VAD model is unavailable: {self.model_path}",
            )
        try:
            import numpy as np
            import sherpa_onnx
            import sounddevice as sd
            import soundfile as sf
        except ImportError as error:
            raise VoicePipelineError(
                VoicePipelineStage.CAPTURE,
                "local VAD/microphone dependencies are unavailable",
            ) from error

        vad = self._make_vad(sherpa_onnx, silence_seconds)
        early_seconds = self.early_seconds if on_early is not None else 0.0
        # The early VAD must end clearly before the real one to save any time.
        early_vad = (
            self._make_vad(sherpa_onnx, early_seconds)
            if 0.0 < early_seconds <= silence_seconds - 0.2 else None
        )
        recorded: list[object] = []  # every block since the start, for snapshots
        early_span: tuple[int, int] | None = None  # all early segments so far
        snapshot: tuple[Path, tuple[int, int]] | None = None
        snapshots_taken = 0
        self.last_early_snapshot = None
        hold_extra = self.hold_seconds - silence_seconds
        holding = early_vad is not None and turn_end is not None and hold_extra > 0
        held: tuple[int, object] | None = None  # a finished segment that sounded unfinished
        hold_deadline: float | None = None  # None while the user is talking again
        held_at = 0.0  # when the current hold began
        hold_acked = False  # one "mm-hmm" at most per hold (V6)

        def take_snapshot(span: tuple[int, int]) -> None:
            nonlocal snapshot, snapshots_taken
            audio = np.concatenate(recorded)[span[0]:span[1]]
            try:
                self._validate_speech(np, audio)
            except UnclearSpeechError:
                return  # "um" or a cough: nothing worth recognising yet
            snapshots_taken += 1
            path = destination.with_name(f"{destination.stem}.early{snapshots_taken}{destination.suffix}")
            try:
                self._write_wave(sf, path, audio)
            except VoicePipelineError:
                return  # an optimisation only; the final audio is still written
            snapshot = (path, span)
            try:
                on_early(path)  # type: ignore[misc]
            except Exception:
                pass

        def verdict(segment: tuple[int, object]) -> str | None:
            """turn_end's verdict on the snapshot covering ``segment``; "" when there is none."""
            start, samples = segment
            if snapshot is None or not snapshot_covers(
                snapshot[1], (start, start + len(samples)), EARLY_SNAPSHOT_TOLERANCE_SAMPLES,  # type: ignore[arg-type]
            ):
                return ""  # no text is coming: answer as before
            try:
                ending = turn_end(snapshot[0])  # type: ignore[misc]
            except Exception:
                return ""
            # Someone telling a longer story pauses between whole sentences too.
            return UNSURE if ending == FINISHED and len(samples) >= LONG_TURN_SECONDS * SAMPLE_RATE else ending  # type: ignore[arg-type]

        def final_segment(segment: tuple[int, object]) -> object:
            start, samples = segment
            if snapshot is not None and early_vad is not None and not self._speech_active(early_vad):
                final_span = (start, start + len(samples))  # type: ignore[arg-type]
                if snapshot_covers(snapshot[1], final_span, EARLY_SNAPSHOT_TOLERANCE_SAMPLES):
                    self.last_early_snapshot = snapshot[0]
            return samples

        started = self.clock()
        last_speech_at: float | None = None
        speech_started_at: float | None = None
        self.last_end_silence_ms = None
        speech_floor = 0.008
        reset_pause = getattr(self.on_pause, "reset", None)
        if callable(reset_pause):
            try:
                reset_pause()
            except Exception:
                pass

        def finish(segment: tuple[int, object]) -> bool:
            completed = final_segment(segment)
            self._record_end_silence(last_speech_at)
            self._validate_speech(np, completed)
            self._write_wave(sf, destination, completed)
            return True

        def consume(read_block: Callable[[], object | None]) -> bool:
            """Feed blocks to the VAD until an utterance completes. True when one was written."""
            nonlocal last_speech_at, speech_started_at, early_span, held, hold_deadline, held_at, hold_acked
            while True:
                now = self.clock()
                if speech_started_at is None:
                    if now - started >= start_deadline_seconds:
                        return False
                elif now - speech_started_at >= utterance_budget:
                    return False
                self._require_capture_allowed()
                if allowed is not None and not allowed():
                    raise VoiceConversationStoppedError("this recording is no longer needed")
                block = read_block()
                if block is None:
                    return False  # A handed-over source ended.
                self._require_capture_allowed()
                samples = np.asarray(block, dtype=np.float32).reshape(-1)
                rms = float(np.sqrt(np.mean(samples * samples))) if len(samples) else 0.0
                if rms >= speech_floor:
                    last_speech_at = self.clock()
                if self.on_audio_level is not None:
                    try:
                        self.on_audio_level(min(1.0, max(0.0, (rms - 0.004) / 0.05)))
                    except Exception:
                        pass
                vad.accept_waveform(samples)
                if speech_started_at is None and self._speech_active(vad):
                    speech_started_at = self.clock()
                    if on_speech is not None:
                        on_speech()
                if early_vad is not None:
                    recorded.append(samples)
                    early_vad.accept_waveform(samples)
                    while True:
                        early = self._pop_segment(early_vad, np)
                        if early is None:
                            break
                        early_start, early_samples = early
                        first = early_start if early_span is None else early_span[0]
                        early_span = (first, early_start + len(early_samples))
                        take_snapshot(early_span)
                segment = self._pop_segment(vad, np)
                if segment is not None:
                    if held is not None:  # speech came back during the hold: one turn
                        end = segment[0] + len(segment[1])  # type: ignore[arg-type]
                        segment = (held[0], np.concatenate(recorded)[held[0]:end])
                        held = None
                    if not holding or verdict(segment) not in (None, UNFINISHED, UNSURE):
                        return finish(segment)
                    # Sounds unfinished, or not recognised yet: keep listening, up to the hold limit.
                    held, hold_deadline = segment, self.clock() + hold_extra
                    held_at, hold_acked = self.clock(), False
                elif held is not None:
                    if self._speech_active(vad):
                        hold_deadline = None  # the user carries on; the next segment joins this one
                    elif hold_deadline is not None and (
                        self.clock() >= hold_deadline
                        or (ending := verdict(held)) not in (None, UNFINISHED, UNSURE)
                        or (ending == UNSURE and self.clock() - held_at >= UNSURE_HOLD_SECONDS)
                    ):
                        return finish(held)
                    elif (
                        hold_deadline is not None and not hold_acked and self.on_pause is not None
                        and self.clock() - held_at >= HOLD_ACK_SECONDS
                        and verdict(held) == UNFINISHED
                    ):
                        # V6: a short "mm-hmm" only while waiting out an unfinished sentence.
                        hold_acked = True
                        paused_at = self.clock()
                        try:
                            ignore = float(self.on_pause(len(held[1]) / SAMPLE_RATE))  # type: ignore[arg-type]
                        except Exception:
                            ignore = 0.0
                        if ignore > 0:
                            # Bakshi's own sound must not reach the VAD or the transcript,
                            # and its time must not use up the hold.
                            while self.clock() < paused_at + ignore:
                                self._require_capture_allowed()
                                if read_block() is None:
                                    return False
                            skipped = self.clock() - paused_at
                            hold_deadline += skipped
                            if speech_started_at is not None:
                                speech_started_at += skipped
                            if last_speech_at is not None:
                                last_speech_at += skipped

        try:
            if source is not None:
                if consume(source.read):  # type: ignore[attr-defined]
                    return
            else:
                capture_device = self.device if self.device is not None else preferred_input_device(sd)
                with sd.InputStream(
                    samplerate=SAMPLE_RATE,
                    blocksize=self.block_size,
                    channels=1,
                    dtype="float32",
                    device=capture_device,
                ) as stream:
                    if consume(lambda: stream.read(self.block_size)[0]):
                        return
        except VoicePipelineError:
            raise
        except Exception as error:
            raise VoiceMicrophoneError("microphone could not capture an utterance") from error

        vad.flush()
        self._require_capture_allowed()
        if held is not None:  # time or the source ran out during a hold: answer what was said
            extra = self._pop_segment(vad, np)
            if extra is not None:
                held = (held[0], np.concatenate(recorded)[held[0]:extra[0] + len(extra[1])])  # type: ignore[arg-type]
            self._record_end_silence(last_speech_at)
            completed = final_segment(held)
            self._validate_speech(np, completed)
            self._write_wave(sf, destination, completed)
            return
        completed = self._pop_completed(vad, np)
        if completed is not None:
            self._record_end_silence(last_speech_at)
            self._validate_speech(np, completed)
            self._write_wave(sf, destination, completed)
            return
        raise UtteranceTimeoutError("no completed utterance was detected before timeout")

    def _record_end_silence(self, last_speech_at: float | None) -> None:
        if last_speech_at is None:
            self.last_end_silence_ms = None
            return
        self.last_end_silence_ms = max(0, round((self.clock() - last_speech_at) * 1000))

    @staticmethod
    def _speech_active(vad: object) -> bool:
        probe = getattr(vad, "is_speech_detected", None)
        if probe is None:
            return False
        try:
            return bool(probe())
        except Exception:
            return False

    def _require_capture_allowed(self) -> None:
        if self.capture_allowed is None:
            return
        try:
            allowed = self.capture_allowed()
        except Exception as error:
            raise VoiceMicrophoneError("microphone authorization could not be verified") from error
        if not allowed:
            # Voice off, Quiet Mode or a locked session: an ordinary stop, not a mic fault.
            raise VoiceConversationStoppedError("microphone capture stopped because conversation is no longer allowed")

    @staticmethod
    def _validate_speech(numpy_module: object, samples: object) -> None:
        data = numpy_module.asarray(samples, dtype=numpy_module.float32)  # type: ignore[attr-defined]
        duration = len(data) / SAMPLE_RATE
        if duration < 0.35:
            raise UnclearSpeechError("speech was too short; please repeat")
        peak = float(numpy_module.max(numpy_module.abs(data)))  # type: ignore[attr-defined]
        rms = float(numpy_module.sqrt(numpy_module.mean(data * data)))  # type: ignore[attr-defined]
        clipped = float(numpy_module.mean(numpy_module.abs(data) >= 0.985))  # type: ignore[attr-defined]
        # Quiet laptop microphone arrays are normalized before recognition, so only
        # near-silence or heavy clipping is rejected here.
        if not numpy_module.isfinite(rms) or rms < 0.0012 or peak < 0.006 or clipped > 0.08:  # type: ignore[attr-defined]
            raise UnclearSpeechError("microphone audio was unclear; please repeat")

    @staticmethod
    def _normalize_level(numpy_module: object, samples: object, *, target_peak: float = 0.6) -> object:
        """Raise quiet speech toward a consistent level without clipping."""
        data = numpy_module.asarray(samples, dtype=numpy_module.float32)  # type: ignore[attr-defined]
        if len(data) == 0:
            return data
        peak = float(numpy_module.max(numpy_module.abs(data)))  # type: ignore[attr-defined]
        if peak <= 0 or peak >= target_peak:
            return data
        gain = min(target_peak / peak, 12.0)
        return (data * gain).astype(numpy_module.float32)  # type: ignore[attr-defined]

    @staticmethod
    def _pop_completed(vad: object, numpy_module: object) -> object | None:
        segment = SileroVadMicrophoneCapture._pop_segment(vad, numpy_module)
        return None if segment is None else segment[1]

    @staticmethod
    def _pop_segment(vad: object, numpy_module: object) -> tuple[int, object] | None:
        """The next finished segment as ``(start sample, samples)``, empty ones skipped."""
        while not vad.empty():  # type: ignore[attr-defined]
            segment = vad.front  # type: ignore[attr-defined]
            samples = numpy_module.asarray(segment.samples, dtype=numpy_module.float32)
            start = int(getattr(segment, "start", 0))
            vad.pop()  # type: ignore[attr-defined]
            if len(samples):
                return start, samples
        return None

    def _make_vad(self, sherpa_onnx: object, silence_seconds: float) -> object:
        config = sherpa_onnx.VadModelConfig()  # type: ignore[attr-defined]
        config.silero_vad.model = str(self.model_path)
        config.silero_vad.threshold = self.threshold
        config.silero_vad.min_silence_duration = silence_seconds
        config.silero_vad.min_speech_duration = 0.25
        # Long enough for a full spoken question; the loop below still bounds time.
        config.silero_vad.max_speech_duration = self.max_utterance_seconds
        config.silero_vad.window_size = self.block_size
        config.sample_rate = SAMPLE_RATE
        config.num_threads = 1
        config.provider = "cpu"
        if not config.validate():
            raise VoicePipelineError(
                VoicePipelineStage.CAPTURE,
                "Silero VAD configuration is invalid",
            )
        return sherpa_onnx.VoiceActivityDetector(  # type: ignore[attr-defined]
            config,
            buffer_size_in_seconds=self.max_utterance_seconds + 5.0,
        )

    @staticmethod
    def _write_wave(soundfile_module: object, destination: Path, samples: object) -> None:
        try:
            import numpy as np

            samples = SileroVadMicrophoneCapture._normalize_level(np, samples)
            soundfile_module.write(  # type: ignore[attr-defined]
                destination,
                samples,
                SAMPLE_RATE,
                subtype="PCM_16",
            )
        except Exception as error:
            raise VoicePipelineError(
                VoicePipelineStage.CAPTURE,
                "temporary microphone WAV could not be written",
            ) from error


SUPPORTED_STT_MODELS = ("base", "small", "medium", "large-v3-turbo", "distil-large-v3")


#: No Hindi or Bengali word has one letter five times in a row; English "nooooo" is left alone.
REPEATED_LETTER = re.compile(r"([\u0900-\u09FF])\1{4,}")


class FasterWhisperSmallAdapter:
    """Lazy local Whisper model with optional CUDA acceleration and CPU fallback."""

    def __init__(
        self, *, model_root: Path, language: str | None = None,
        model_size: str = "small", device: str = "auto",
        hotwords: str | None = "Bakshi",
        on_device_selected: Callable[[str, str], None] | None = None,
        beam_size: int = 5,
    ) -> None:
        if not 1 <= beam_size <= 10:
            raise ValueError("beam_size must be between 1 and 10")
        self.beam_size = beam_size
        if model_size == "turbo":
            model_size = "large-v3-turbo"
        if model_size not in SUPPORTED_STT_MODELS and not is_model_repo_id(model_size):
            raise ValueError("local Whisper model must be one of: " + ", ".join(SUPPORTED_STT_MODELS))
        if device not in {"auto", "cpu", "cuda"}:
            raise ValueError("local Whisper device must be auto, cpu, or cuda")
        self.model_root = model_root.expanduser().resolve()
        self.language = language
        self.model_size = model_size
        self.device = device
        # Biases decoding toward the wake word spelling without rewriting output.
        self.hotwords = hotwords.strip() if hotwords and hotwords.strip() else None
        self.on_device_selected = on_device_selected
        self._model: object | None = None
        self._active_device: str | None = None
        self._gpu_unavailable = False
        #: GPU number format; the big Hindi/Bengali models use int8_float16 to fit a 6 GB card.
        self.cuda_compute_type = "float16"
        self.last_confidence: float | None = None
        self._dll_handles: list[object] = []
        self._model_lock = threading.Lock()
        self._transcribe_lock = threading.Lock()

    @property
    def active_device(self) -> str | None:
        """``cuda`` or ``cpu`` once the model is loaded; ``None`` before that."""
        return self._active_device

    def prewarm(self) -> int:
        """Load the model and run one silent decode so the first real turn is warm.

        CUDA kernels compile lazily; on this class of GPU the first decode costs
        over a second even after the weights are loaded. The synthetic audio is
        generated in memory and never touches the microphone. Returns just
        the model-load milliseconds, excluding the synthetic decode.
        """
        import tempfile

        import numpy as np
        import soundfile as sf

        with tempfile.TemporaryDirectory(prefix="bakshi-stt-warm-") as temporary:
            path = Path(temporary) / "warm.wav"
            t = np.linspace(0, 1.0, SAMPLE_RATE, endpoint=False, dtype=np.float32)
            tone = (0.05 * np.sin(2 * np.pi * 180.0 * t) * np.sin(2 * np.pi * 2.0 * t)).astype(np.float32)
            sf.write(path, tone, SAMPLE_RATE, subtype="PCM_16")
            # Use the real decode path, including auto-device fallback. Empty text is fine.
            _, load_ms = self._transcribe(path)
            return load_ms

    def transcribe(self, audio_path: Path) -> str:
        return self._transcribe(audio_path)[0]

    def release(self) -> None:
        """Free the model's memory (Grok hears now); it loads again on the next local decode."""
        with self._transcribe_lock, self._model_lock:
            self._model = None
        import gc

        gc.collect()

    def transcribe_as(self, audio_path: Path, language: str) -> str:
        """Recognise in ``language`` (en, hi, bn …) instead of the configured one."""
        return self._transcribe(audio_path, language=language)[0]

    def language_scores(self, audio_path: Path, allowed: tuple[str, ...]) -> dict[str, float]:
        """Whisper's probability for each of the ``allowed`` languages."""
        import numpy as np
        import soundfile as sf

        samples, rate = sf.read(str(audio_path), dtype="float32", always_2d=True)
        if rate != SAMPLE_RATE:  # Bakshi writes 16 kHz; anything else goes through Whisper's own decoder
            from faster_whisper import decode_audio

            audio = decode_audio(str(audio_path))
        else:
            audio = np.ascontiguousarray(samples.mean(axis=1))
        with self._transcribe_lock:
            model = self._load_model()
            _language, _probability, scores = model.detect_language(audio)  # type: ignore[attr-defined]
        found = dict(scores)
        return {code: float(found.get(code, 0.0)) for code in allowed}

    def _transcribe(self, audio_path: Path, language: str | None = None) -> tuple[str, int]:
        load_seconds = 0.0

        def load_and_decode() -> str:
            nonlocal load_seconds
            if self._model is not None:
                return self._infer(self._model, audio_path, language)
            started = time.perf_counter()
            try:
                model = self._load_model()
            finally:
                load_seconds += time.perf_counter() - started
            return self._infer(model, audio_path, language)

        # Wake recognition and an accepted clap can briefly overlap. Keep one
        # lazy model in memory and serialize inference instead of loading two
        # Whisper instances or invoking the same backend concurrently.
        with self._transcribe_lock:
            try:
                text = load_and_decode()
            except Exception as error:
                if self.device != "auto" or self._active_device != "cuda":
                    raise VoicePipelineError(
                        VoicePipelineStage.TRANSCRIPTION, "local speech recognition failed",
                    ) from error
                _LOGGER.warning("CUDA speech recognition failed; switching to CPU")
                self._gpu_unavailable = True
                self._model = None
                self._active_device = None
                try:
                    text = load_and_decode()
                except Exception as fallback_error:
                    raise VoicePipelineError(
                        VoicePipelineStage.TRANSCRIPTION, "local speech recognition failed",
                    ) from fallback_error
            return text, round(load_seconds * 1000)

    def _infer(self, model: object, audio_path: Path, language: str | None = None) -> str:
        options: dict[str, object] = {
            "language": language or self.language,
            "beam_size": self.beam_size,
            "vad_filter": False,
            "condition_on_previous_text": False,
        }
        if self.hotwords:
            options["hotwords"] = self.hotwords
        segments, _info = model.transcribe(str(audio_path), **options)  # type: ignore[attr-defined]
        segments = list(segments)
        weights = [max(0.01, getattr(segment, "end", 1.0) - getattr(segment, "start", 0.0)) for segment in segments]
        # How sure Whisper was, weighted by time (-9 when it heard nothing); the router reads it.
        self.last_confidence = (
            sum(getattr(segment, "avg_logprob", 0.0) * weight for segment, weight in zip(segments, weights)) / sum(weights)
            if segments else -9.0
        )
        accepted = []
        for segment in segments:
            # Reject weak short decodes over noise; never rewrite recognized words.
            if getattr(segment, "no_speech_prob", 0.0) > 0.75:
                continue
            if getattr(segment, "avg_logprob", 0.0) < -1.15:
                continue
            # Noise can come back as one letter many times ("कककककक", 2026-12-22): not speech.
            if REPEATED_LETTER.search(segment.text):
                continue
            accepted.append(segment.text.strip())
        return " ".join(accepted).strip()

    def _load_model(self) -> object:
        if self._model is not None:
            return self._model
        with self._model_lock:
            if self._model is not None:
                return self._model
            try:
                from faster_whisper import WhisperModel

                selected = "cpu"
                if self.device != "cpu" and not self._gpu_unavailable:
                    try:
                        self._prepare_cuda_runtime()
                        import ctranslate2
                        if ctranslate2.get_cuda_device_count() < 1:
                            raise RuntimeError("no CUDA device")
                        self._model = WhisperModel(
                            self.model_size, device="cuda", compute_type=self.cuda_compute_type,
                            download_root=str(self.model_root), local_files_only=True,
                        )
                        selected = "cuda"
                    except Exception:
                        if self.device == "cuda":
                            raise
                        self._gpu_unavailable = True
                        _LOGGER.warning("CUDA speech recognition unavailable; using CPU")
                if self._model is None:
                    self._model = WhisperModel(
                        self.model_size, device="cpu", compute_type="int8",
                        download_root=str(self.model_root), local_files_only=True,
                    )
                self._active_device = selected
                if self.on_device_selected is not None:
                    try:
                        self.on_device_selected(self.model_size, selected)
                    except Exception:
                        pass
                return self._model
            except Exception as error:
                raise VoicePipelineError(
                    VoicePipelineStage.TRANSCRIPTION,
                    "local faster-whisper model is unavailable",
                ) from error

    def _prepare_cuda_runtime(self) -> None:
        if sys.platform != "win32":
            return
        root = Path(sys.prefix) / "Lib" / "site-packages" / "nvidia"
        bins = [root / name / "bin" for name in ("cublas", "cudnn", "cuda_nvrtc")]
        if not all(path.is_dir() for path in bins):
            raise RuntimeError("NVIDIA CUDA runtime wheels are not installed")
        for path in bins:
            self._dll_handles.append(os.add_dll_directory(str(path)))
        os.environ["PATH"] = os.pathsep.join(map(str, bins)) + os.pathsep + os.environ.get("PATH", "")


class BengaliWhisperAdapter(FasterWhisperSmallAdapter):
    """A Whisper fine-tuned on Bengali only, with its author's decode settings.

    OmiKhan/bangla-asr-whisper-medium-ct2 (Apache-2.0, 1.5 GB, read from the
    local model folder only). Bengali error on the owner's clips 100% → 7%
    (median) where turbo is used today; useless for Hindi or English.
    """

    def __init__(self, *, model_root: Path, model_id: str, device: str = "cuda") -> None:
        if not is_model_repo_id(model_id):
            raise ValueError("Bengali model must be a Hugging Face id such as owner/name")
        super().__init__(model_root=model_root, model_size=model_id, device=device, language="bn", hotwords=None)

    def _infer(self, model: object, audio_path: Path, language: str | None = None) -> str:
        segments, _info = model.transcribe(  # type: ignore[attr-defined]
            str(audio_path), language="bn", task="transcribe", beam_size=self.beam_size, temperature=0.0,
            without_timestamps=True, condition_on_previous_text=False, vad_filter=False,
        )
        return " ".join(segment.text.strip() for segment in segments if not REPEATED_LETTER.search(segment.text)).strip()

    def _load_model(self) -> object:
        model = super()._load_model()
        # Bengali needs ~0.7 tokens a character; Whisper's default 448 cuts long turns (model card).
        model.max_length = 880  # type: ignore[attr-defined]
        return model


#: Use the Bengali model when Bengali scores at least this share of the top
#: language. Owner's clips: English and Hindi never above 0.05, Bengali 18/20 above.
BENGALI_SHARE = 0.2
#: When English scores highest, the turn is decoded in English first and goes to
#: the Bengali model only with a Bengali share of at least this AND a weak English
#: decode. Live, short English ("How are you?") was sent to the Bengali model and
#: came back as Bengali words (2026-12-19). Owner's clips: English decodes at
#: -0.73 or better; Bengali taken for English at -0.76 or worse, share 0.55-0.83.
ENGLISH_TOP_BENGALI_SHARE = 0.5
ENGLISH_CONFIDENT = -0.75
#: After Hindi was just spoken, a short Hindi turn often looks like English or Bengali
#: ("कैसे हो?" came back as "How are you?" and as Bengali letters, 2026-12-23).
#: Owner's clips: 19 of 20 English ones have a Hindi share below this.
RECENT_HINDI_SHARE = 0.3
RECENT_LANGUAGE_SECONDS = 180.0
#: With a fixed Hindi or Bengali, only unmistakable English is written as English.
CLEAR_ENGLISH_SCORE, CLEAR_ENGLISH_OTHER_SHARE = 0.6, 0.1
#: Whisper writes these over noise and unclear speech, and is very sure of itself.
#: Whisper writes this for noise and silence.
VIDEO_BOILERPLATE = re.compile(r"\bthanks? (?:you )?for watching\b|\bsubscribe\b.*\blike\b|\blike\b.*\bsubscribe\b", re.IGNORECASE)
# Hindi gets the same confidence-first check (reliability sprint P1-7: hi 0.80 /
# bn 0.17 went to the Bengali-only model). shortcut: the English bar is reused,
# not calibrated on Hindi clips; tune it from voice-timings routes (_lp) once
# a batch of Hindi turns is logged.


class LanguageRoutedStt:
    """V4: the fast model picks the language among the user's few; Hindi and
    Bengali go to a stronger model on the GPU.

    Whisper on "auto" chooses from ~100 languages and often takes Bengali for
    another one. Measured on the owner's 65 clips (2026-12-18): ``small`` spots
    Bengali well but can't write it; ``large-v3-turbo`` writes it well but
    almost never spots it. Bengali error 103% → 77% and 4.0 s → 1.1 s; English
    unchanged (+0.06 s for the language check). Without a GPU, or if the
    stronger model is missing or fails, everything stays on the fast model.

    v0.2.5: a Bengali-only model takes any turn where Bengali scores at least
    ``BENGALI_SHARE`` of the top language, so Bengali taken for English or
    Hindi is still caught. Bengali error 103% → 32%, mixed Bengali 78% → 44%.
    """

    def __init__(
        self, primary: FasterWhisperSmallAdapter, languages: tuple[str, ...],
        indic: FasterWhisperSmallAdapter | None = None,
        bengali: FasterWhisperSmallAdapter | None = None,
        choice: Callable[[], str] | None = None,
    ) -> None:
        if not languages:
            raise ValueError("at least one language is required")
        #: The owner's language choice ("auto", "en", "hi", "bn"), read every turn.
        self.choice = choice
        self._hindi_heard_at: float | None = None
        self.primary = primary
        self.languages = languages
        self.indic = indic
        self.bengali = bengali if "bn" in languages else None
        self.last_language: str | None = None
        #: A short label of the last routing decision for the turn summary (numbers only).
        self.last_route: str | None = None

    @property
    def active_device(self) -> str | None:
        return self.primary.active_device

    def prewarm(self) -> int:
        load_ms = self.primary.prewarm()
        if self.indic is not None:
            try:
                load_ms += self.indic.prewarm()
            except Exception:
                _LOGGER.warning("Hindi/Bengali speech model unavailable; using %s for every language", self.primary.model_size)
                self.indic = None
        if self.bengali is not None:
            try:
                load_ms += self.bengali.prewarm()
            except Exception:
                _LOGGER.warning("Bengali speech model unavailable (not in the model folder?); Bengali uses the other models")
                self.bengali = None
        return load_ms

    def transcribe(self, audio_path: Path) -> str:
        if self.primary.active_device == "cpu" and (self.indic is not None or self.bengali is not None):
            # The GPU failed (a browser video filled it, 2026-12-21): the big models are never used
            # on the CPU, so give their memory back instead of holding ~8 GB for nothing.
            self.indic = self.bengali = None
        chosen = self._chosen()
        if chosen is not None:
            return self._fixed(audio_path, chosen)
        text = self._routed(audio_path)
        # Indian-accented English is often taken for Hindi ("play Arijit Singh songs" came out
        # as Devanagari nonsense, owner 2026-12-21): a weak Hindi decode is checked against English.
        # shortcut: Hindi said unclearly may come back as English words; tune from the _en routes.
        if self.last_language == "hi" and "en" in self.languages:
            decoder = self.indic if (self.last_route or "").endswith("_dindic") else self.primary
            confidence = getattr(decoder, "last_confidence", None)
            if confidence is not None and confidence < ENGLISH_CONFIDENT:
                english = self.primary.transcribe_as(audio_path, "en")
                english_confidence = getattr(self.primary, "last_confidence", None)
                if english_confidence is not None and english_confidence > confidence and not VIDEO_BOILERPLATE.search(english):
                    self.last_language = "en"
                    self.last_route = (self.last_route or "") + "_en"
                    return english
        if self.last_language == "hi":
            self._hindi_heard_at = time.monotonic()
        elif self.last_language == "bn":
            self._hindi_heard_at = None
        return text

    def _chosen(self) -> str | None:
        try:
            choice = self.choice() if self.choice is not None else "auto"
        except Exception:
            return None
        return choice if choice in self.languages else None

    def _fixed(self, audio_path: Path, language: str) -> str:
        """The owner fixed one language: no guessing between Hindi and Bengali."""
        if language != "en":
            try:
                scores = self.primary.language_scores(audio_path, self.languages)
            except Exception:
                scores = {}
            english = scores.get("en", 0.0)
            if english >= CLEAR_ENGLISH_SCORE and scores.get(language, 0.0) < CLEAR_ENGLISH_OTHER_SHARE * english:
                language = "en"
        self.last_language, self.last_route = language, f"{language}_fixed"
        if self.primary.active_device == "cuda" and language != "en":
            for name in ("bengali", "indic") if language == "bn" else ("indic",):
                model = getattr(self, name)
                if model is None:
                    continue
                try:
                    text = model.transcribe(audio_path) if name == "bengali" else model.transcribe_as(audio_path, language)
                    self.last_route += f"_d{name}"
                    return text
                except Exception:
                    _LOGGER.warning("The %s speech model failed; using another model from now on", name)
                    setattr(self, name, None)
        self.last_route += "_dfast"
        return self.primary.transcribe_as(audio_path, language)

    def _routed(self, audio_path: Path) -> str:
        try:
            scores = self.primary.language_scores(audio_path, self.languages)
            language: str | None = max(self.languages, key=lambda code: scores.get(code, 0.0))
        except Exception:
            scores, language = {}, None  # the normal decode below reports real failures
        self.last_language = language
        self.last_route = None
        if language is None:
            return self.primary.transcribe(audio_path)
        top = max(scores.values(), default=0.0)
        share = scores.get("bn", 0.0) / top if top > 0 else 0.0
        self.last_route = f"{language}_bn{share:.2f}"
        if self._hindi_heard_at is not None and time.monotonic() - self._hindi_heard_at < RECENT_LANGUAGE_SECONDS:
            hindi = scores.get("hi", 0.0) / top if top > 0 else 0.0
            self.last_route += f"_hi{hindi:.2f}"
            if language == "hi" or (language == "en" and hindi >= RECENT_HINDI_SHARE):
                self.last_language = language = "hi"
                share = 0.0  # Hindi goes on: no Bengali model for this turn
        if self.bengali is not None and self.primary.active_device == "cuda" and share >= BENGALI_SHARE:
            if language == "en" or (language == "hi" and share < ENGLISH_TOP_BENGALI_SHARE):
                # English or Hindi first; the Bengali-only model only for a weak decode. A big
                # Bengali share under Hindi goes straight to Bengali (no extra decode, no delay).
                first_model, label = (self.primary, "fast") if language == "en" or self.indic is None else (self.indic, "indic")
                try:
                    first = first_model.transcribe_as(audio_path, language)
                except Exception:
                    if first_model is self.primary:
                        raise
                    _LOGGER.warning("Hindi/Bengali speech model failed; using %s from now on", self.primary.model_size)
                    self.indic, first_model, label = None, self.primary, "fast"
                    first = first_model.transcribe_as(audio_path, language)
                confidence = getattr(first_model, "last_confidence", None)
                self.last_route = f"{language}_bn{share:.2f}_lp{confidence if confidence is not None else 0:.2f}"
                confident = confidence is not None and confidence >= ENGLISH_CONFIDENT
                # Bengali is often taken for Hindi: Hindi is kept only when its decode is confident.
                keep = confident if language == "hi" else (share < ENGLISH_TOP_BENGALI_SHARE or confidence is None or confident)
                if keep:
                    self.last_route += f"_d{label}"
                    return first
            try:
                self.last_language = "bn"
                text = self.bengali.transcribe(audio_path)
                self.last_route += "_dbengali"
                return text
            except Exception:
                _LOGGER.warning("Bengali speech model failed; using the other models from now on")
                self.bengali = None
                self.last_language = language
        if language != "en" and self.indic is not None and self.primary.active_device == "cuda":
            try:
                text = self.indic.transcribe_as(audio_path, language)
                self.last_route += "_dindic"
                return text
            except Exception:
                _LOGGER.warning("Hindi/Bengali speech model failed; using %s from now on", self.primary.model_size)
                self.indic = None
        self.last_route += "_dfast"
        return self.primary.transcribe_as(audio_path, language)


def conversation_stt(
    primary: FasterWhisperSmallAdapter, settings: object, model_root: Path, choice: Callable[[], str] | None = None,
) -> object:
    """The recogniser for conversation turns: language-routed unless a language is forced or routing is off."""

    languages = tuple(getattr(settings, "stt_languages", ()) or ())
    if getattr(settings, "stt_language", None) or len(languages) < 2:
        return primary
    indic_model = getattr(settings, "stt_indic_model", None)
    indic = (
        FasterWhisperSmallAdapter(
            model_root=model_root, model_size=indic_model, device="cuda",  # never on the CPU: too slow
            hotwords=primary.hotwords, beam_size=primary.beam_size,
        )
        if indic_model and indic_model != primary.model_size and primary.device != "cpu" else None
    )
    bengali_model = getattr(settings, "stt_bengali_model", None)
    bengali = (
        BengaliWhisperAdapter(model_root=model_root, model_id=bengali_model)
        if bengali_model and primary.device != "cpu" else None
    )
    # With float16 the three models took 4.2 GB of a 6 GB laptop GPU; with the
    # browser on top the card filled up and each Bengali turn took 90-145 s
    # (2026-12-19). int8_float16: 2.65 GB, Bengali error unchanged (11%), 0.9 s.
    for big in (indic, bengali):
        if big is not None:
            big.cuda_compute_type = "int8_float16"
    return LanguageRoutedStt(primary, languages, indic, bengali, choice)


class KokoroMichaelAdapter:
    """Generate Michael locally and play the generated samples from memory."""

    def __init__(
        self,
        *,
        model_directory: Path,
        device: int | None = None,
        threads: int | None = None,
        speed: float = 1.0,
        gain: float = 1.8,
        playback_allowed: Callable[[], bool] | None = None,
        timing_reporter: Callable[[str, int], None] | None = None,
        output_idle_seconds: float = 45.0,
        speed_provider: Callable[[], float] | None = None,
        speaker_provider: Callable[[], int | str] | None = None,
        hindi_speaker_provider: Callable[[], str] | None = None,
        bengali_model_directory: Path | None = None,
        bengali_speaker_provider: Callable[[], int] | None = None,
    ) -> None:
        if not 0.5 <= gain <= 3.0:
            raise ValueError("TTS gain must be between 0.5 and 3.0")
        self.model_directory = model_directory.expanduser().resolve()
        #: Kokoro v1.0 multi-language (more voices, Hindi); v0.19 is English only.
        self.multilang = (self.model_directory / "lexicon-us-en.txt").exists()
        self._tts_hindi: object | None = None
        self._hindi_loading = False
        #: Optional Mimic 3 Bengali voice pack (Kokoro has no Bengali voice).
        self.bengali_model_directory = bengali_model_directory.expanduser().resolve() if bengali_model_directory else None
        self.bengali_speaker_provider = bengali_speaker_provider
        self._tts_bengali: object | None = None
        self._bengali_loading = False
        self.device = device
        self.threads = threads if threads is not None else default_tts_threads()
        self.speed = speed
        #: Live HUD tuning; read for every unit spoken.
        self.speed_provider = speed_provider
        #: Live HUD voice choice (a Kokoro speaker id); read for every unit spoken.
        self.speaker_provider = speaker_provider
        self.hindi_speaker_provider = hindi_speaker_provider
        self.gain = gain
        #: Synthesised "mm-hmm" sounds by (text, speaker, speed).
        self._backchannel_cache: dict[tuple[str, str, str], tuple[object, int]] = {}
        self._phrase_tts: object | None = None
        self._phrase_lock = threading.Lock()
        self.playback_allowed = playback_allowed
        self.timing_reporter = timing_reporter
        self.output_idle_seconds = output_idle_seconds
        #: Receives the RMS level of every block written to the speaker. The
        #: barge-in detector uses it as the reference for the expected echo.
        self.on_playback_level: Callable[[float], None] | None = None
        #: Asked before every block: below 1.0 while the barge-in detector checks for the user.
        self.playback_scale: Callable[[], float] | None = None
        #: Called before every block: may wait while the user is still talking.
        self.before_sound: Callable[[], None] | None = None
        self._last_scale = 1.0
        #: Receives Bakshi's own speaking level (0..1) for the HUD orb.
        self.on_speaker_meter: Callable[[float], None] | None = None
        self._tts: object | None = None
        self._load_lock = threading.Lock()
        # One speaker stream is reused across sentences and follow-up turns.
        # Opening a Bluetooth output costs seconds; doing it per sentence was a
        # large share of the audible delay.
        self._output_lock = threading.Lock()
        self._output_stream: object | None = None
        self._output_key: tuple[int, int] | None = None
        self._output_last_used = 0.0

    def prewarm(self) -> int:
        """Load the local model and synthesise one silent word, without opening a speaker.

        The first generate after loading can be far slower than later ones (a
        33 s outlier was seen on a cold, memory-tight start); paying it here
        keeps the owner's first reply fast. Nothing is played. Returns just
        the model-load milliseconds, excluding the synthetic generation.
        """
        import sherpa_onnx

        with self._load_lock:
            started = time.perf_counter()
            tts = self._load_tts(sherpa_onnx)
            load_ms = round((time.perf_counter() - started) * 1000)
            try:
                tts.generate("Ready.", self._generation_config(sherpa_onnx))  # type: ignore[attr-defined]
            except Exception:
                pass  # warming is best effort; a real turn reports real failures
            return load_ms

    def prepare_output(self) -> None:
        """Open (or re-validate) the speaker stream ahead of the first sentence."""
        import sherpa_onnx
        import sounddevice as sd

        with self._load_lock:
            tts = self._load_tts(sherpa_onnx)
        sample_rate = int(tts.sample_rate)  # type: ignore[attr-defined]
        self._acquire_output(sd, sample_rate)

    def release_output(self) -> None:
        """Close the reused speaker stream at the end of a conversation session."""
        with self._output_lock:
            self._close_output_locked()

    def _acquire_output(self, sounddevice: object, sample_rate: int) -> object:
        output_device = selected_output_device(sounddevice, self.device)
        key = (output_device, sample_rate)
        with self._output_lock:
            stream = self._output_stream
            stale = (
                stream is None
                or self._output_key != key
                or time.monotonic() - self._output_last_used > self.output_idle_seconds
            )
            if stale:
                self._close_output_locked()
                sounddevice.check_output_settings(  # type: ignore[attr-defined]
                    device=output_device, channels=1, samplerate=sample_rate,
                )
                block_size = max(1, round(sample_rate * 0.05))
                stream = sounddevice.OutputStream(  # type: ignore[attr-defined]
                    samplerate=sample_rate,
                    channels=1,
                    dtype="float32",
                    device=output_device,
                    blocksize=block_size,
                )
                stream.start()  # type: ignore[attr-defined]
                self._output_stream = stream
                self._output_key = key
            self._output_last_used = time.monotonic()
            return stream

    def _close_output_locked(self) -> None:
        stream, self._output_stream = self._output_stream, None
        self._output_key = None
        if stream is None:
            return
        for method in ("stop", "close"):
            try:
                getattr(stream, method)()
            except Exception:
                pass

    def current_speed(self) -> float:
        if self.speed_provider is None:
            return self.speed
        try:
            value = float(self.speed_provider())
        except Exception:
            return self.speed
        return value if 0.5 <= value <= 2.0 else self.speed

    def current_speaker(self) -> int:
        """Speaker id for the HUD's voice choice in the loaded model; Michael otherwise.

        The provider returns a voice name ("onyx"), resolved per model because
        Kokoro v1.0 uses different ids, or (older callers) a v0.19 speaker id.
        """
        voices = KOKORO_V1_VOICES if self.multilang else KOKORO_VOICES
        default = voices["michael"]
        if self.speaker_provider is None:
            return default
        try:
            value = self.speaker_provider()
        except Exception:
            return default
        if type(value) is str:
            return voices.get(value, default)
        if self.multilang:
            return default
        # Only Bakshi's own voices; anything else keeps Michael.
        return value if type(value) is int and value in BAKSHI_SPEAKER_IDS else MICHAEL_SPEAKER_ID

    def bengali_available(self) -> bool:
        """True when the Bengali voice pack's files are present."""
        directory = self.bengali_model_directory
        return directory is not None and all(
            (directory / name).exists() for name in (bengali_model_file(directory), "tokens.txt", "espeak-ng-data")
        )

    def language_for(self, text: str) -> str:
        """"bn" for Bengali letters (with the Bengali pack), "hi" for Devanagari (multi-language model), else "en"."""
        if _BENGALI_LETTER.search(text) and self.bengali_available():
            return "bn"
        return "hi" if self.multilang and _DEVANAGARI.search(text) else "en"

    def prepare_language(self, text: str) -> threading.Thread | None:
        """Start loading the Hindi or Bengali engine in the background when the question uses it.

        The reply will most likely be in the same language; loading (Hindi ~6 s,
        Bengali ~1 s) then overlaps with the model's thinking instead of
        delaying the first word.
        """
        language = self.language_for(text)
        if language == "bn":
            if self._tts_bengali is not None or self._bengali_loading:
                return None
            self._bengali_loading = True
        elif language == "hi":
            if self._tts_hindi is not None or self._hindi_loading:
                return None
            self._hindi_loading = True
        else:
            return None

        def load() -> None:
            try:
                import sherpa_onnx

                with self._load_lock:
                    if language == "bn":
                        self._load_tts_bengali(sherpa_onnx)
                    else:
                        self._load_tts_hindi(sherpa_onnx)
            except Exception:
                pass  # the reply loads it again (and reports a real failure) if needed
            finally:
                if language == "bn":
                    self._bengali_loading = False
                else:
                    self._hindi_loading = False

        worker = threading.Thread(target=load, name="BakshiLanguageVoiceLoad", daemon=True)
        worker.start()
        return worker

    def _generation_config(self, sherpa_onnx: object) -> object:
        generation = sherpa_onnx.GenerationConfig()  # type: ignore[attr-defined]
        generation.sid = self.current_speaker()
        generation.speed = self.current_speed()
        generation.silence_scale = 0.2
        return generation

    def speak_units(
        self,
        texts: Iterable[str],
        on_unit_start: Callable[[int], None] | None = None,
    ) -> None:
        """Speak several units back to back without a gap between them.

        A worker synthesises unit N+1 while unit N plays, so the listener no
        longer hears a pause while each next sentence is generated. Pulling
        ``texts`` (often a live model stream) also happens on the worker; its
        errors are re-raised here after the audio before them has played.
        ``on_unit_start(index)`` runs on this thread just before a unit's first
        sound and may raise to stop (cancel, voice off); queued audio is then
        dropped while the shared speaker stays open.
        """

        started = time.perf_counter()
        try:
            import sherpa_onnx
            import sounddevice as sd

            with self._load_lock:
                tts = self._load_tts(sherpa_onnx)
            generation = self._generation_config(sherpa_onnx)
            self._play_units_with_lookahead(
                sd, tts, texts, generation, started, on_unit_start,
                pick=lambda text: self._engine_for(sherpa_onnx, tts, generation, text),
            )
        except VoicePipelineError:
            raise
        except Exception as error:
            raise VoicePipelineError(
                VoicePipelineStage.TTS,
                "local Kokoro Michael generation or playback failed",
            ) from error

    def _play_units_with_lookahead(
        self,
        sounddevice: object,
        tts: object,
        texts: Iterable[str],
        generation: object,
        started: float,
        on_unit_start: Callable[[int], None] | None,
        pick: Callable[[str], tuple[object, object]] | None = None,
    ) -> None:
        import numpy as np

        self._require_playback_allowed()
        sample_rate = int(tts.sample_rate)  # type: ignore[attr-defined]
        block_size = max(1, round(sample_rate * 0.05))
        items: queue.Queue[tuple[str, object]] = queue.Queue()
        stop = threading.Event()
        # Synthesis time vs the audio it made, and speaker underflows: when synthesis is
        # slower than playback the voice "breaks"; these show it (reliability sprint P2-17).
        work = {"synthesis": 0.0, "audio": 0.0}

        def synthesise() -> None:
            try:
                for index, text in enumerate(texts):
                    if stop.is_set():
                        return
                    items.put(("unit", index))
                    produced = False
                    engine, unit_generation = pick(text) if pick is not None else (tts, generation)
                    # The Bengali voice runs at 22 050 Hz, Kokoro at 24 000 Hz: the
                    # shared speaker stream keeps one rate, so convert per unit.
                    unit_rate = int(getattr(engine, "sample_rate", sample_rate))

                    def converted(samples: object) -> object:
                        data = np.array(samples, dtype=np.float32, copy=True)
                        return resample_linear(np, data, unit_rate, sample_rate) if unit_rate != sample_rate else data

                    def callback(samples: object, _progress: float) -> int:
                        nonlocal produced
                        if stop.is_set():
                            return 0  # sherpa-onnx stops this unit promptly
                        produced = True
                        items.put(("audio", converted(samples)))
                        return 1

                    generating = time.perf_counter()
                    audio = engine.generate(text, unit_generation, callback)  # type: ignore[attr-defined]
                    work["synthesis"] += time.perf_counter() - generating
                    work["audio"] += len(getattr(audio, "samples", ())) / max(1, unit_rate)
                    if not produced and not stop.is_set():
                        # Keep playback working if a sherpa version omits callbacks.
                        items.put(("audio", converted(audio.samples)))
            except BaseException as error:  # forwarded and re-raised on the playing thread
                items.put(("error", error))
            finally:
                items.put(("done", None))

        worker = threading.Thread(target=synthesise, name="bakshi-tts-lookahead", daemon=True)
        first_write = True
        played_any = False
        underflows = 0
        stopped = False
        interrupted = False  # a stop requested by on_unit_start (cancel, voice off)
        deferred: BaseException | None = None
        with self._reused_output(sounddevice, sample_rate) as stream:
            worker.start()
            try:
                while True:
                    try:
                        kind, value = items.get(timeout=0.05)
                    except queue.Empty:
                        # Waiting on the model or synthesis: a cancel or voice-off still stops at once.
                        try:
                            self._require_playback_allowed()
                        except VoicePipelineError:
                            stopped = True
                            break
                        continue
                    if kind == "done":
                        break
                    if kind == "error":
                        deferred = value  # type: ignore[assignment]
                        break
                    if kind == "unit":
                        if on_unit_start is not None:
                            try:
                                on_unit_start(int(value))  # type: ignore[arg-type]
                            except BaseException as error:
                                deferred = error
                                interrupted = True
                                break
                        continue
                    data = value  # type: ignore[assignment]
                    if len(data) == 0:  # type: ignore[arg-type]
                        continue
                    peak = float(np.max(np.abs(data)))
                    if peak > 0:
                        data = data * min(self.gain, 0.9 / peak)
                    for offset in range(0, len(data), block_size):  # type: ignore[arg-type]
                        try:
                            self._require_sound_allowed()
                        except VoicePipelineError:
                            stopped = True
                            break
                        block = data[offset : offset + block_size]  # type: ignore[index]
                        block = self._audible_block(np, block)
                        # sounddevice returns True when the speaker ran dry before this block.
                        if stream.write(block.reshape(-1, 1)) is True:  # type: ignore[attr-defined]
                            underflows += 1
                        played_any = True
                        if first_write:
                            first_write = False
                            self._report_timing("tts_first_audio", started)
                    if stopped:
                        break
            finally:
                stop.set()
            if stopped or interrupted:
                self._drop_buffered_audio(stream)
        # The worker stops at its next callback; it never touches the speaker. After a
        # cancel it may still be waiting on the model: do not hold the turn for it.
        worker.join(timeout=0.15 if (stopped or interrupted) else 0.5)
        self._report_timing("tts_stream_total", started)
        self._report_value("tts_synthesis_ms", work["synthesis"] * 1000)
        self._report_value("tts_audio_ms", work["audio"] * 1000)
        self._report_value("tts_underflows", underflows)
        if deferred is not None:
            raise deferred
        if stopped:
            raise VoicePipelineError(
                VoicePipelineStage.TTS,
                "local playback stopped because the Windows session changed",
            )
        if not played_any:
            raise RuntimeError("Kokoro generated no audio")

    def _audible_block(self, np: object, block: object) -> object:
        """Report the block's level, then turn it down while the detector checks for the user."""

        self._report_playback_level(np, block)
        try:
            wanted = min(1.0, max(0.0, float(self.playback_scale()))) if self.playback_scale is not None else 1.0
        except Exception:
            wanted = 1.0  # a detector problem must never silence the reply
        before, self._last_scale = self._last_scale, wanted
        if wanted == before == 1.0:
            return block
        return block * np.linspace(before, wanted, len(block), dtype=np.float32)  # type: ignore[attr-defined]  # no click

    def play_backchannel(self, text: str) -> float:
        """Start a short, soft listening sound ("mm-hmm") without waiting; returns its length in seconds.

        Played while the user is still talking, so it is quieter than replies
        and cached after the first time (no synthesis delay mid-sentence).
        """
        if self.premium_voice() is not None:
            return 0.0  # a local "mm-hmm" would sound like a second person next to the paid voice
        import numpy as np
        import sherpa_onnx
        import sounddevice as sd

        self._require_playback_allowed()
        language = self.language_for(text)
        if (language == "hi" and self._tts_hindi is None) or (language == "bn" and self._tts_bengali is None):
            # Loading a voice takes 1-6 s; never mid-sentence. Load it for next time, skip this sound.
            self.prepare_language(text)
            return 0.0
        with self._load_lock:
            tts = self._load_tts(sherpa_onnx)
        engine, generation = self._engine_for(sherpa_onnx, tts, self._generation_config(sherpa_onnx), text)
        key = (text, str(getattr(generation, "sid", "")), str(getattr(generation, "speed", "")))
        cache = self._backchannel_cache
        if key not in cache:
            audio = engine.generate(text, generation, lambda _samples, _progress: 1)  # type: ignore[attr-defined]
            samples = np.asarray(audio.samples, dtype=np.float32)
            peak = float(np.max(np.abs(samples))) if len(samples) else 0.0
            if peak <= 0:
                return 0.0
            cache[key] = (samples * min(self.gain * 0.6, 0.55 / peak), int(audio.sample_rate))
        samples, rate = cache[key]
        output_device = selected_output_device(sd, self.device)

        def play() -> None:
            try:
                with sd.OutputStream(samplerate=rate, channels=1, dtype="float32", device=output_device) as stream:
                    stream.write(samples.reshape(-1, 1))  # type: ignore[attr-defined]
            except Exception:
                pass  # a listening sound is optional

        threading.Thread(target=play, name="BakshiBackchannel", daemon=True).start()
        return len(samples) / rate  # type: ignore[arg-type]

    def cache_phrases(self, texts: Iterable[str], *, wait_while: Callable[[], bool] | None = None) -> None:
        """Synthesise fixed phrases (thinking fillers) ahead of time; see speak_cached.

        ``wait_while`` (a voice turn is running) pauses the work between phrases, so
        caching never takes CPU from a reply being prepared (reliability sprint P2-17).
        """
        import numpy as np
        import sherpa_onnx

        for text in texts:
            while wait_while is not None and wait_while():
                time.sleep(0.2)
            self._cached_phrase(sherpa_onnx, np, text)

    def cache_backchannels(self, texts: Iterable[str], *, wait_while: Callable[[], bool] | None = None) -> None:
        """Make the English "mm-hmm" sounds ahead of time: synthesising one mid-sentence
        stalled the microphone loop (reliability sprint P1-13). Same key and level as
        play_backchannel; built on the phrase engine, never the reply's."""
        import numpy as np
        import sherpa_onnx

        generation = self._generation_config(sherpa_onnx)
        for text in texts:
            while wait_while is not None and wait_while():
                time.sleep(0.2)
            key = (text, str(getattr(generation, "sid", "")), str(getattr(generation, "speed", "")))
            if key in self._backchannel_cache or self.language_for(text) != "en":
                continue
            with self._phrase_lock:
                if self._phrase_tts is None:
                    self._phrase_tts = self._build_tts(sherpa_onnx, "en")
                audio = self._phrase_tts.generate(text, generation)  # type: ignore[attr-defined]
            samples = np.asarray(audio.samples, dtype=np.float32)  # type: ignore[attr-defined]
            peak = float(np.max(np.abs(samples))) if len(samples) else 0.0  # type: ignore[attr-defined]
            if peak > 0:
                self._backchannel_cache.setdefault(key, (samples * min(self.gain * 0.6, 0.55 / peak), int(audio.sample_rate)))

    def speak_cached(self, text: str) -> None:
        """Speak a fixed phrase from the cache: no synthesis wait, and no CPU taken
        from the reply being prepared meanwhile (fillers took ~1 s each, 2026-12-19)."""
        if self.premium_voice() is not None:
            self.speak(text)  # the cache holds the local voice; a paid voice must sound the same throughout
            return
        try:
            import numpy as np
            import sherpa_onnx
            import sounddevice as sd

            self._require_playback_allowed()
            samples, rate = self._cached_phrase(sherpa_onnx, np, text)
            block_size = max(1, round(rate * 0.05))
            with self._reused_output(sd, rate) as stream:
                for start in range(0, len(samples), block_size):  # type: ignore[arg-type]
                    self._require_playback_allowed()
                    block = samples[start : start + block_size]  # type: ignore[index]
                    block = self._audible_block(np, block)
                    stream.write(block.reshape(-1, 1))
        except VoicePipelineError:
            raise
        except Exception as error:
            raise VoicePipelineError(VoicePipelineStage.TTS, "cached phrase playback failed") from error

    def _cached_phrase(self, sherpa_onnx: object, np: object, text: str) -> tuple[object, int]:
        generation = self._generation_config(sherpa_onnx)
        key = ("phrase:" + text, str(getattr(generation, "sid", "")), str(getattr(generation, "speed", "")))
        cache = self._backchannel_cache
        if key in cache:
            return cache[key]
        if self.language_for(text) != "en":
            with self._load_lock:
                tts = self._load_tts(sherpa_onnx)
            engine, generation = self._engine_for(sherpa_onnx, tts, generation, text)
            audio = engine.generate(text, generation)  # type: ignore[attr-defined]
        else:
            # Its own engine, so caching in the background never shares one with a reply.
            with self._phrase_lock:
                if self._phrase_tts is None:
                    self._phrase_tts = self._build_tts(sherpa_onnx, "en")
                audio = self._phrase_tts.generate(text, generation)  # type: ignore[attr-defined]
        if key not in cache:
            samples = np.asarray(audio.samples, dtype=np.float32)  # type: ignore[attr-defined]
            peak = float(np.max(np.abs(samples))) if len(samples) else 0.0  # type: ignore[attr-defined]
            if peak <= 0:
                raise RuntimeError("Kokoro generated no audio")
            cache[key] = (samples * min(self.gain, 0.9 / peak), int(audio.sample_rate))
        return cache[key]

    def speak(self, text: str) -> None:
        started = time.perf_counter()
        try:
            import sherpa_onnx
            import sounddevice as sd

            with self._load_lock:
                tts = self._load_tts(sherpa_onnx)
            tts, generation = self._engine_for(sherpa_onnx, tts, self._generation_config(sherpa_onnx), text)
            self._stream_generated_audio(sd, tts, text, generation, started)
        except VoicePipelineError:
            raise
        except Exception as error:
            raise VoicePipelineError(
                VoicePipelineStage.TTS,
                "local Kokoro Michael generation or playback failed",
            ) from error

    def _stream_generated_audio(
        self, sounddevice: object, tts: object, text: str,
        generation: object, started: float,
    ) -> None:
        """Play each Kokoro callback chunk instead of waiting for the full reply."""
        import numpy as np

        self._require_playback_allowed()
        sample_rate = int(tts.sample_rate)  # type: ignore[attr-defined]
        block_size = max(1, round(sample_rate * 0.05))
        first_write = True
        stopped = False

        with self._reused_output(sounddevice, sample_rate) as stream:
            def play_chunk(samples: object, _progress: float) -> int:
                nonlocal first_write, stopped
                try:
                    self._require_playback_allowed()
                except VoicePipelineError:
                    stopped = True
                    # Returning 0 asks sherpa-onnx to stop further synthesis promptly.
                    return 0
                data = np.asarray(samples, dtype=np.float32)
                if len(data) == 0:
                    return 1  # sherpa-onnx continues generation on a nonzero result.
                peak = float(np.max(np.abs(data)))
                if peak > 0:
                    data = data * min(self.gain, 0.9 / peak)
                for offset in range(0, len(data), block_size):
                    try:
                        self._require_sound_allowed()
                    except VoicePipelineError:
                        stopped = True
                        return 0
                    block = data[offset : offset + block_size]
                    block = self._audible_block(np, block)
                    stream.write(block.reshape(-1, 1))
                    if first_write:
                        first_write = False
                        self._report_timing("tts_first_audio", started)
                return 1

            audio = tts.generate(text, generation, play_chunk)  # type: ignore[attr-defined]
            if first_write and not stopped:
                # Keep playback working if a future sherpa version omits callbacks.
                if play_chunk(audio.samples, 1.0) == 0:
                    stopped = True
            if stopped:
                self._drop_buffered_audio(stream)
        self._report_timing("tts_stream_total", started)
        if stopped:
            raise VoicePipelineError(
                VoicePipelineStage.TTS,
                "local playback stopped because the Windows session changed",
            )
        if first_write:
            raise RuntimeError("Kokoro generated no audio")

    def _drop_buffered_audio(self, stream: object) -> None:
        """After a cancel, discard audio already queued so Bakshi goes quiet at once.

        ``abort`` drops the driver's pending buffers (``stop`` would play them
        out). The stream is restarted so the next reply does not pay the cost
        of reopening a Bluetooth device; if that fails it is simply reopened.
        """

        try:
            stream.abort()  # type: ignore[attr-defined]
            stream.start()  # type: ignore[attr-defined]
        except Exception:
            with self._output_lock:
                if self._output_stream is stream:
                    self._close_output_locked()

    @contextmanager
    def _reused_output(self, sounddevice: object, sample_rate: int) -> Iterator[object]:
        """Yield the shared speaker stream; drop it on write failure so the next reply reopens."""
        stream = self._acquire_output(sounddevice, sample_rate)
        try:
            yield stream
        except Exception:
            with self._output_lock:
                if self._output_stream is stream:
                    self._close_output_locked()
            raise
        else:
            with self._output_lock:
                self._output_last_used = time.monotonic()

    def _play_samples(
        self,
        sounddevice: object,
        samples: object,
        sample_rate: int,
        *,
        on_first_write: Callable[[], None] | None = None,
    ) -> None:
        import numpy as np

        self._require_playback_allowed()
        output_device = selected_output_device(sounddevice, self.device)
        sounddevice.check_output_settings(  # type: ignore[attr-defined]
            device=output_device, channels=1, samplerate=sample_rate,
        )
        samples = np.asarray(samples, dtype=np.float32)
        peak = float(np.max(np.abs(samples))) if len(samples) else 0.0
        if peak > 0:
            samples = samples * min(self.gain, 0.9 / peak)
        block_size = max(1, round(sample_rate * 0.05))
        with sounddevice.OutputStream(  # type: ignore[attr-defined]
            samplerate=sample_rate,
            channels=1,
            dtype="float32",
            device=output_device,
            blocksize=block_size,
        ) as stream:
            for start in range(0, len(samples), block_size):  # type: ignore[arg-type]
                self._require_playback_allowed()
                stream.write(samples[start : start + block_size].reshape(-1, 1))  # type: ignore[index]
                if start == 0 and on_first_write is not None:
                    on_first_write()

    def _report_timing(self, stage: str, started: float) -> None:
        if self.timing_reporter is None:
            return
        try:
            self.timing_reporter(stage, round((time.perf_counter() - started) * 1000))
        except Exception:
            pass

    def _report_value(self, stage: str, value: float) -> None:
        """A number for the timing log that is not a duration since ``started``."""
        if self.timing_reporter is None:
            return
        try:
            self.timing_reporter(stage, round(value))
        except Exception:
            pass

    def _report_playback_level(self, numpy_module: object, block: object) -> None:
        listener = self.on_playback_level
        meter = self.on_speaker_meter
        if (listener is None and meter is None) or len(block) == 0:  # type: ignore[arg-type]
            return
        try:
            rms = float(numpy_module.sqrt(numpy_module.mean(block * block)))  # type: ignore[attr-defined, operator]
        except Exception:
            return
        for callback, value in ((listener, rms), (meter, min(1.0, rms / SPEAKER_METER_FULL_RMS))):
            if callback is None:
                continue
            try:
                callback(value)
            except Exception:
                pass  # Level reporting must never interrupt playback.

    def _require_sound_allowed(self) -> None:
        if self.before_sound is not None:
            self.before_sound()
        self._require_playback_allowed()

    def _require_playback_allowed(self) -> None:
        if self.playback_allowed is None:
            return
        if not self.playback_allowed():
            raise VoicePipelineError(
                VoicePipelineStage.TTS,
                "local playback stopped because the Windows session changed",
            )

    def _load_tts(self, sherpa_onnx: object) -> object:
        if self._tts is not None:
            return self._tts
        self._tts = self._build_tts(sherpa_onnx, "en")
        return self._tts

    def _load_tts_hindi(self, sherpa_onnx: object) -> object:
        """Second instance of the multi-language model with Hindi rules, loaded on first use."""
        if self._tts_hindi is None:
            self._tts_hindi = self._build_tts(sherpa_onnx, "hi")
        return self._tts_hindi

    def _load_tts_bengali(self, sherpa_onnx: object) -> object:
        """The Bengali VITS voice (Piper or Mimic 3 pack), loaded on first use (~1 s)."""
        if self._tts_bengali is None:
            directory = self.bengali_model_directory
            if directory is None or not self.bengali_available():
                raise VoicePipelineError(VoicePipelineStage.TTS, "Bengali voice pack is unavailable")
            config = sherpa_onnx.OfflineTtsConfig(  # type: ignore[attr-defined]
                model=sherpa_onnx.OfflineTtsModelConfig(  # type: ignore[attr-defined]
                    vits=sherpa_onnx.OfflineTtsVitsModelConfig(  # type: ignore[attr-defined]
                        model=str(directory / bengali_model_file(directory)),
                        tokens=str(directory / "tokens.txt"),
                        data_dir=str(directory / "espeak-ng-data"),
                    ),
                    provider="cpu",
                    debug=False,
                    num_threads=self.threads,
                ),
                max_num_sentences=1,
            )
            if not config.validate():
                raise VoicePipelineError(VoicePipelineStage.TTS, "Bengali voice configuration is invalid")
            self._tts_bengali = sherpa_onnx.OfflineTts(config)  # type: ignore[attr-defined]
        return self._tts_bengali

    def current_bengali_speaker(self) -> int:
        if self.bengali_speaker_provider is None:
            return 0
        try:
            value = int(self.bengali_speaker_provider())
        except Exception:
            return 0
        return value if 0 <= value < 16 else 0

    def premium_voice(self) -> str | None:
        """The paid voice chosen in the HUD (Grok or Fish), or None for Bakshi's local voices."""
        if self.speaker_provider is None:
            return None
        try:
            value = self.speaker_provider()
        except Exception:
            return None
        return value if type(value) is str and value in PREMIUM_VOICE_IDS else None

    def _engine_for(self, sherpa_onnx: object, tts: object, generation: object, text: str) -> tuple[object, object]:
        """The local engine for the text's language, or the paid voice with that engine as its fallback."""
        engine, unit_generation = self._local_engine_for(sherpa_onnx, tts, generation, text)
        voice = self.premium_voice()
        if voice is None:
            return engine, unit_generation
        return PremiumSpeechEngine(voice, (engine, unit_generation), resample_linear), unit_generation

    def _local_engine_for(self, sherpa_onnx: object, tts: object, generation: object, text: str) -> tuple[object, object]:
        """English engine and voice, the Hindi ones for Devanagari, or the Bengali voice for Bengali text."""
        language = self.language_for(text)
        if language == "bn":
            with self._load_lock:
                bengali = self._load_tts_bengali(sherpa_onnx)
            bengali_generation = sherpa_onnx.GenerationConfig()  # type: ignore[attr-defined]
            bengali_generation.sid = self.current_bengali_speaker()
            bengali_generation.speed = getattr(generation, "speed", 1.0)
            bengali_generation.silence_scale = getattr(generation, "silence_scale", 0.2)
            return bengali, bengali_generation
        if language != "hi":
            return tts, generation
        with self._load_lock:
            hindi = self._load_tts_hindi(sherpa_onnx)
        hindi_generation = sherpa_onnx.GenerationConfig()  # type: ignore[attr-defined]
        hindi_generation.sid = HINDI_SPEAKER_ID
        if self.hindi_speaker_provider is not None:
            try:
                hindi_generation.sid = KOKORO_HINDI_VOICES.get(self.hindi_speaker_provider(), HINDI_SPEAKER_ID)
            except Exception:
                pass  # Keep Omega on a bad or temporarily unreadable preference.
        hindi_generation.speed = getattr(generation, "speed", 1.0)
        hindi_generation.silence_scale = getattr(generation, "silence_scale", 0.2)
        return hindi, hindi_generation

    def _build_tts(self, sherpa_onnx: object, language: str) -> object:
        required = (
            self.model_directory / "model.onnx",
            self.model_directory / "voices.bin",
            self.model_directory / "tokens.txt",
            self.model_directory / "espeak-ng-data",
        )
        missing = [str(path) for path in required if not path.exists()]
        if missing:
            raise VoicePipelineError(
                VoicePipelineStage.TTS,
                f"Kokoro model assets are unavailable: {', '.join(missing)}",
            )
        kokoro = sherpa_onnx.OfflineTtsKokoroModelConfig(
            model=str(required[0]),
            voices=str(required[1]),
            tokens=str(required[2]),
            data_dir=str(required[3]),
        )
        if self.multilang:
            # v1.0: English uses its lexicon; other languages use espeak rules.
            if language == "en":
                kokoro.lexicon = str(self.model_directory / "lexicon-us-en.txt")
                kokoro.lang = "en-us"
            else:
                kokoro.lang = language
        config = sherpa_onnx.OfflineTtsConfig(
            model=sherpa_onnx.OfflineTtsModelConfig(
                kokoro=kokoro,
                provider="cpu",
                debug=False,
                num_threads=self.threads,
            ),
            max_num_sentences=1,
        )
        if not config.validate():
            raise VoicePipelineError(
                VoicePipelineStage.TTS,
                "Kokoro Michael configuration is invalid",
            )
        return sherpa_onnx.OfflineTts(config)
