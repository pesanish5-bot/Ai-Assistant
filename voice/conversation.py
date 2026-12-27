"""One-turn local conversational voice pipeline for the existing Bakshi core.

This module intentionally has no authentication entry point. It accepts one
ordinary conversational utterance, sends only its parsed text to the existing
loopback Bakshi HTTP API, and speaks the returned human response locally.
"""

from __future__ import annotations

import itertools
import os
import re
import tempfile
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import Callable, Iterator, Protocol

from .adapters import (
    LocalHudEventAdapter,
    LocalBakshiHttpAdapter,
    SpeechToTextAdapter,
    TextToSpeechAdapter,
    BakshiCoreAdapter,
)
from .barge_in import BargeInDetector, BargeInMonitor, BargeInPolicy, is_stop_phrase, looks_like_echo
from .config import VoiceSettings
from .early_transcript import EarlyTranscriber
from .turn_end import classify as classify_turn_end
from .interaction import EventName, InteractionEvent, TtsPlaybackGate
from .approval_follower import ApprovalFollower
from .speech_text import (
    for_speech,
    idle_ticks,
    iter_speakable_units,
    speakable_language_text,
    speakable_language_units,
    without_board,
)

from .phrases import THINKING_PHRASES, PhrasePicker, is_goodbye, is_small_talk, is_stop_listening

#: Said when the answer is slow (tool turns); never part of the answer. Varied
#: every time (``PhrasePicker``) so it sounds like a person, not a recording.
FILLER_PHRASES = THINKING_PHRASES
FILLER_TEXT = FILLER_PHRASES[0]
#: Small talk waits this long (not the usual ~2 s) before a thinking line.
SMALL_TALK_FILLER_SECONDS = 4.5
#: A stream pause this long lets the first unit's complete words be spoken.
STREAM_IDLE_SECONDS = 0.25
#: About 20 seconds of speech (~29 characters a second). Longer replies stay on screen:
#: a 1,356-character list was read out for 47 s until the owner stopped it (2026-12-19).
#: How often a wait for the brain or speech checks for Cancel (target: free within 250 ms).
CANCEL_POLL_SECONDS = 0.05
#: A ready answer waits at most this long for the user to finish; a TV never finishes.
USER_FINISH_SECONDS = 8.0
#: How often in a row words heard while thinking may replace the question being answered.
MAX_LATE_IN_A_ROW = 3
SPOKEN_REPLY_CHARACTERS = 1200
#: Said at the cap. "Go on" really goes on: the core is told how much was heard.
SAY_GO_ON = "There is more. Say go on, and I will tell you the rest."


def capped_units(units: Iterator[str], limit: int = SPOKEN_REPLY_CHARACTERS) -> Iterator[str]:
    """Pass phrases through until ``limit`` characters, then let the reply finish unspoken."""
    said = 0
    for unit in units:
        # Stop before a phrase that would cross the cap (one long phrase let 800 through).
        if said and said + len(unit) > limit:
            for _ in units:
                pass  # drain, so the core's reply completes and is shown in full
            yield SAY_GO_ON
            return
        said += len(unit)
        yield unit


def capped_text(text: str, limit: int = SPOKEN_REPLY_CHARACTERS) -> str:
    """The same cap for a reply spoken in one piece, without its board: cut at the last sentence that fits."""
    text = "".join(without_board(iter([text]))).strip()
    if len(text) <= limit:
        return text
    cut = max(text.rfind(mark, 0, limit) for mark in (". ", "! ", "? ", "। ", "\n"))
    head = text[: cut + 1] if cut > limit // 3 else text[:limit].rsplit(" ", 1)[0]
    return f"{head.strip()} {SAY_GO_ON}"
from .tuning import VoiceTuningFile
from .state import VoiceState, VoiceStateMachine
from .thinking_listener import ThinkingListener
from .turn_control import TurnControl, TurnLatencySession, language_label, voice_interrupt_path
from .windows_activation import MicrophoneUnavailableError
from .windows_activation import ConversationStoppedError, ListeningPipelineError
from .write_approval import (
    LocalWriteConfirmAdapter,
    PendingWriteApproval,
    is_voice_write_approval,
)


class EventSink(Protocol):
    """Structural event sink implemented by ``LocalHudEventAdapter``."""

    def publish(self, event: InteractionEvent) -> None: ...


class UtteranceCapture(Protocol):
    """Capture one locally endpointed utterance into ``destination``."""

    def capture(self, destination: Path, *, timeout_seconds: float | None = None) -> None: ...


class ConversationMode(StrEnum):
    """Conversational activation modes; authentication is deliberately absent."""

    DIRECT = "direct"
    WAKE_WORD = "wake_word"
    DOUBLE_CLAP = "double_clap"


class VoicePipelineStage(StrEnum):
    EVENTS = "events"
    CAPTURE = "capture"
    TRANSCRIPTION = "transcription"
    CORE = "core"
    TTS = "tts"


class VoicePipelineError(ListeningPipelineError):
    """A non-microphone failure with an explicit pipeline stage."""

    def __init__(self, stage: VoicePipelineStage, message: str) -> None:
        super().__init__(message)
        self.stage = stage


class VoiceConversationStoppedError(VoicePipelineError, ConversationStoppedError):
    """Voice was switched off, Quiet Mode turned on or Windows locked mid-turn."""

    def __init__(self, message: str = "conversation is no longer allowed") -> None:
        super().__init__(VoicePipelineStage.CAPTURE, message)


class VoiceMicrophoneError(MicrophoneUnavailableError):
    """Microphone open/read/endpoint failure, distinct from model/core errors."""


class UtteranceTimeoutError(VoiceMicrophoneError):
    """No completed speech segment arrived before the local capture timeout."""


class UnclearSpeechError(VoicePipelineError):
    """Captured audio was too short or too quiet to recognize; the user should repeat."""

    def __init__(self, message: str = "speech was unclear; please repeat") -> None:
        super().__init__(VoicePipelineStage.CAPTURE, message)


class VoiceCancelledError(VoicePipelineError):
    """User or session cancelled generation, synthesis, or playback mid-turn."""

    def __init__(self, message: str = "voice turn cancelled", *, spoken: str = "") -> None:
        super().__init__(VoicePipelineStage.TTS, message)
        self.spoken = spoken


@dataclass(frozen=True, slots=True)
class VoiceTurnResult:
    mode: ConversationMode
    transcript: str
    command: str | None
    response: str | None
    accepted: bool
    cancelled: bool = False
    #: The user spoke over the reply; the next capture continues from that audio.
    barge_in: bool = False
    #: The reply asked for a Windows-dialog approval; its answer is spoken after Yes,
    #: so no follow-up listening (which would hold the voice and talk over it).
    awaiting_approval: bool = False
    #: "Stop listening": the session ends here; the words never reached the brain.
    ends_session: bool = False


def _edit_distance(left: str, right: str) -> int:
    previous = list(range(len(right) + 1))
    for i, a in enumerate(left, start=1):
        current = [i]
        for j, b in enumerate(right, start=1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a != b)))
        previous = current
    return previous[-1]


# Greetings that commonly precede the wake word ("Hey Bakshi", "Hello Bakshi",
# Hindi "अरे बख्शी", Bengali "এই বকশী").
_GREETINGS = frozenset({
    "hey", "hi", "hello", "ok", "okay", "yo", "hay", "hai", "heya", "hiya", "arey", "arre",
    "हे", "अरे", "ओ", "हाय", "हेलो", "हैलो", "এই", "ওহে", "হ্যালো", "হাই",
})
# "Hey" as recognizers write it before the name ("Em Bakshi", "Head Bakshi", "है बक्षी", "यह बक्षी";
# seen on test clips with Hindi voices, 2026-12-23).
_MISHEARD_HEY = frozenset({
    "em", "head", "here", "hell", "hei", "eh",
    "है", "हैं", "भी", "ही", "रे", "यह", "ये", "ए", "के", "में", "रेज",
})
# Hesitations that may come first in a captured clip ("Uh, hey Bakshi").
_LEADING_FILLERS = _GREETINGS | _MISHEARD_HEY | frozenset({"uh", "um", "erm", "so", "oh", "a", "ah", "and"})
# The name in Hindi and Bengali script, as Whisper writes it when it hears
# Hindi or Bengali. Matched exactly; edit distance is only used for Latin text.
_SCRIPT_NAMES = frozenset({"बख्शी", "बक्शी", "बख़्शी", "बकशी", "बक्षी", "বকশী", "বখশী", "বক্সী", "বকসী", "বক্সি"})
# The same name with the vowel, "kh" and "sh" the recognizer happened to pick (बाख्शी, बाक्षी, বাকশি).
_SCRIPT_NAME = re.compile(r"^(?:ब{1,2}ा?[कख]़?्?[शषस]ी|ব{1,2}া?[কখ]্?[শষস][ীি])$")
# "Hey" and the name written as one word ("Hibakshi", "हैबाक्षी").
_JOINED_NAME = re.compile(r"^(?:(?:h[aeiy]{1,2}|re)bakshi|(?:हे|है|भे|ऐ|वें|रे)ब{1,2}ा?[कख]़?्?[शषस]ी)$")
# Real words close to the wake word. Alone they never wake Bakshi ("Baxi
# boilers", "buckshee"); directly after a greeting ("Hey Baxi") they are
# accepted, because that is how recognizers most often mishear "Hey Bakshi".
_WAKE_LOOKALIKES = frozenset({"baxi", "buxi", "buckshee", "baksheesh", "bakshish"})
# Common names and words within two edits of "Bakshi" that must never wake it
# ("Sakshi, come here", "Lakshmi Puja", "Rakhi is on Monday").
_WAKE_WORD_DENYLIST = _WAKE_LOOKALIKES | frozenset({
    "bakshi's", "sakshi", "lakshmi", "lakshi", "laxmi", "rakhi", "rakshi", "rakshit", "bakri",
    "kashi", "pakshi", "bakery", "backs", "basic", "bashir", "akshi", "akshay", "makhni",
})
_WORD = re.compile(r"[A-Za-z'\u0900-\u0963\u0966-\u097F\u0980-\u09FF]+")
_MAX_LEADING_WORDS = 3


@dataclass(frozen=True, slots=True)
class WakeWordParser:
    """Recognize a leading wake word, tolerating close recognizer misspellings.

    Whisper sometimes writes "Bakshi" as "Bakhshi", "Bukshi", "Baksi" or
    "Bakshy". A first token within two edits and about the same length is
    accepted; a longer word that merely begins with the wake word (for example
    "Bakshish") is not. Hindi/Bengali spellings (बख्शी, বকশী) match exactly.
    """

    wake_word: str = "Bakshi"
    max_edits: int = 2

    def __post_init__(self) -> None:
        if not self.wake_word.strip():
            raise ValueError("wake_word is required")
        if self.max_edits < 0:
            raise ValueError("max_edits must not be negative")

    def is_wake_token(self, token: str) -> bool:
        candidate = token.strip().strip("'").casefold()
        target = self.wake_word.casefold()
        if not candidate:
            return False
        if candidate == target or candidate in _SCRIPT_NAMES or _SCRIPT_NAME.match(candidate):
            return True
        if target == "bakshi" and _JOINED_NAME.match(candidate):
            return True
        if not candidate.isascii():
            return False
        if candidate in _WAKE_WORD_DENYLIST:
            return False
        if abs(len(candidate) - len(target)) > 1:
            return False
        return _edit_distance(candidate, target) <= self.max_edits

    def nearest_edits(self, transcript: str) -> int | None:
        """Smallest edit distance from the wake word among the first few words.

        A privacy-safe number for logs: it tells a near miss ("Bakshy" = 1)
        apart from unrelated speech without recording what was said.
        """
        target = self.wake_word.casefold()
        words = [match.group(0).strip("'").casefold() for match in _WORD.finditer(transcript)]
        candidates = [word for word in words[: _MAX_LEADING_WORDS + 1] if word]
        # Also try adjacent pairs, as recognizers split the word ("bak shi").
        candidates += [a + b for a, b in zip(candidates, candidates[1:])]
        if not candidates:
            return None
        if any(word in _SCRIPT_NAMES for word in candidates):
            return 0
        return min(_edit_distance(word, target) for word in candidates)

    def _split(self, transcript: str) -> tuple[str, str, bool] | None:
        """Find the wake word near the start; return (wake word, following command, greeted)."""
        text = transcript.strip()
        words = list(_WORD.finditer(text))
        # The recognizer knows the name as a hint and repeats it over unclear sound: nobody said it.
        if len(words) >= 3 and len({word.group(0).casefold() for word in words}) == 1:
            return None
        for index, word in enumerate(words[: _MAX_LEADING_WORDS + 1]):
            before = [item.group(0).strip("'").casefold() for item in words[:index]]
            # Everything before the wake word must be greetings/hesitations, so
            # "I told my friend about Bakshi" never wakes it.
            if any(token not in _LEADING_FILLERS for token in before):
                return None
            token = word.group(0)
            end = word.end()
            matched = self.is_wake_token(token)
            if not matched and before and before[-1] in _GREETINGS:
                matched = token.strip("'").casefold() in _WAKE_LOOKALIKES
            if not matched and index + 1 < len(words):
                # A recognizer may split the word: "Bak Shi", "Buk she".
                following = words[index + 1]
                gap = text[end:following.start()]
                joined = token + following.group(0)
                if gap.isspace() and len(token) <= 3 and not self.is_wake_token(following.group(0)) and self.is_wake_token(joined) and joined.casefold() not in _WAKE_LOOKALIKES:
                    matched, token, end = True, joined, following.end()
            if matched:
                command = re.sub(r"^[\s,.:;!?।-]+", "", text[end:]).strip()
                return token, command, any(item in _GREETINGS for item in before)
        return None

    def parse(self, transcript: str, *, required: bool) -> str | None:
        text = transcript.strip()
        if not text:
            return None
        split = self._split(text)
        if split is not None:
            command = split[1]
            if not command and split[2] and not required:
                # Mid-conversation "Hello Bakshi" is a greeting, not a bare wake word.
                return text
            if command and all(
                self.is_wake_token(piece)
                for piece in re.split(r"[\s,.:;!?।-]+", command)
                if piece
            ):
                return None  # Repeated wake words are not a user command.
            return command or None
        return None if required else text

    def detected(self, transcript: str) -> bool:
        return self._split(transcript) is not None


class LocalConversationalVoicePipeline:
    """Capture, transcribe, execute, and speak exactly one normal voice turn."""

    def __init__(
        self,
        *,
        capture: UtteranceCapture,
        stt: SpeechToTextAdapter,
        core: BakshiCoreAdapter,
        tts: TextToSpeechAdapter,
        events: EventSink,
        tts_gate: TtsPlaybackGate,
        wake_word: WakeWordParser | None = None,
        conversation_allowed: Callable[[], bool] | None = None,
        clock: Callable[[], float] = time.time,
        timing_reporter: Callable[[str, int], None] | None = None,
        write_confirm: LocalWriteConfirmAdapter | None = None,
        speaker_verified: Callable[[], bool] | None = None,
        turn_control: TurnControl | None = None,
        barge_in: BargeInPolicy | None = None,
        barge_in_monitor: Callable[[Callable[[], None]], BargeInMonitor] | None = None,
        state_machine: VoiceStateMachine | None = None,
        idle_state: Callable[[], VoiceState] | None = None,
    ) -> None:
        self.capture = capture
        self.stt = stt
        self.core = core
        self.tts = tts
        self.events = events
        self.tts_gate = tts_gate
        self.wake_word = wake_word or WakeWordParser()
        self.conversation_allowed = conversation_allowed
        self.clock = clock
        self.timing_reporter = timing_reporter
        self.write_confirm = write_confirm
        # Authentication is per live session. A persistent environment flag is
        # not proof of who spoke this approval, so voice writes fail closed
        # until a real session-bound verifier is injected.
        self.speaker_verified = speaker_verified or (lambda: False)
        self.turn_control = turn_control or TurnControl()
        self._pending_write: PendingWriteApproval | None = None
        self._turn_lock = threading.Lock()
        self._latency: TurnLatencySession | None = None
        self.barge_in = barge_in
        self._barge_in_monitor = barge_in_monitor
        #: A triggered monitor still holding the microphone for the next capture.
        self._handoff: BargeInMonitor | None = None
        #: Text of the reply being spoken, used to recognize Bakshi's own echo.
        self._speaking_text = ""
        self._after_barge_in = False
        #: A second recorder for the time Bakshi thinks; None = the microphone stays closed then.
        self.thinking_capture: object | None = None
        self._thinking: ThinkingListener | None = None
        #: What the user said while Bakshi was thinking: the next request, already recognised.
        self._late_words: str | None = None
        self._late_in_a_row = 0
        self.state_machine = state_machine
        self.idle_state = idle_state
        #: Speaks the answer after a Windows-dialog approval of a voice request.
        self.approval_follower: ApprovalFollower | None = None
        #: Seconds without answer text before a short filler is spoken (0 = never).
        self.filler_after_seconds = 0.0
        #: True while the filler plays, so its audio never counts as the answer's.
        self._filler_playing = False
        #: A different "let me think" line each time, never the same twice in a row.
        self.filler_phrases = PhrasePicker(FILLER_PHRASES)
        #: Recognises the capture's early snapshots during the end-of-speech wait.
        self._early = (
            EarlyTranscriber(self.stt.transcribe)
            if getattr(capture, "supports_early_transcript", False) else None
        )
        #: Latest early text checked for an unfinished sentence (only its script is used).
        self.last_heard_text = ""

    def request_cancel(self) -> None:
        """Stop in-flight model consumption, synthesis, and queued playback."""

        self.turn_control.request_cancel()

    def run_once(
        self,
        mode: ConversationMode = ConversationMode.DIRECT,
        *,
        capture_timeout_seconds: float | None = None,
        echo_of: str | None = None,
    ) -> VoiceTurnResult:
        """Run one turn; the temporary WAV is removed before the core is called.

        ``echo_of`` is Bakshi's previous reply: a transcript that is really that
        reply heard back from the speakers is not answered (no talking to itself).
        """

        if not self._turn_lock.acquire(blocking=False):
            raise VoicePipelineError(VoicePipelineStage.CAPTURE, "a voice turn is already active")
        try:
            self._begin_turn_observability()
            self._after_barge_in = False
            self._require_conversation_allowed()
            try:
                transcript = self._capture_and_transcribe(capture_timeout_seconds)
            except UtteranceTimeoutError:
                if mode is ConversationMode.DIRECT:
                    raise  # Silence ends a follow-up; do not talk into an empty room.
                self._require_conversation_allowed()
                with self._tts_state():
                    self.tts.speak("I didn't catch that. Please say Bakshi and try again.")
                return VoiceTurnResult(mode, "", None, None, False)
            except VoicePipelineError as error:
                if mode is ConversationMode.DIRECT or error.stage not in {
                    VoicePipelineStage.CAPTURE, VoicePipelineStage.TRANSCRIPTION,
                }:
                    raise
                self._require_conversation_allowed()
                with self._tts_state():
                    self.tts.speak("I had trouble hearing that. Please try again.")
                return VoiceTurnResult(mode, "", None, None, False)
            # A one-word answer counts as echo again while a voice approval waits: an
            # echoed "yes" must never reach the approval path.
            if echo_of and looks_like_echo(transcript, echo_of, allow_short_answers=self._pending_write is None):
                return VoiceTurnResult(mode, transcript, None, None, False)
            return self._execute_transcript(mode, transcript)
        except UtteranceTimeoutError:
            raise  # Silence is an ordinary end of a follow-up window, not a fault.
        except ConversationStoppedError:
            raise  # Voice off / Quiet / lock: the session ends without an error state.
        except (VoicePipelineError, MicrophoneUnavailableError) as error:
            self._set_state(VoiceState.ERROR, type(error).__name__)
            raise
        finally:
            self._latency = None
            self._turn_lock.release()

    def run_preheard(self, transcript: str, *, speech_ended_at: float | None = None) -> VoiceTurnResult:
        """Use speech already recognized with the wake word, without recording it twice.

        ``speech_ended_at`` (wall clock) is when the user stopped speaking, so this
        turn's answer time is measured like every other turn's.
        """

        if not self._turn_lock.acquire(blocking=False):
            raise VoicePipelineError(VoicePipelineStage.CAPTURE, "a voice turn is already active")
        try:
            self._begin_turn_observability()
            self._require_conversation_allowed()
            if self._latency is not None:
                if speech_ended_at is not None:
                    ago = (time.time() - speech_ended_at) * 1000
                    self._latency.mark_ago("last_user_speech", ago)
                    self._latency.mark_ago("end_of_turn", ago)
                else:
                    self._latency.mark("end_of_turn")
                self._latency.mark("final_transcript")
            self._after_barge_in = False
            self._discard_handoff()
            return self._execute_transcript(ConversationMode.WAKE_WORD, transcript)
        except ConversationStoppedError:
            raise
        except (VoicePipelineError, MicrophoneUnavailableError) as error:
            self._set_state(VoiceState.ERROR, type(error).__name__)
            raise
        finally:
            self._latency = None
            self._turn_lock.release()

    def turn_active(self) -> bool:
        """A voice turn (or a spoken notification) holds the pipeline right now."""
        return self._turn_lock.locked()

    def _begin_turn_observability(self) -> None:
        self.turn_control.begin_turn()
        self._latency = TurnLatencySession(self.timing_reporter)

    def speak_notification(self, text: str) -> bool:
        """Speak local scheduled text between turns, using reply mute/cancel gates."""
        if not self._turn_lock.acquire(blocking=False):
            return False
        try:
            self.turn_control.begin_turn()
            self._require_conversation_allowed()
            # No recording for unsolicited alerts; STOP/Esc still works.
            with self._tts_state(monitor_barge_in=False):
                self.tts.speak(for_speech(speakable_language_text(capped_text(text), bengali_voice=self._bengali_voice())))
            return not self.turn_control.is_cancelled()
        finally:
            self.settle()
            self._turn_lock.release()

    # -- explicit state -------------------------------------------------

    def _set_state(self, state: VoiceState, reason: str = "") -> None:
        if self.state_machine is not None:
            self.state_machine.to(state, reason)

    def settle(self) -> None:
        """Return to the resting state once a conversation session has ended."""

        self._discard_handoff()
        if self.state_machine is None:
            return
        target = VoiceState.IDLE
        if self.idle_state is not None:
            try:
                target = self.idle_state()
            except Exception:
                target = VoiceState.IDLE
        self.state_machine.to(target, "session_ended")

    # -- barge-in -------------------------------------------------------

    def _start_barge_in(self) -> BargeInMonitor | None:
        policy = self.barge_in
        if policy is None or not policy.enabled or self._barge_in_monitor is None:
            return None
        # Without the playback level there is no echo reference, so no safe detection.
        if not hasattr(self.tts, "on_playback_level"):
            return None
        self._discard_handoff()
        try:
            monitor = self._barge_in_monitor(self._on_barge_in)
            monitor.detector.margin = policy.margin
            self.tts.on_playback_level = monitor.note_playback  # type: ignore[attr-defined]
            self.tts.playback_scale = getattr(monitor, "playback_scale", None)  # type: ignore[attr-defined]
            monitor.start()
        except Exception:
            return None
        return monitor

    def _on_barge_in(self) -> None:
        self._barge_in_at = time.perf_counter()
        self.turn_control.request_cancel()
        self._emit_marker("barge_in_detected")

    def _finish_barge_in(self, monitor: BargeInMonitor | None) -> None:
        if monitor is None:
            return
        try:
            self.tts.on_playback_level = None  # type: ignore[attr-defined]
            self.tts.playback_scale = None  # type: ignore[attr-defined]
        except Exception:
            pass
        if monitor.triggered:
            # V8: how long Bakshi kept talking after hearing the user (playback has stopped here).
            detected_at = getattr(self, "_barge_in_at", None)
            if detected_at is not None and self.timing_reporter is not None:
                self._barge_in_at = None
                try:
                    self.timing_reporter("barge_in_stop", round((time.perf_counter() - detected_at) * 1000))
                except Exception:
                    pass
            # Keep the microphone open: the user is mid-sentence.
            self._handoff = monitor
            return
        monitor.close()
        if monitor.failure:
            self._emit_marker(f"barge_in_monitor_failure_{monitor.failure}")

    def _discard_handoff(self) -> None:
        self._late_words = None
        handoff, self._handoff = self._handoff, None
        if handoff is not None:
            handoff.close()

    # -- listening while thinking ---------------------------------------

    def _listen_while_thinking(self, command: str, tool_turn: threading.Event) -> None:
        if self.thinking_capture is None:
            return

        def on_words(text: str) -> bool:
            from .local_conversation_audio import VIDEO_BOILERPLATE

            stop = is_stop_phrase(text)
            if VIDEO_BOILERPLATE.search(text) or (is_small_talk(text) and not stop):
                return False  # noise, or "okay" / "thanks" to himself: the answer goes on
            if not stop and self._late_in_a_row >= MAX_LATE_IN_A_ROW:
                return False  # a TV or a song in the room must not hold the answer back for ever
            self._late_in_a_row += 1
            # One question in two parts. After a tool started, only the new words: the first
            # part must not be carried out twice (the brain still has it in the conversation).
            alone = stop or is_goodbye(text) or is_stop_listening(text) or tool_turn.is_set()
            self._late_words = text if alone else f"{command} {text}"
            self._emit_marker("heard_while_thinking")
            self.turn_control.request_cancel()
            return True

        self._thinking = ThinkingListener(
            self.thinking_capture, self.stt.transcribe, on_words, allowed=self.conversation_allowed,
        )
        self._thinking.start()

    def _stop_thinking_listener(self) -> None:
        listener, self._thinking = self._thinking, None
        if listener is not None:
            listener.close()

    def wait_for_the_user(self) -> None:
        """Just before the first sound of an answer: never start talking over the user."""

        listener = self._thinking
        if listener is None or self._filler_playing:
            return
        deadline = time.monotonic() + USER_FINISH_SECONDS
        while listener.speaking and not self.turn_control.is_cancelled() and time.monotonic() < deadline:
            if self.conversation_allowed is not None and not self.conversation_allowed():
                break
            time.sleep(CANCEL_POLL_SECONDS)
        self._stop_thinking_listener()

    def _emit_marker(self, name: str) -> None:
        if self.timing_reporter is None:
            return
        try:
            self.timing_reporter(name, 0)
        except Exception:
            pass

    def _hear_interruption(self, handoff: BargeInMonitor, audio_path: Path) -> str | None:
        """Transcribe what the user said while interrupting.

        Returns the transcript, or ``None`` when the trigger was false (silence,
        noise, or Bakshi's own voice), in which case the caller listens normally.
        """

        genuine = False
        try:
            capture_from = getattr(self.capture, "capture_from", None)
            if not callable(capture_from):
                return None
            with self._state(EventName.VOICE_LISTENING, "microphone"):
                try:
                    capture_from(handoff, audio_path, timeout_seconds=3.0)
                except (MicrophoneUnavailableError, VoicePipelineError):
                    return None
            handoff.close()
            with self._state(EventName.VOICE_TRANSCRIBING, "stt"):
                try:
                    text = self.stt.transcribe(audio_path)
                except Exception:
                    return None
            text = text.strip() if isinstance(text, str) else ""
            if not text or looks_like_echo(text, self._speaking_text):
                return None
            genuine = True
            if self._latency is not None:
                self._latency.mark("end_of_turn")
                self._latency.mark("final_transcript")
            return text
        finally:
            handoff.close()
            if not genuine:
                try:
                    audio_path.unlink(missing_ok=True)
                except OSError:
                    pass
            policy = self.barge_in
            if policy is not None:
                was_enabled = policy.enabled
                policy.record(genuine=genuine)
                self._emit_marker("barge_in_genuine" if genuine else "barge_in_false_trigger")
                if was_enabled and not policy.enabled:
                    self._emit_marker("barge_in_auto_disabled")

    def _execute_transcript(self, mode: ConversationMode, transcript: str) -> VoiceTurnResult:
        command = self.wake_word.parse(
            transcript,
            required=mode is ConversationMode.WAKE_WORD,
        )
        if command is None:
            if not transcript:
                with self._tts_state():
                    self.tts.speak("I couldn't hear that clearly. Please try again.")
            return VoiceTurnResult(mode, transcript, None, None, False)

        if is_stop_listening(command):
            self._emit_marker("stop_listening")
            self._require_conversation_allowed()
            with self._tts_state():
                self.tts.speak("Okay, I've stopped listening.")
            return VoiceTurnResult(mode, transcript, command, None, False, ends_session=True)

        if is_stop_phrase(command):
            try:
                self._publish(InteractionEvent(
                    EventName.VOICE_CANCELLED, self.clock(), "voice", {"reason": "pc_plan_stop"},
                ))
            except VoicePipelineError:
                pass
            if self._after_barge_in:
                # "Stop" while Bakshi was talking means be quiet, not a new question.
                return VoiceTurnResult(mode, transcript, command, None, True)

        # Revalidate immediately before ordinary text reaches the shared core.
        self._require_conversation_allowed()
        self._raise_if_cancelled()
        # A real new request: never speak an older approval's answer over it. (A
        # follow-up window that ends in silence never gets here, so it does not cancel.)
        if self.approval_follower is not None:
            self.approval_follower.cancel()
        # A Hindi question: load the Hindi voice while the model thinks.
        if self._latency is not None:
            self._latency.note("lang", language_label(command))
            self._latency.note("after_barge_in", "yes" if self._after_barge_in else "no")
            route = getattr(self.stt, "last_route", None)
            if route:
                self._latency.note("route", route)
        prepare_language = getattr(self.tts, "prepare_language", None)
        if callable(prepare_language):
            try:
                prepare_language(command)
            except Exception:
                pass
        try:
            if self._pending_write is not None and is_voice_write_approval(command):
                response = self._resolve_pending_write_approval(command)
                return VoiceTurnResult(mode, transcript, command, response, True)
            if hasattr(self.core, "execute_stream") and self._pending_write is None:
                response = self._speak_streamed_reply(command)
            else:
                response = self._speak_blocking_reply(command)
            awaiting = self._follow_pending_approval()
            if self._latency is not None:
                self._latency.mark("completion")
            return VoiceTurnResult(
                mode, transcript, command, response, True, barge_in=self._handoff is not None,
                awaiting_approval=awaiting,
            )
        except VoiceCancelledError as error:
            self._publish_cancelled()
            if self._latency is not None:
                self._latency.mark("cancellation")
            spoken = error.spoken.strip() or None
            # Tell the core on the next request how much of this reply was heard,
            # so its history does not claim the whole answer reached the user.
            note_interrupted = getattr(self.core, "note_interrupted", None)
            if callable(note_interrupted):
                note_interrupted(spoken or "")
            return VoiceTurnResult(
                mode, transcript, command, spoken, True,
                cancelled=True, barge_in=self._handoff is not None or self._late_words is not None,
            )

    def _follow_pending_approval(self) -> bool:
        """If this reply asked for a Windows-dialog approval, speak its answer after Yes."""
        follower = self.approval_follower
        take = getattr(self.core, "take_last_pending", None)
        streamed = take() if callable(take) else None
        pending = streamed or self._pending_write
        if follower is None or pending is None:
            return False
        try:
            # The approval prompt itself is never stored as an answer; anything newer is.
            follower.follow(pending.challenge_id, since_ms=int(time.time() * 1000) - 500)
        except Exception:
            return False  # following is a convenience; the HUD still shows the answer
        return True

    def _resolve_pending_write_approval(self, command: str) -> str:
        pending = self._pending_write
        if pending is None:
            raise VoicePipelineError(VoicePipelineStage.CORE, "no pending write approval")
        if pending.risk != "reversible_write":
            with self._tts_state():
                spoken = "Voice approval cannot authorize consequential writes. Use the Windows dialog."
                self.tts.speak(spoken)
            return spoken
        if not self.speaker_verified():
            with self._tts_state():
                spoken = "Speaker verification is required before I can approve that write."
                self.tts.speak(spoken)
            return spoken
        confirm = self.write_confirm
        if confirm is None:
            try:
                confirm = LocalWriteConfirmAdapter()
            except Exception as error:
                raise VoicePipelineError(
                    VoicePipelineStage.CORE,
                    "trusted write confirmation channel is unavailable",
                ) from error
        try:
            confirm.approve(pending.challenge_id, speaker_verified=True)
        except Exception as error:
            self._pending_write = None
            raise VoicePipelineError(
                VoicePipelineStage.CORE,
                "trusted write confirmation was rejected",
            ) from error
        original = pending.message
        challenge_id = pending.challenge_id
        self._pending_write = None
        return self._speak_blocking_reply(original, confirmation_id=challenge_id)

    def _note_rest(self, said: str) -> None:
        """At the cap: the core keeps what was heard, so that "go on" begins there."""
        note = getattr(self.core, "note_interrupted", None)
        if callable(note) and said.endswith(SAY_GO_ON):
            note(said.removesuffix(SAY_GO_ON).strip())

    def _speak_blocking_reply(self, command: str, *, confirmation_id: str | None = None) -> str:
        core_started = time.perf_counter()
        if self._latency is not None:
            self._latency.mark("model_request")
        with self._state(EventName.VOICE_THINKING, "core"):
            try:
                self._raise_if_cancelled()
                detailed = getattr(self.core, "execute_detailed", None)
                if callable(detailed):
                    result = self._call_cancellable(lambda: detailed(command, confirmation_id=confirmation_id))
                    response = result.spoken
                    self._pending_write = result.pending_write
                elif confirmation_id:
                    raise VoicePipelineError(
                        VoicePipelineStage.CORE,
                        "core adapter cannot submit write confirmations",
                    )
                else:
                    response = self._call_cancellable(lambda: self.core.execute(command))
                    self._pending_write = None
            except VoiceCancelledError:
                raise
            except VoicePipelineError:
                raise
            except Exception as error:
                raise VoicePipelineError(
                    VoicePipelineStage.CORE,
                    "Bakshi core could not process the transcribed conversation",
                ) from error
            finally:
                self._report_timing("core", core_started)
        if not isinstance(response, str) or not response.strip():
            raise VoicePipelineError(
                VoicePipelineStage.CORE,
                "Bakshi core returned an empty conversational response",
            )
        response = response.strip()
        self._require_conversation_allowed()
        self._raise_if_cancelled()
        if self._latency is not None:
            self._latency.mark("first_speakable_phrase")
        speech_started = time.perf_counter()
        self._speaking_text = response
        with self._tts_state():
            try:
                self.tts.speak(for_speech(speakable_language_text(capped_text(response), bengali_voice=self._bengali_voice())))
            except VoiceCancelledError:
                raise VoiceCancelledError(spoken=response) from None
            except VoicePipelineError as error:
                if self.turn_control.is_cancelled():
                    raise VoiceCancelledError(spoken=response) from None
                self._raise_if_stopped(error)
                raise error
            except Exception as error:
                if self.turn_control.is_cancelled():
                    raise VoiceCancelledError(spoken=response) from None
                raise VoicePipelineError(
                    VoicePipelineStage.TTS,
                    "local Kokoro playback failed",
                ) from error
            finally:
                self._report_timing("tts_and_playback", speech_started)
        self._note_rest(capped_text(response))
        return response

    def _first_unit_with_filler(self, units: Iterator[str], wake: threading.Event, command: str = "") -> str | None:
        """First speakable unit; fill on a working signal or the ordinary delay.

        Tool turns (open an app, screenshot, window read) used to leave 4-10 s
        of silence. The unit is pulled on a worker thread so the filler can
        play meanwhile; the generator is never advanced from two threads at once.
        Small talk ("hi", "thanks") waits longer before filling: "let me think"
        in answer to "hi" sounds robotic (owner, 2026-12-09). A tool's working
        signal still fills at once.
        """
        listener = self._thinking
        after = self.filler_after_seconds
        if after and after > 0 and command and is_small_talk(command):
            after = max(after, SMALL_TALK_FILLER_SECONDS)
        filler = bool(after and after > 0 and callable(getattr(self.tts, "speak", None)))
        box: dict[str, object] = {}
        ready = threading.Event()

        def pull() -> None:
            try:
                box["value"] = next(units)
            except StopIteration:
                box["value"] = None
            except BaseException as error:  # re-raised on the turn's own thread
                box["error"] = error
            finally:
                ready.set()
                wake.set()

        threading.Thread(target=pull, name="BakshiFirstUnit", daemon=True).start()
        if filler:
            self._wait_or_cancel(wake, after)
            if not ready.is_set() and not self.turn_control.is_cancelled() and not (listener and listener.speaking):
                if listener:
                    listener.close()  # it must not hear Bakshi's own "one moment"
                self._speak_filler()
                if listener:
                    listener.start(self.tts_gate.post_playback_ms / 1000)
        # Cancel-aware: the turn is free again within ~50 ms; a late unit is dropped.
        self._wait_or_cancel(ready)
        error = box.get("error")
        if isinstance(error, BaseException):
            raise error
        value = box.get("value")
        return value if isinstance(value, str) else None

    def _bengali_voice(self) -> bool:
        """True when the TTS can really speak Bengali (the Bengali voice pack is installed)."""
        available = getattr(self.tts, "bengali_available", None)
        try:
            return bool(available()) if callable(available) else False
        except Exception:
            return False

    def _speak_filler(self) -> None:
        """Best effort: a filler problem must never fail the turn itself."""
        try:
            self._require_conversation_allowed()
            self._raise_if_cancelled()
        except Exception:
            return
        self._filler_playing = True
        phrase = self.filler_phrases.next()
        try:
            with self._tts_state(monitor_barge_in=False):
                self._raise_if_cancelled()
                self._speaking_text = phrase
                cached = getattr(self.tts, "speak_cached", None)
                (cached if callable(cached) else self.tts.speak)(phrase)
        except Exception:
            pass
        finally:
            self._filler_playing = False
        try:
            # Still waiting for the answer: show "thinking" again, not idle.
            self._publish(InteractionEvent(EventName.VOICE_THINKING, self.clock(), "core", {"active": True}))
        except Exception:
            pass

    def _raise_if_stopped(self, error: VoicePipelineError) -> None:
        """Playback halted because voice was switched off (or Quiet/lock): a stop, not a fault."""
        if isinstance(error, ConversationStoppedError) or self.conversation_allowed is None:
            return
        try:
            allowed = self.conversation_allowed()
        except Exception:
            return  # cannot verify: keep the original error and fail closed
        if not allowed:
            raise VoiceConversationStoppedError("playback stopped because voice was switched off") from error

    def _speak_streamed_reply(self, command: str) -> str:
        try:
            reply = self._streamed_reply(command)
            self._late_in_a_row = 0
            return reply
        finally:
            self._stop_thinking_listener()

    def _streamed_reply(self, command: str) -> str:
        """Speak sentence units as model deltas arrive so first audio is not gated on full text."""

        core_started = time.perf_counter()
        final_holder: list[str] = []
        wake = threading.Event()
        tool_turn = threading.Event()

        def on_working() -> None:
            tool_turn.set()
            wake.set()

        if self._latency is not None:
            self._latency.mark("model_request")

        def produce() -> Iterator[str]:
            reported = False
            try:
                stream_reply = self.core.execute_stream  # type: ignore[attr-defined]
                if getattr(self.core, "supports_working_status", False):
                    stream = stream_reply(command, on_working=on_working)
                else:
                    stream = stream_reply(command)
                while True:
                    self._raise_if_cancelled()
                    try:
                        delta = next(stream)
                    except StopIteration as done:
                        if isinstance(done.value, str) and done.value.strip():
                            final_holder.append(done.value.strip())
                        return
                    self._raise_if_cancelled()
                    if not reported:
                        reported = True
                        self._report_timing("core_first_delta", core_started)
                        if self._latency is not None:
                            self._latency.mark("first_text_delta")
                    yield delta
            except VoiceCancelledError:
                raise
            except VoicePipelineError:
                raise
            except Exception as error:
                raise VoicePipelineError(
                    VoicePipelineStage.CORE,
                    "Bakshi core could not process the transcribed conversation",
                ) from error

        with self._state(EventName.VOICE_THINKING, "core"):
            # A pause in the model's stream releases the first words already received.
            units = speakable_language_units(iter_speakable_units(without_board(idle_ticks(produce(), STREAM_IDLE_SECONDS))), bengali_voice=self._bengali_voice())
            self._listen_while_thinking(command, tool_turn)
            try:
                first = self._first_unit_with_filler(units, wake, command)
            except VoiceCancelledError as error:
                raise VoiceCancelledError(spoken=error.spoken) from error
        self._report_timing("core", core_started)

        spoken: list[str] = []
        self._require_conversation_allowed()
        self._raise_if_cancelled()
        speech_started = time.perf_counter()
        with self._tts_state():
            try:
                if first is None:
                    self._raise_if_cancelled()
                    response = final_holder[0] if final_holder else ""
                    if not response:
                        raise VoicePipelineError(
                            VoicePipelineStage.CORE,
                            "Bakshi core returned an empty conversational response",
                        )
                    if self._latency is not None:
                        self._latency.mark("first_speakable_phrase")
                    self._speaking_text = response
                    self.tts.speak(for_speech(speakable_language_text(capped_text(response), bengali_voice=self._bengali_voice())))
                    self._note_rest(capped_text(response))
                    return response
                if self._latency is not None:
                    self._latency.mark("first_speakable_phrase")
                speak_units = getattr(self.tts, "speak_units", None)
                if callable(speak_units):
                    # Gapless: the adapter synthesises the next unit while this one plays.
                    raw: list[str] = []

                    def speech_forms() -> Iterator[str]:
                        for unit in capped_units(itertools.chain([first], units)):
                            raw.append(unit)
                            yield for_speech(unit)

                    def on_unit_start(index: int) -> None:
                        if index > 0:
                            spoken.append(raw[index - 1])  # the previous unit finished playing
                            self._require_conversation_allowed()
                            self._raise_if_cancelled(spoken=" ".join(spoken))
                        self._speaking_text = " ".join([*spoken, raw[index]])

                    speak_units(speech_forms(), on_unit_start)
                    spoken.append(raw[-1])
                else:
                    self._speaking_text = first
                    self.tts.speak(for_speech(first))
                    spoken.append(first)
                    for unit in capped_units(units, SPOKEN_REPLY_CHARACTERS - len(first)):
                        self._require_conversation_allowed()
                        self._raise_if_cancelled(spoken=" ".join(spoken))
                        self._speaking_text = " ".join([*spoken, unit])
                        self.tts.speak(for_speech(unit))
                        spoken.append(unit)
            except VoiceCancelledError as error:
                already = error.spoken.strip() or " ".join(spoken)
                raise VoiceCancelledError(spoken=already) from None
            except VoicePipelineError as error:
                if self.turn_control.is_cancelled():
                    raise VoiceCancelledError(spoken=" ".join(spoken)) from None
                self._raise_if_stopped(error)
                raise error
            except Exception as error:
                if self.turn_control.is_cancelled():
                    raise VoiceCancelledError(spoken=" ".join(spoken)) from None
                raise VoicePipelineError(
                    VoicePipelineStage.TTS,
                    "local Kokoro playback failed",
                ) from error
            finally:
                self._report_timing("tts_and_playback", speech_started)

        self._note_rest(" ".join(spoken))
        # Cancelled turns must not treat unfinished model text as fully spoken.
        response = " ".join(spoken).strip() if spoken else (final_holder[0] if final_holder else "").strip()
        if not response:
            raise VoicePipelineError(
                VoicePipelineStage.CORE,
                "Bakshi core returned an empty conversational response",
            )
        return response

    def _require_conversation_allowed(self) -> None:
        if self.conversation_allowed is None:
            return
        try:
            allowed = self.conversation_allowed()
        except Exception as error:
            raise VoicePipelineError(
                VoicePipelineStage.CAPTURE,
                "Windows session authorization could not be verified",
            ) from error
        if not allowed:
            raise VoiceConversationStoppedError(
                "voice was switched off, Quiet Mode is on, or Windows is no longer unlocked",
            )

    def _raise_if_cancelled(self, *, spoken: str = "") -> None:
        if self.turn_control.is_cancelled():
            raise VoiceCancelledError(spoken=spoken)

    def _wait_or_cancel(self, event: threading.Event, seconds: float | None = None) -> bool:
        """Wait for ``event`` (up to ``seconds``) but raise within ~50 ms of a cancel."""
        deadline = None if seconds is None else time.monotonic() + seconds
        while True:
            self._raise_if_cancelled()
            slice_seconds = CANCEL_POLL_SECONDS if deadline is None else min(CANCEL_POLL_SECONDS, deadline - time.monotonic())
            if slice_seconds <= 0:
                return event.is_set()
            if event.wait(slice_seconds):
                return True

    def _call_cancellable(self, call: Callable[[], object]) -> object:
        """Run a blocking core call on a worker; a cancel frees the turn at once and the late result is dropped."""
        box: dict[str, object] = {}
        done = threading.Event()

        def run() -> None:
            try:
                box["value"] = call()
            except BaseException as error:
                box["error"] = error
            finally:
                done.set()

        threading.Thread(target=run, name="BakshiCoreCall", daemon=True).start()
        self._wait_or_cancel(done)
        error = box.get("error")
        if isinstance(error, BaseException):
            raise error
        return box.get("value")

    def _publish_cancelled(self) -> None:
        self._set_state(VoiceState.INTERRUPTED, "barge_in" if self._handoff is not None or self._late_words else "user_stop")
        try:
            self._publish(InteractionEvent(
                EventName.VOICE_CANCELLED,
                self.clock(),
                "voice",
                {"reason": "user_stop"},
            ))
        except VoicePipelineError:
            pass

    def _capture_and_transcribe(self, timeout_seconds: float | None = None) -> str:
        late, self._late_words = self._late_words, None
        if late is not None:
            self._after_barge_in = True
            with self._state(EventName.VOICE_LISTENING, "microphone"):
                pass  # already heard while Bakshi was thinking
            if self._latency is not None:
                self._latency.mark("end_of_turn")
                self._latency.mark("final_transcript")
            return late
        # An early job may still be reading a stale snapshot when this closes.
        with tempfile.TemporaryDirectory(prefix="bakshi-conversation-", ignore_cleanup_errors=True) as temporary:
            audio_path = Path(temporary) / "utterance.wav"
            handoff, self._handoff = self._handoff, None
            if handoff is not None:
                heard = self._hear_interruption(handoff, audio_path)
                if heard is not None:
                    self._after_barge_in = True
                    return heard
                # False trigger: carry on as an ordinary follow-up.
            with self._state(EventName.VOICE_LISTENING, "microphone"):
                capture_started = time.perf_counter()
                unclear = False
                options: dict[str, object] = {}
                if timeout_seconds is not None:
                    options["timeout_seconds"] = timeout_seconds
                if self._early is not None:
                    self._early.reset()
                    options["on_early"] = self._early.submit
                    options["turn_end"] = self._turn_end
                try:
                    self.capture.capture(audio_path, **options)
                except UtteranceTimeoutError:
                    raise
                except UnclearSpeechError:
                    # Too-short or too-quiet audio should ask the user to repeat,
                    # not silently end the whole activation session.
                    unclear = True
                except VoiceMicrophoneError as error:
                    self._signal_microphone_unavailable()
                    raise error
                except VoicePipelineError:
                    raise
                except Exception as error:
                    self._signal_microphone_unavailable()
                    raise VoiceMicrophoneError("microphone capture failed") from error
                finally:
                    self._report_timing("capture", capture_started)
                    if self._latency is not None:
                        self._latency.mark("end_of_turn")
                        silence_ms = getattr(self.capture, "last_end_silence_ms", None)
                        if isinstance(silence_ms, int) and silence_ms >= 0:
                            self._latency.note("end_silence_ms", silence_ms)
                            try:
                                if self.timing_reporter is not None:
                                    self.timing_reporter("end_silence_observed", silence_ms)
                            except Exception:
                                pass
                            last_speech_offset = max(0, self._latency.marks.get("end_of_turn", 0) - silence_ms)
                            self._latency.marks["last_user_speech"] = last_speech_offset
                            try:
                                if self.timing_reporter is not None:
                                    self.timing_reporter("mark_last_user_speech", last_speech_offset)
                            except Exception:
                                pass

            if unclear:
                return ""

            # Open the speaker (Bluetooth can take seconds) while recognition runs.
            self._prepare_output_early()

            with self._state(EventName.VOICE_TRANSCRIBING, "stt"):
                transcription_started = time.perf_counter()
                transcript = self._early_transcript()
                try:
                    if transcript is None:
                        transcript = self.stt.transcribe(audio_path)
                except Exception as error:
                    self._report_safe_failure("transcription", error)
                    raise VoicePipelineError(
                        VoicePipelineStage.TRANSCRIPTION,
                        "local faster-whisper transcription failed",
                    ) from error
                finally:
                    self._report_timing("transcription", transcription_started)
                    if self._latency is not None:
                        self._latency.mark("final_transcript")

        if not isinstance(transcript, str):
            raise VoicePipelineError(
                VoicePipelineStage.TRANSCRIPTION,
                "local faster-whisper returned an invalid transcript",
            )
        return transcript.strip()

    def _turn_end(self, snapshot: Path) -> str | None:
        """Does the snapshot's text sound finished? ``None`` while it is still being recognised."""

        if self._early is None or not self._early.done(snapshot):
            return None
        text = self._early.result_for(snapshot, timeout=0.0) or ""
        self.last_heard_text = text  # V6: the "mm-hmm" matches this language
        return classify_turn_end(text)

    def _early_transcript(self) -> str | None:
        """The early snapshot's text when it covers the whole utterance, else ``None``."""

        if self._early is None:
            return None
        snapshot = getattr(self.capture, "last_early_snapshot", None)
        if not isinstance(snapshot, Path):
            if self._early.submitted:
                self._emit_marker("stt_early_miss")  # the user kept talking after a pause
            return None
        # Usually ready already; a slow job is still quicker than starting over.
        text = self._early.result_for(snapshot, timeout=15.0)
        self._emit_marker("stt_early_hit" if text else "stt_early_miss")
        return text or None

    def _report_safe_failure(self, stage: str, error: Exception) -> None:
        if self.timing_reporter is None:
            return
        cause = error.__cause__
        name = f"failure_{stage}_{type(error).__name__}_{type(cause).__name__ if cause else 'None'}"
        try:
            self.timing_reporter(name, 0)
        except Exception:
            pass

    def _prepare_output_early(self) -> None:
        prepare = getattr(self.tts, "prepare_output", None)
        if not callable(prepare):
            return

        def run() -> None:
            try:
                prepare()
            except Exception:
                pass  # The real speak() call reports output problems.

        threading.Thread(target=run, name="BakshiTtsPrepare", daemon=True).start()

    def _signal_microphone_unavailable(self) -> None:
        try:
            self._publish(InteractionEvent(
                EventName.ACTIVATION_REJECTED,
                self.clock(),
                "microphone",
                {"reason": "microphone_unavailable"},
            ))
        except VoicePipelineError:
            pass

    def _report_timing(self, stage: str, started: float) -> None:
        if self._latency is not None:
            self._latency.stage(stage, started)
            return
        if self.timing_reporter is None:
            return
        try:
            self.timing_reporter(stage, round((time.perf_counter() - started) * 1000))
        except Exception:
            pass

    @contextmanager
    def _state(self, name: EventName, source: str) -> Iterator[None]:
        self._set_state(
            VoiceState.LISTENING if name is EventName.VOICE_LISTENING else VoiceState.PROCESSING,
            source,
        )
        self._publish(InteractionEvent(name, self.clock(), source, {"active": True}))
        try:
            yield
        except BaseException:
            try:
                self._publish(InteractionEvent(name, self.clock(), source, {"active": False}))
            except VoicePipelineError:
                pass
            raise
        else:
            self._publish(InteractionEvent(name, self.clock(), source, {"active": False}))

    @contextmanager
    def _tts_state(self, *, monitor_barge_in: bool = True) -> Iterator[None]:
        started = self.tts_gate.playback_started(self.clock())
        try:
            self._publish(started)
        except BaseException:
            self.tts_gate.playback_finished(self.clock())
            raise
        self._set_state(VoiceState.SPEAKING, "tts")
        monitor = self._start_barge_in() if monitor_barge_in else None
        try:
            yield
        except BaseException:
            self._finish_barge_in(monitor)
            finished = self.tts_gate.playback_finished(self.clock())
            try:
                self._publish(finished)
            except VoicePipelineError:
                pass
            raise
        else:
            self._finish_barge_in(monitor)
            self._publish(self.tts_gate.playback_finished(self.clock()))

    def _publish(self, event: InteractionEvent) -> None:
        try:
            self.events.publish(event)
        except Exception as error:
            raise VoicePipelineError(
                VoicePipelineStage.EVENTS,
                "local HUD interaction event could not be published",
            ) from error


def build_local_conversation_pipeline(
    *,
    event_sink: EventSink | None = None,
    core: BakshiCoreAdapter | None = None,
    tts_gate: TtsPlaybackGate | None = None,
    hud_token: str | None = None,
    microphone_device: int | None = None,
    output_device: int | None = None,
    model_root: Path | None = None,
    stt: SpeechToTextAdapter | None = None,
    conversation_allowed: Callable[[], bool] | None = None,
    timing_reporter: Callable[[str, int], None] | None = None,
    turn_control: TurnControl | None = None,
    settings: VoiceSettings | None = None,
    state_machine: VoiceStateMachine | None = None,
    idle_state: Callable[[], VoiceState] | None = None,
) -> LocalConversationalVoicePipeline:
    """Build the production-local adapters without loading hardware/models yet."""

    from .local_conversation_audio import (
        bengali_voice_directory,
        FasterWhisperSmallAdapter,
        KokoroMichaelAdapter,
        SileroVadMicrophoneCapture,
        conversation_stt,
        default_voice_model_root,
    )
    from .audio_level import AudioLevelPublisher
    root = (model_root or default_voice_model_root()).expanduser().resolve()
    events = event_sink or LocalHudEventAdapter(token=hud_token)
    level_publisher = AudioLevelPublisher(events)
    control = turn_control or TurnControl(interrupt_path=voice_interrupt_path())
    settings = settings or VoiceSettings.from_env()
    if microphone_device is None:
        microphone_device = settings.microphone_device
    if output_device is None:
        output_device = settings.speaker_device
    policy = BargeInPolicy(mode=settings.barge_in, margin=settings.barge_in_margin)
    detector = BargeInDetector(margin=settings.barge_in_margin, hold_ms=settings.barge_in_hold_ms)

    def create_monitor(on_barge_in: Callable[[], None]) -> BargeInMonitor:
        return BargeInMonitor(
            detector,
            on_barge_in=on_barge_in,
            device=microphone_device,
            capture_allowed=conversation_allowed,
        )

    def playback_allowed() -> bool:
        if control.is_cancelled():
            return False
        if conversation_allowed is None:
            return True
        return conversation_allowed()

    def synthesis_timing(stage: str, milliseconds: int) -> None:
        latency = pipeline._latency
        if stage == "tts_first_audio" and latency is not None:
            # After the first device write returns, not when sound reaches a Bluetooth speaker.
            # The "One moment." filler has its own mark and never counts as the answer.
            name = "filler_audio_write" if pipeline._filler_playing else "first_audio_write"
            if name not in latency.marks:
                latency.mark(name)
        if timing_reporter:
            timing_reporter(stage, milliseconds)

    # Owner's live HUD choices (state/voice-tuning.json), read every turn.
    tuning = VoiceTuningFile()
    pipeline = LocalConversationalVoicePipeline(
        capture=SileroVadMicrophoneCapture(
            model_path=root / "sherpa-onnx" / "silero_vad.onnx",
            device=microphone_device,
            threshold=settings.vad_threshold,
            silence_seconds=settings.end_silence_ms / 1000,
            silence_seconds_provider=lambda: tuning.end_silence_seconds(settings.end_silence_ms / 1000),
            early_seconds=settings.early_stt_ms / 1000,
            hold_seconds=settings.hold_ms / 1000,
            max_utterance_seconds=settings.max_utterance_seconds,
            capture_allowed=conversation_allowed,
            on_audio_level=level_publisher.publish_level,
        ),
        stt=stt or conversation_stt(FasterWhisperSmallAdapter(
            model_root=root,
            model_size=settings.stt_model,
            device=settings.stt_device,
            language=settings.stt_language,
            hotwords=settings.stt_hotwords,
            beam_size=settings.stt_beam_size,
        ), settings, root),
        core=core or LocalBakshiHttpAdapter(),
        tts=KokoroMichaelAdapter(
            model_directory=kokoro_model_directory(root),
            device=output_device,
            gain=settings.tts_gain,
            speed=settings.tts_speed,
            speed_provider=lambda: tuning.tts_speed(settings.tts_speed),
            # A voice name; the adapter maps it to the loaded model's speaker id.
            speaker_provider=lambda: tuning.tts_voice("michael"),
            hindi_speaker_provider=tuning.tts_hindi_voice,
            bengali_model_directory=bengali_voice_directory(root / "sherpa-onnx", settings.tts_bengali_pack),
            bengali_speaker_provider=tuning.tts_bengali_speaker,
            playback_allowed=playback_allowed,
            timing_reporter=synthesis_timing,
        ),
        events=events,
        tts_gate=tts_gate or TtsPlaybackGate(),
        conversation_allowed=conversation_allowed,
        timing_reporter=timing_reporter,
        turn_control=control,
        barge_in=policy,
        barge_in_monitor=create_monitor,
        state_machine=state_machine,
        idle_state=idle_state,
    )
    pipeline.thinking_capture = SileroVadMicrophoneCapture(
        model_path=root / "sherpa-onnx" / "silero_vad.onnx",
        device=microphone_device,
        threshold=settings.vad_threshold,
        silence_seconds=settings.end_silence_ms / 1000,
        silence_seconds_provider=lambda: tuning.end_silence_seconds(settings.end_silence_ms / 1000),
        max_utterance_seconds=settings.max_utterance_seconds,
        capture_allowed=conversation_allowed,
    )
    pipeline.tts.before_sound = pipeline.wait_for_the_user  # type: ignore[attr-defined]
    # The HUD orb spins with Bakshi's own voice (same throttled meter as the mic).
    if hasattr(pipeline.tts, "on_speaker_meter"):
        pipeline.tts.on_speaker_meter = level_publisher.publish_level  # type: ignore[attr-defined]
    pipeline.filler_after_seconds = settings.filler_ms / 1000
    # "Mm-hmm" / "হুম" / "हाँ" while waiting out an unfinished sentence (V6).
    play_backchannel = getattr(pipeline.tts, "play_backchannel", None)
    if settings.backchannel_after_ms > 0 and callable(play_backchannel):
        from .backchannel import Backchannel, language_of
        pipeline.capture.on_pause = Backchannel(  # type: ignore[attr-defined]
            play_backchannel, first_after=settings.backchannel_after_ms / 1000,
            language=lambda: language_of(getattr(pipeline, "last_heard_text", "")),
        )
    return pipeline


def kokoro_model_directory(root: Path) -> Path:
    """Kokoro v1.0 multi-language (more voices, Hindi) when installed, else v0.19."""
    multilang = root / "sherpa-onnx" / "kokoro-multi-lang-v1_0"
    if (multilang / "model.onnx").exists() and (multilang / "lexicon-us-en.txt").exists():
        return multilang
    return root / "sherpa-onnx" / "kokoro-en-v0_19"


@dataclass(slots=True)
class DoubleClapListeningSession:
    """Keep a short, visible follow-up window after an activated voice turn."""

    pipeline: LocalConversationalVoicePipeline
    max_follow_ups: int = 3
    follow_up_timeout_seconds: float = 8.0
    sleeper: Callable[[float], None] = time.sleep
    pending_wake_transcript: Callable[[float], str | None] | None = None
    #: Conversation mode: every answered turn opens a fresh follow-up window,
    #: so talking back and forth never needs the wake word again. The session
    #: still ends on silence, "bye", an approval, or the caps below.
    keep_listening: bool = False
    max_conversation_turns: int = 40
    max_conversation_seconds: float = 15 * 60
    clock: Callable[[], float] = time.monotonic
    #: The wake word's end-of-speech wait: the activation comes this long after the user stopped.
    wake_end_silence_seconds: float = 0.0
    #: Runs before each follow-up window (due reminders are spoken there), so a long
    #: talk does not hold reminders until it ends (reliability sprint P1-14).
    between_turns: Callable[[], None] | None = None

    def __post_init__(self) -> None:
        if self.max_follow_ups < 0 or self.follow_up_timeout_seconds <= 0:
            raise ValueError("follow-up limits must be positive")
        if self.max_conversation_turns < 1 or self.max_conversation_seconds <= 0:
            raise ValueError("conversation limits must be positive")

    def start(self, timestamp: float) -> InteractionEvent | None:
        try:
            return self._run(timestamp)
        finally:
            settle = getattr(self.pipeline, "settle", None)
            if callable(settle):
                try:
                    settle()
                except Exception:
                    pass
            release = getattr(self.pipeline.tts, "release_output", None)
            if callable(release):
                try:
                    release()
                except Exception:
                    pass

    def _run(self, timestamp: float) -> InteractionEvent | None:
        preheard = self.pending_wake_transcript(timestamp) if self.pending_wake_transcript else None
        first = (
            self.pipeline.run_preheard(preheard, speech_ended_at=timestamp - self.wake_end_silence_seconds)
            if preheard else self.pipeline.run_once(ConversationMode.DOUBLE_CLAP)
        )
        if not first.accepted or first.awaiting_approval or is_goodbye(first.command or ""):
            return None  # an approval prompt ends the session; its answer is spoken after Yes
        previous = first
        keep_listening = self.keep_listening and self.max_follow_ups > 0
        remaining = 1 if keep_listening else self.max_follow_ups
        # Interruptions do not use up follow-up turns, but the session stays bounded.
        turn_budget = self.max_conversation_turns if keep_listening else self.max_follow_ups + 6
        deadline = self.clock() + self.max_conversation_seconds
        while turn_budget > 0 and (remaining > 0 or previous.barge_in):
            if keep_listening and self.clock() >= deadline:
                break
            turn_budget -= 1
            if previous.barge_in:
                # The user is already speaking: listen now, from the audio that
                # triggered the interruption, instead of waiting out the echo guard.
                pass
            else:
                remaining -= 1
                # Bluetooth speakers can trail after playback has returned. Wait for
                # the same suppression interval used by wake/clap detection.
                self.sleeper(self.pipeline.tts_gate.post_playback_ms / 1000.0)
                if self.between_turns is not None:
                    try:
                        self.between_turns()
                    except Exception:
                        pass  # a reminder problem must never end the talk
            try:
                follow_up = self.pipeline.run_once(
                    ConversationMode.DIRECT,
                    capture_timeout_seconds=self.follow_up_timeout_seconds,
                    **({"echo_of": previous.response} if keep_listening and previous.response else {}),
                )
            except UtteranceTimeoutError:
                break
            if follow_up.ends_session or is_goodbye(follow_up.command or ""):
                break
            if not follow_up.accepted:
                if keep_listening:
                    # Its own reply heard back, noise, or no words: keep listening (silence
                    # still ends the session). Ending here made talks stop after a few turns
                    # and need "Hey Bakshi" again (owner, 2026-12-19).
                    remaining = 1
                    continue
                break
            if follow_up.awaiting_approval:
                break  # same: the answer comes after the Windows dialog
            if keep_listening:
                remaining = 1  # the user answered: listen for one more turn
            previous = follow_up
        return None
