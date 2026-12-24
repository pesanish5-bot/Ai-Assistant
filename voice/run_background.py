"""Run Bakshi's ordinary per-user local activation host.

This command creates no service, scheduled task, registry entry, startup
shortcut, or Windows credential provider. It must be started explicitly.
"""

from __future__ import annotations

import argparse
import logging
import queue
from logging.handlers import RotatingFileHandler
import os
import threading
import time

# Mark the activation worker entry, before importing the speech pipeline.
_PROCESS_STARTED = time.perf_counter()

from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Protocol

from .adapters import LocalHudEventAdapter, is_hud_safe_event
from .activation_control import activation_enabled
from .quiet_mode import quiet_mode_enabled
from .hotkeys import PushToTalkHotkey
from .approval_follower import ApprovalFollower, LocalConversationClient
from .reminder_poller import LocalReminderClient, ReminderPoller
from .background_agent import (
    ActivationDispatcher,
    ActivationMailbox,
    BackgroundClapAgent,
    PerUserActivationHost,
    SoundDeviceFrameSource,
)
from .clap import ClapConfig, DoubleClapDetector
from .config import VoiceSettings
from .conversation import FILLER_PHRASES, DoubleClapListeningSession, build_local_conversation_pipeline
from .phrases import LISTENING_PHRASES
from .interaction import EventName, InteractionEvent, SessionState, TtsPlaybackGate
from .locked_auth_workflow import build_locked_authentication_workflow
from .local_conversation_audio import (
    FasterWhisperSmallAdapter,
    conversation_stt,
    default_voice_model_root,
)
from .local_endpoint import load_project_env
from .paths import bakshi_runtime_dir
from .state import StateChange, VoiceState, VoiceStateMachine, VoiceStatusFile
from .turn_control import request_voice_interrupt
from .premium_speech import PremiumHearing, set_premium_fallback_reporter
from .tuning import VoiceTuningFile
from .wake_word import (
    BoundedWakeTranscriber,
    refine_preheard,
    CompositeActivationDetector,
    SherpaSileroFrameVad,
)
from .windows_activation import (
    ActivationOutcome,
    DeferredAuthenticationStarter,
    DeferredListeningController,
    WindowsActivationController,
)
from .mini_hud import build_adaptive_hud
from .windows_session import WindowsSessionObserver


class EventSink(Protocol):
    def publish(self, event: InteractionEvent) -> None: ...


@dataclass(slots=True)
class BestEffortHudSink:
    """Keep local activation working when the browser bridge is temporarily down."""

    adapter: LocalHudEventAdapter
    last_error: Exception | None = field(default=None, init=False)

    def publish(self, event: InteractionEvent) -> None:
        if not is_hud_safe_event(event):
            return
        try:
            self.adapter.publish(event)
            if self.last_error is not None:
                print("bakshi.hud.event_delivery recovered=true", flush=True)
            self.last_error = None
        except Exception as error:
            if self.last_error is None:
                print(f"bakshi.hud.event_delivery failure={type(error).__name__}", flush=True)
            self.last_error = error


class QueuedHudSink:
    """Plain visual updates go to the HUD from a worker thread, so a slow HUD never
    delays speech (7 updates x 50 ms was ~355 ms before the first word, reliability
    sprint P2-16). Any other event (a cancel) waits until it, and every update before
    it, has been delivered, so the HUD never shows an older state after it."""

    VISUAL = frozenset({
        EventName.VOICE_WAKE_DETECTED, EventName.VOICE_LISTENING, EventName.VOICE_AUDIO_LEVEL,
        EventName.VOICE_TRANSCRIBING, EventName.VOICE_THINKING, EventName.VOICE_SPEAKING,
    })

    def __init__(self, sink: EventSink, *, max_pending: int = 32, wait_seconds: float = 2.0) -> None:
        self.sink = sink
        self.wait_seconds = wait_seconds
        #: Visual updates dropped because the HUD fell behind (the next one replaces them).
        self.dropped = 0
        self._queue: queue.Queue[tuple[InteractionEvent, threading.Event | None]] = queue.Queue(maxsize=max_pending)
        threading.Thread(target=self._deliver, name="BakshiHudEvents", daemon=True).start()

    def publish(self, event: InteractionEvent) -> None:
        if event.name in self.VISUAL:
            try:
                self._queue.put_nowait((event, None))
            except queue.Full:
                self.dropped += 1
            return
        delivered = threading.Event()
        try:
            self._queue.put((event, delivered), timeout=self.wait_seconds)
        except queue.Full:
            self.sink.publish(event)  # the HUD is stuck: send it directly rather than lose it
            return
        delivered.wait(self.wait_seconds)

    def _deliver(self) -> None:
        while True:
            event, delivered = self._queue.get()
            try:
                self.sink.publish(event)
            except Exception:
                pass  # the wrapped sink is best effort and reports its own failures
            finally:
                if delivered is not None:
                    delivered.set()


@dataclass(frozen=True, slots=True)
class FanoutEventSink:
    sinks: tuple[EventSink, ...]

    def publish(self, event: InteractionEvent) -> None:
        for sink in self.sinks:
            sink.publish(event)


def publish_outcome(outcome: ActivationOutcome, hud: BestEffortHudSink) -> None:
    method = "wake_word" if outcome.routed_event.source == "wake-word-router" else "clap"
    print(
        f"bakshi.voice.activation method={method} listening_started={outcome.listening_started} "
        f"hud_ready={outcome.hud.ready if outcome.hud else False} "
        f"foreground={outcome.hud.foreground_acquired if outcome.hud else False} "
        f"visibility_fallback={outcome.hud.fallback_used if outcome.hud else False}",
        flush=True,
    )
    if outcome.failure_reason:
        print(f"bakshi.voice.activation failure={outcome.failure_reason}", flush=True)
    for event in outcome.emitted_events:
        if event.name is EventName.AUTH_THROTTLED:
            hud.publish(
                InteractionEvent(
                    EventName.AUTH_FAILED,
                    event.timestamp,
                    "authentication-prototype",
                    {"reason": "throttled"},
                )
            )
        else:
            hud.publish(event)


#: Alt+Space while Bakshi is thinking or speaking stops that answer; the talk keeps
#: listening, so the question can be asked again (owner, 2026-12-21: "I can't change my question").
STOP_ON_HOTKEY = frozenset({VoiceState.PROCESSING, VoiceState.SPEAKING})


def push_to_talk(state: VoiceState, event: object, activate: Callable[[object], object], stop: Callable[[], object]) -> None:
    if state in STOP_ON_HOTKEY:
        stop()
    else:
        activate(event)


def write_ready_marker(path: Path) -> None:
    """Atomically signal launcher readiness without storing credentials."""

    path = path.expanduser().resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        with temporary.open("x", encoding="utf-8") as marker:
            marker.write("ready\n")
            marker.flush()
            os.fsync(marker.fileno())
        temporary.rename(path)
    finally:
        temporary.unlink(missing_ok=True)


def stage_logger(directory: Path) -> logging.Logger:
    # Only emit fixed stage labels and elapsed milliseconds. Do not attach to root.
    logger = logging.Logger("bakshi.voice.timings")
    logger.propagate = False
    handler = RotatingFileHandler(directory / "voice-timings.log", maxBytes=512 * 1024,
                                  backupCount=3, encoding="utf-8", delay=True)
    handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    logger.addHandler(handler)
    return logger


def build_activation_host(
    *,
    hud_token: str,
    speaker_name: str | None = None,
    microphone_device: int | None = None,
    output_device: int | None = None,
    clap_count: int = 2,
    listen_after_open: bool = True,
    process_started: float | None = None,
) -> PerUserActivationHost:
    if len(hud_token) < 32:
        raise ValueError("BAKSHI_LOCAL_EVENT_TOKEN must contain at least 32 characters")

    # Every voice setting is validated here, once, before any hardware is touched.
    settings = VoiceSettings.from_env()
    timings = stage_logger(bakshi_runtime_dir())
    if process_started is not None:
        timings.info("stage=startup_process_start duration_ms=0")
    if microphone_device is None:
        microphone_device = settings.microphone_device
    if output_device is None:
        output_device = settings.speaker_device
    follow_up_turns = settings.follow_up_turns

    status_file = VoiceStatusFile(
        bakshi_runtime_dir() / "voice-status.json",
        static={"settings": settings.describe()},
    )
    set_premium_fallback_reporter(lambda fallback: status_file.update(premiumFallback=fallback))

    # Filled in once the pipeline exists, so the status file can follow its barge-in policy.
    barge_in_status: dict[str, object] = {"policy": None, "published": None}

    def on_state_change(change: StateChange) -> None:
        print(
            f"bakshi.voice.state from={change.previous.value} to={change.current.value} "
            f"reason={change.reason or 'none'}" + ("" if change.valid else " unexpected=true"),
            flush=True,
        )
        policy = barge_in_status["policy"]
        if policy is not None:
            described = policy.describe()  # type: ignore[attr-defined]
            if described != barge_in_status["published"]:
                # Margin changes and automatic switch-off become visible in diagnostics.
                barge_in_status["published"] = described
                status_file.update(bargeIn=described)
        status_file.on_change(change)

    state_machine = VoiceStateMachine(on_change=on_state_change)

    def on_stt_device(model: str, device: str) -> None:
        print(f"bakshi.voice.stt model={model} device={device}", flush=True)
        status_file.update(sttActiveModel=model, sttActiveDevice=device)

    tts_gate = TtsPlaybackGate(post_playback_ms=650)
    hud = BestEffortHudSink(LocalHudEventAdapter(token=hud_token))
    mailbox = ActivationMailbox()
    activation_sink = FanoutEventSink((mailbox, hud))
    clap = DoubleClapDetector(
        ClapConfig(required_claps=clap_count),
        tts_gate=tts_gate,
        # Numbers only, at most once a second, for tuning claps to this room/mic.
        report=lambda line: print(line, flush=True),
    )
    model_root = default_voice_model_root().expanduser().resolve()
    shared_stt = FasterWhisperSmallAdapter(
        model_root=model_root,
        model_size=settings.stt_model,
        device=settings.stt_device,
        language=settings.stt_language,
        hotwords=settings.stt_hotwords,
        beam_size=settings.stt_beam_size,
        on_device_selected=on_stt_device,
    )
    wake_worker = BoundedWakeTranscriber(
        shared_stt,
        languages=settings.stt_languages if settings.stt_language is None else (),
    )
    wake_silence_ms = settings.wake_silence_ms
    activation_detector = CompositeActivationDetector(
        clap=clap,
        wake_vad=SherpaSileroFrameVad(
            model_root / "sherpa-onnx" / "silero_vad.onnx",
            silence_seconds=wake_silence_ms / 1000,
        ),
        wake_worker=wake_worker,
        tts_gate=tts_gate,
    )
    # First live capture used to race model warmup (STT ~13s after speech began).
    # Keep wake/clap muted until STT+TTS prewarm finishes or fails closed.
    models_ready = threading.Event()

    def voice_enabled() -> bool:
        """The Voice switch is on and models are loaded: explicit talk is allowed."""
        return activation_enabled() and models_ready.is_set()

    def listen_enabled() -> bool:
        """Passive listening (wake word, claps, spoken reminders); Quiet Mode pauses it."""
        return voice_enabled() and not quiet_mode_enabled()

    def resting_state() -> VoiceState:
        return VoiceState.LISTENING_FOR_WAKE_WORD if listen_enabled() else VoiceState.IDLE

    clap_agent = BackgroundClapAgent(
        lambda: SoundDeviceFrameSource(device=microphone_device),
        activation_detector,
        activation_sink,
        activation_enabled=listen_enabled,
        manual_enabled=voice_enabled,  # Alt+Space still works in Quiet Mode
    )

    session_observer = WindowsSessionObserver()
    def take_pending_wake_transcript(timestamp: float) -> str | None:
        transcript = wake_worker.take_pending_transcript(timestamp)
        print(f"bakshi.voice.handoff preheard={bool(transcript)}", flush=True)
        return transcript

    # Wake words stay on the fast model; conversation turns pick en/hi/bn (V4).
    hud_tuning = VoiceTuningFile()
    routed_recognizer = conversation_stt(shared_stt, settings, model_root, hud_tuning.talk_language)
    # A Grok voice picked in the HUD: Grok also hears the question (local on any failure).
    conversation_recognizer = PremiumHearing(
        routed_recognizer, use_grok=lambda: str(hud_tuning.tts_voice("michael")).startswith("grok-"),
    )
    if routed_recognizer is not shared_stt:
        wake_worker.refine = lambda text, samples, rate, confidence: refine_preheard(
            text, samples, rate, confidence, conversation_recognizer,
        )

    pipeline = build_local_conversation_pipeline(
        event_sink=QueuedHudSink(hud),
        tts_gate=tts_gate,
        hud_token=hud_token,
        microphone_device=microphone_device,
        output_device=output_device,
        stt=conversation_recognizer,
        # A conversation started with Alt+Space in Quiet Mode, and its follow-ups,
        # must be allowed; only the Voice switch and a locked session stop it.
        conversation_allowed=lambda: (
            voice_enabled()
            and session_observer.current_state() is SessionState.UNLOCKED
        ),
        timing_reporter=lambda stage, duration_ms: timings.info("stage=%s duration_ms=%d", stage, duration_ms),
        settings=settings,
        state_machine=state_machine,
        idle_state=resting_state,
    )

    def create_listening_session() -> DoubleClapListeningSession:
        return DoubleClapListeningSession(
            pipeline,
            max_follow_ups=follow_up_turns,
            follow_up_timeout_seconds=settings.follow_up_timeout_seconds,
            keep_listening=settings.conversation_mode,
            pending_wake_transcript=take_pending_wake_transcript,
            between_turns=lambda: in_session_reminders.poll_once(),
            wake_end_silence_seconds=wake_silence_ms / 1000,
        )

    def warmup_enabled() -> bool:
        # Load models whenever Voice is on, so Alt+Space works in Quiet Mode too.
        return activation_enabled()

    def warmup_models() -> bool:
        warmup_started = time.perf_counter()
        status_file.update(modelsReady=False, startupReadyMs=None)
        for stage, adapter in (("stt_warmup", pipeline.stt), ("tts_warmup", pipeline.tts)):
            if not warmup_enabled():
                return False
            started = time.perf_counter()
            try:
                load_ms = adapter.prewarm()
            except Exception as error:
                print(f"bakshi.voice.stage stage={stage} failure={type(error).__name__}", flush=True)
                state_machine.to(VoiceState.ERROR, stage + "_failed")
                return False
            print(f"bakshi.voice.stage stage={stage} duration_ms={round((time.perf_counter() - started) * 1000)}", flush=True)
            if process_started is not None and type(load_ms) is int:
                load_stage = "startup_stt_load" if stage == "stt_warmup" else "startup_tts_load"
                timings.info("stage=%s duration_ms=%d", load_stage, load_ms)
        cache_phrases = getattr(pipeline.tts, "cache_phrases", None)
        if callable(cache_phrases):
            def cache_fillers() -> None:
                started = time.monotonic()  # not perf_counter: the startup timings use that one
                try:
                    cache_phrases(FILLER_PHRASES, wait_while=pipeline.turn_active)
                    cache_backchannels = getattr(pipeline.tts, "cache_backchannels", None)
                    if callable(cache_backchannels) and settings.backchannel_after_ms > 0:
                        cache_backchannels(LISTENING_PHRASES, wait_while=pipeline.turn_active)
                    timings.info("stage=filler_cache duration_ms=%d", round((time.monotonic() - started) * 1000))
                except Exception as error:
                    print(f"bakshi.voice.stage stage=filler_cache failure={type(error).__name__}", flush=True)

            # In the background on a separate engine: startup is not made longer.
            threading.Thread(target=cache_fillers, name="BakshiFillerCache", daemon=True).start()
        policy = pipeline.barge_in
        described = policy.describe() if policy is not None else None
        barge_in_status.update(policy=policy, published=described)
        ready_ms = None
        if process_started is not None:
            ready_at = time.perf_counter()
            ready_ms = round((ready_at - process_started) * 1000)
            timings.info("stage=startup_warmup_done duration_ms=%d", round((ready_at - warmup_started) * 1000))
            timings.info("stage=startup_ready duration_ms=%d", ready_ms)
        status_file.update(modelsReady=True, bargeIn=described, startupReadyMs=ready_ms)
        models_ready.set()
        state_machine.to(resting_state(), "models_ready")
        print("bakshi.voice.stage stage=models_ready", flush=True)
        try:
            # Load the hidden drop-down panel now so the first activation is instant.
            print(f"bakshi.voice.hud mini_prewarmed={hud_window.prewarm()}", flush=True)
        except Exception as error:
            print(f"bakshi.voice.hud mini_prewarm_failure={type(error).__name__}", flush=True)
        return True

    def create_authentication_workflow():
        return build_locked_authentication_workflow(
            speaker_name=speaker_name,
            event_sink=hud,
            microphone_device=microphone_device,
            output_device=output_device,
            tts_gate=tts_gate,
            stt=FasterWhisperSmallAdapter(model_root=model_root, model_size="small"),
            session_guard=lambda: session_observer.current_state() is SessionState.LOCKED,
        )

    # Adaptive: drop down the non-focus-stealing mini panel unless the full HUD
    # is already the active window. BAKSHI_HUD_MODE=full restores the old behaviour.
    hud_window = build_adaptive_hud(talking=lambda: (
        state_machine.state in (VoiceState.LISTENING, VoiceState.PROCESSING, VoiceState.SPEAKING)
        and session_observer.current_state() is SessionState.UNLOCKED
    ))
    controller = WindowsActivationController(
        session_observer,
        hud_window,
        DeferredListeningController(create_listening_session),
        DeferredAuthenticationStarter(create_authentication_workflow),
    )
    controller.router.listen_after_open = listen_after_open
    dispatcher = ActivationDispatcher(
        mailbox,
        controller,
        on_outcome=lambda outcome: (publish_outcome(outcome, hud), hud_window.turn_finished()),
        activation_enabled=listen_enabled,
        manual_enabled=voice_enabled,
    )
    hotkey = PushToTalkHotkey(
        on_activate=lambda event: push_to_talk(state_machine.state, event, clap_agent.request_activation, request_voice_interrupt),
        enabled=lambda: (
            voice_enabled() and session_observer.current_state() is SessionState.UNLOCKED
            and (state_machine.state in STOP_ON_HOTKEY or (
                not clap_agent.activation_pending and not tts_gate.is_suppressed(time.time())
            ))
        ),
        on_status=lambda registered: status_file.update(pushToTalkRegistered=registered),
    )
    reminders = ReminderPoller(
        client=LocalReminderClient(hud_token), speak=pipeline.speak_notification,
        enabled=lambda: (
            # Timers and reminders the owner set still ring in Quiet Mode (like alarms in
            # Do Not Disturb); only the Voice switch, a lock or ongoing speech holds them.
            voice_enabled() and not clap_agent.activation_pending
            and not tts_gate.is_suppressed(time.time())
            and session_observer.current_state() is SessionState.UNLOCKED
        ),
    )
    # Inside a talk, between turns: the activation that started the talk is still
    # "pending", which holds the idle poller above until the talk ends.
    in_session_reminders = ReminderPoller(
        client=reminders.client, speak=pipeline.speak_notification,
        enabled=lambda: (
            voice_enabled() and not tts_gate.is_suppressed(time.time())
            and session_observer.current_state() is SessionState.UNLOCKED
        ),
    )
    # After a Windows-dialog approval of a voice request, speak its answer
    # (between turns, same gates as reminders; a new turn cancels it).
    pipeline.approval_follower = ApprovalFollower(
        LocalConversationClient(hud_token), speak=pipeline.speak_notification,
    )
    return PerUserActivationHost(
        session_observer, clap_agent, dispatcher, warmup=warmup_models,
        warmup_enabled=warmup_enabled, services=(hotkey, hud_window), on_idle=reminders.tick,
    )


def keep_voice_responsive() -> bool:
    """Ask Windows not to run the voice host in efficiency mode, at above-normal priority.

    Windows 11 may give a window-less background process EcoQoS (slow cores, low
    clock). Speech must be made faster than it plays or it breaks up: first audio
    took 2.7-5 s live vs 0.6-0.8 s when measured alone (owner, 2026-12-19).
    Best effort; True when Windows accepted both requests.
    """
    if os.name != "nt":
        return False
    import ctypes
    from ctypes import wintypes

    class PowerThrottlingState(ctypes.Structure):
        _fields_ = [("Version", wintypes.ULONG), ("ControlMask", wintypes.ULONG), ("StateMask", wintypes.ULONG)]

    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.GetCurrentProcess.restype = wintypes.HANDLE  # 64-bit handle, not ctypes' default int
        kernel32.SetProcessInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        kernel32.SetPriorityClass.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        process = kernel32.GetCurrentProcess()
        # Version 1; control EXECUTION_SPEED | IGNORE_TIMER_RESOLUTION; state 0 = never throttle.
        state = PowerThrottlingState(1, 0x1 | 0x4, 0)
        throttling_off = bool(kernel32.SetProcessInformation(process, 4, ctypes.byref(state), ctypes.sizeof(state)))
        above_normal = bool(kernel32.SetPriorityClass(process, 0x8000))
        return throttling_off and above_normal
    except Exception:
        return False


def main() -> int:
    print(f"bakshi.voice.priority responsive={keep_voice_responsive()}", flush=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--speaker-name")
    parser.add_argument("--microphone-device", type=int)
    parser.add_argument("--output-device", type=int)
    parser.add_argument("--clap-count", type=int, choices=(1, 2), default=2)
    parser.add_argument("--open-only", action="store_true", help="Open the HUD without entering listening")
    parser.add_argument("--ready-file", type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    load_project_env(Path(__file__).resolve().parents[1] / ".env.local")
    token = os.environ.get("BAKSHI_LOCAL_EVENT_TOKEN", "")
    if len(token) < 32:
        print("Bakshi activation refused: set an ephemeral BAKSHI_LOCAL_EVENT_TOKEN (32+ characters).")
        return 2

    speaker_name = args.speaker_name or os.environ.get("BAKSHI_SPEAKER_NAME")
    ready_value = args.ready_file or os.environ.get("BAKSHI_ACTIVATION_READY_FILE")
    ready_file = Path(ready_value) if ready_value else None
    try:
        host = build_activation_host(
            hud_token=token,
            speaker_name=speaker_name,
            microphone_device=args.microphone_device,
            output_device=args.output_device,
            clap_count=args.clap_count,
            listen_after_open=not args.open_only,
            process_started=_PROCESS_STARTED,
        )
    except Exception as error:
        # Configuration messages name the setting and its range; they contain no secrets.
        detail = f" {error}" if isinstance(error, ValueError) else ""
        print(f"Bakshi activation initialization failed: {type(error).__name__}.{detail}")
        return 1
    stop = threading.Event()
    print("BakshiActivationHost is running for this user session.")
    print("Responsibilities: local clap detection, WTS lock state, HUD activation, and on-demand local voice.")
    print("No Windows startup entry or unlock credential provider has been registered. Press Ctrl+C to stop.")
    try:
        host.run(
            stop,
            ready_callback=(lambda: write_ready_marker(ready_file)) if ready_file else None,
        )
    except KeyboardInterrupt:
        stop.set()
        return 0
    except Exception as error:
        print(f"Bakshi activation stopped: {type(error).__name__}.")
        return 1
    print("Bakshi activation stopped unexpectedly.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
