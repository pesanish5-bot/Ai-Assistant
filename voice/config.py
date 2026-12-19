"""One validated source of truth for every voice setting.

Each setting is read from the environment once, at host start, and checked
against its supported range. A typo fails loudly at launch instead of
surfacing later as a confusing audio problem in the middle of a turn.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Mapping


SUPPORTED_STT_MODELS = ("base", "small", "medium", "large-v3-turbo", "distil-large-v3")
BARGE_IN_MODES = ("auto", "on", "off")


class VoiceConfigError(ValueError):
    """A voice setting is missing, malformed, or outside its supported range."""


def _text(environ: Mapping[str, str], name: str, default: str) -> str:
    return (environ.get(name) or default).strip()


def _integer(environ: Mapping[str, str], name: str, default: int, low: int, high: int) -> int:
    raw = (environ.get(name) or "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError as error:
        raise VoiceConfigError(f"{name} must be an integer from {low} to {high}") from error
    if not low <= value <= high:
        raise VoiceConfigError(f"{name} must be an integer from {low} to {high}")
    return value


def _number(environ: Mapping[str, str], name: str, default: float, low: float, high: float) -> float:
    raw = (environ.get(name) or "").strip()
    if not raw:
        return default
    try:
        value = float(raw)
    except ValueError as error:
        raise VoiceConfigError(f"{name} must be a number from {low} to {high}") from error
    if not low <= value <= high:
        raise VoiceConfigError(f"{name} must be a number from {low} to {high}")
    return value


def _choice(environ: Mapping[str, str], name: str, default: str, choices: tuple[str, ...]) -> str:
    value = _text(environ, name, default).lower()
    if value not in choices:
        raise VoiceConfigError(f"{name} must be one of: {', '.join(choices)}")
    return value


def _device(environ: Mapping[str, str], name: str) -> int | None:
    raw = (environ.get(name) or "").strip()
    if not raw:
        return None
    try:
        value = int(raw)
    except ValueError as error:
        raise VoiceConfigError(f"{name} must be a sounddevice index (see: python -m voice.doctor)") from error
    if value < 0:
        raise VoiceConfigError(f"{name} must be a non-negative sounddevice index")
    return value


def is_model_repo_id(name: str) -> bool:
    """``owner/name`` as on Hugging Face (read from the local model folder only)."""
    owner, slash, repo = name.partition("/")
    return bool(slash and owner and repo and "/" not in repo and all(
        part.replace("-", "").replace("_", "").replace(".", "").isalnum() for part in (owner, repo)))


@dataclass(frozen=True, slots=True)
class VoiceSettings:
    # Speech recognition
    stt_model: str = "small"
    stt_device: str = "auto"
    #: ``None`` lets Whisper detect the language per utterance (multilingual use).
    stt_language: str | None = None
    stt_beam_size: int = 5
    #: Comma-separated words Whisper should prefer, e.g. project and product names.
    stt_hotwords: str = "Bakshi"
    #: With no forced language, pick only among these (V4); empty = any language.
    stt_languages: tuple[str, ...] = ("en", "hi", "bn")
    #: Stronger model for non-English turns, on the GPU only (V4); None = off.
    stt_indic_model: str | None = "large-v3-turbo"
    #: Bengali-only model (local folder, GPU only) for turns that sound Bengali; None = off.
    stt_bengali_model: str | None = "OmiKhan/bangla-asr-whisper-medium-ct2"

    # Endpointing
    vad_threshold: float = 0.45
    end_silence_ms: int = 800  # was 1100; live median 3.6 s needed ~0.3 s back (2026-11-27)
    wake_silence_ms: int = 600
    #: Start recognising after this much silence, while the end wait runs (0 = off).
    early_stt_ms: int = 300
    #: When the early text sounds unfinished ("and…", "मतलब…"), keep listening
    #: until this much silence (ms) before answering (0 = off, V2).
    hold_ms: int = 2500  # 2.0 s: 5/17 unfinished clips cut, 2.5 s: 3/17, no extra wait on finished ones (2026-12-18)
    #: Say a short filler when no answer text is ready after this many ms (0 = off).
    filler_ms: int = 2000
    #: While the user talks this long (ms), answer short pauses with "mm-hmm" (0 = off).
    backchannel_after_ms: int = 6000
    #: Longest single turn the user can speak before Bakshi answers.
    max_utterance_seconds: float = 45.0

    # Conversation flow
    follow_up_turns: int = 3
    follow_up_timeout_seconds: float = 30.0
    #: Keep listening after every answer (no wake word) until "bye" or silence.
    conversation_mode: bool = True

    # Speech output
    tts_gain: float = 1.8
    #: Bengali voice pack: auto (best present), piper or mimic3 (V5).
    tts_bengali_pack: str = "auto"
    tts_speed: float = 1.0

    # Interruption while Bakshi is speaking
    barge_in: str = "auto"
    barge_in_margin: float = 2.2
    barge_in_hold_ms: int = 260

    # Devices; ``None`` follows the Windows default so Bluetooth switches are seen.
    microphone_device: int | None = None
    speaker_device: int | None = None

    debug: bool = False

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> "VoiceSettings":
        env = os.environ if environ is None else environ
        model = _text(env, "BAKSHI_VOICE_STT_MODEL", "small").lower()
        if model == "turbo":
            model = "large-v3-turbo"
        if model not in SUPPORTED_STT_MODELS:
            raise VoiceConfigError(
                "BAKSHI_VOICE_STT_MODEL must be one of: " + ", ".join(SUPPORTED_STT_MODELS)
            )
        language = _text(env, "BAKSHI_VOICE_STT_LANGUAGE", "").lower() or None
        if language in {"auto", "detect"}:
            language = None
        if language is not None and not (2 <= len(language) <= 3 and language.isalpha()):
            raise VoiceConfigError("BAKSHI_VOICE_STT_LANGUAGE must be a language code such as en or hi")
        hotwords = ", ".join(
            word for word in (part.strip() for part in _text(env, "BAKSHI_VOICE_STT_HOTWORDS", "Bakshi").split(","))
            if word
        )[:400]
        languages = _text(env, "BAKSHI_VOICE_STT_LANGUAGES", "en,hi,bn").lower()
        stt_languages = () if languages in {"", "auto", "any"} else tuple(
            dict.fromkeys(part.strip() for part in languages.split(",") if part.strip())
        )
        if any(not (2 <= len(code) <= 3 and code.isalpha()) for code in stt_languages):
            raise VoiceConfigError("BAKSHI_VOICE_STT_LANGUAGES must be language codes such as en,hi,bn, or auto")
        indic_model = _text(env, "BAKSHI_VOICE_STT_INDIC_MODEL", "large-v3-turbo").lower()
        if indic_model == "turbo":
            indic_model = "large-v3-turbo"
        if indic_model in {"", "off", "none"}:
            indic_model = ""
        elif indic_model not in SUPPORTED_STT_MODELS:
            raise VoiceConfigError("BAKSHI_VOICE_STT_INDIC_MODEL must be off or one of: " + ", ".join(SUPPORTED_STT_MODELS))
        bengali_model = _text(env, "BAKSHI_VOICE_STT_BENGALI_MODEL", "OmiKhan/bangla-asr-whisper-medium-ct2")
        if bengali_model.lower() in {"", "off", "none"}:
            bengali_model = ""
        elif not is_model_repo_id(bengali_model):
            raise VoiceConfigError("BAKSHI_VOICE_STT_BENGALI_MODEL must be off or a model id such as owner/name")
        bengali_pack = _text(env, "BAKSHI_VOICE_BENGALI_VOICE_PACK", "auto").lower()
        if bengali_pack not in {"auto", "piper", "mimic3"}:
            raise VoiceConfigError("BAKSHI_VOICE_BENGALI_VOICE_PACK must be auto, piper or mimic3")
        return cls(
            stt_model=model,
            stt_languages=stt_languages,
            stt_bengali_model=bengali_model or None,
            stt_indic_model=indic_model or None,
            stt_device=_choice(env, "BAKSHI_VOICE_STT_DEVICE", "auto", ("auto", "cpu", "cuda")),
            stt_language=language,
            stt_beam_size=_integer(env, "BAKSHI_VOICE_STT_BEAM", 5, 1, 10),
            stt_hotwords=hotwords or "Bakshi",
            vad_threshold=_number(env, "BAKSHI_VOICE_VAD_THRESHOLD", 0.45, 0.2, 0.9),
            end_silence_ms=_integer(env, "BAKSHI_VOICE_END_SILENCE_MS", 800, 500, 2000),
            wake_silence_ms=_integer(env, "BAKSHI_VOICE_WAKE_SILENCE_MS", 600, 500, 2000),
            early_stt_ms=_integer(env, "BAKSHI_VOICE_EARLY_STT_MS", 300, 0, 600),
            hold_ms=_integer(env, "BAKSHI_VOICE_HOLD_MS", 2500, 0, 3000),
            filler_ms=_integer(env, "BAKSHI_VOICE_FILLER_MS", 2000, 0, 5000),
            backchannel_after_ms=_integer(env, "BAKSHI_VOICE_BACKCHANNEL_MS", 6000, 0, 30000),
            max_utterance_seconds=_number(env, "BAKSHI_VOICE_MAX_UTTERANCE_S", 45.0, 10.0, 60.0),
            follow_up_turns=_integer(env, "BAKSHI_VOICE_FOLLOW_UP_TURNS", 3, 0, 5),
            follow_up_timeout_seconds=_number(env, "BAKSHI_VOICE_FOLLOW_UP_TIMEOUT_S", 30.0, 3.0, 60.0),
            conversation_mode=_text(env, "BAKSHI_VOICE_CONVERSATION_MODE", "1").lower() not in {"0", "false", "off", "no"},
            tts_gain=_number(env, "BAKSHI_VOICE_TTS_GAIN", 1.8, 0.5, 3.0),
            tts_bengali_pack=bengali_pack,
            tts_speed=_number(env, "BAKSHI_VOICE_TTS_SPEED", 1.0, 0.7, 1.4),
            barge_in=_choice(env, "BAKSHI_VOICE_BARGE_IN", "auto", BARGE_IN_MODES),
            barge_in_margin=_number(env, "BAKSHI_VOICE_BARGE_IN_MARGIN", 2.2, 1.3, 6.0),
            barge_in_hold_ms=_integer(env, "BAKSHI_VOICE_BARGE_IN_HOLD_MS", 260, 120, 800),
            microphone_device=_device(env, "BAKSHI_VOICE_MIC_DEVICE"),
            speaker_device=_device(env, "BAKSHI_VOICE_SPEAKER_DEVICE"),
            debug=_text(env, "BAKSHI_DEBUG", "0").lower() in {"1", "true", "on", "yes"},
        )

    def describe(self) -> dict[str, object]:
        """Settings safe to print or expose in diagnostics (there are no secrets here)."""

        return {
            "sttModel": self.stt_model,
            "sttDevice": self.stt_device,
            "sttLanguage": self.stt_language or "auto",
            "sttBeamSize": self.stt_beam_size,
            "sttLanguages": ",".join(self.stt_languages) or "auto",
            "sttIndicModel": self.stt_indic_model or "off",
            "sttBengaliModel": self.stt_bengali_model or "off",
            "vadThreshold": self.vad_threshold,
            "endSilenceMs": self.end_silence_ms,
            "wakeSilenceMs": self.wake_silence_ms,
            "earlySttMs": self.early_stt_ms,
            "holdMs": self.hold_ms,
            "fillerMs": self.filler_ms,
            "backchannelMs": self.backchannel_after_ms,
            "maxUtteranceSeconds": self.max_utterance_seconds,
            "followUpTurns": self.follow_up_turns,
            "followUpTimeoutSeconds": self.follow_up_timeout_seconds,
            "conversationMode": self.conversation_mode,
            "ttsGain": self.tts_gain,
            "ttsBengaliPack": self.tts_bengali_pack,
            "ttsSpeed": self.tts_speed,
            "bargeIn": self.barge_in,
            "microphoneDevice": self.microphone_device,
            "speakerDevice": self.speaker_device,
        }
