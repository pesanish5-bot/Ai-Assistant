from __future__ import annotations

import unittest
import threading
from tempfile import TemporaryDirectory
from pathlib import Path

from voice.adapters import LocalHudEventAdapter
from voice.activation_control import activation_enabled
from voice.background_agent import ActivationDispatcher, ActivationMailbox, BackgroundAgentStatus, BackgroundClapAgent, MicrophoneFrame, PerUserActivationHost
from voice.interaction import EventName, InteractionEvent
from voice.run_background import BestEffortHudSink, FanoutEventSink, write_ready_marker


class RecordingSink:
    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.events: list[InteractionEvent] = []

    def publish(self, event: InteractionEvent) -> None:
        self.events.append(event)
        if self.fail:
            raise ConnectionError("bridge unavailable")


def push_to_talk(timestamp: float = 1.0) -> InteractionEvent:
    return InteractionEvent(
        EventName.VOICE_WAKE_DETECTED, timestamp, "push-to-talk-hotkey", {"activation_method": "push_to_talk"},
    )


class NoMicrophone:
    def __call__(self):
        raise AssertionError("passive listening must not open the microphone in Quiet Mode")


class QuietModeTests(unittest.TestCase):
    """Live gate 2026-11-27: in Quiet Mode Alt+Space did nothing, although the HUD said to use it."""

    def test_alt_space_is_accepted_and_delivered_while_passive_listening_is_paused(self):
        sink = RecordingSink()
        agent = BackgroundClapAgent(
            NoMicrophone(), object(), sink,
            activation_enabled=lambda: False,  # Quiet Mode: no wake word or claps
            manual_enabled=lambda: True,       # Voice switch on
        )
        event = push_to_talk()
        self.assertTrue(agent.request_activation(event))
        self.assertIs(agent.poll_once(), event)
        self.assertEqual(sink.events, [event])
        self.assertTrue(agent.activation_pending)

    def test_alt_space_is_delivered_by_the_running_agent_in_quiet_mode(self):
        sink = RecordingSink()
        agent = BackgroundClapAgent(
            NoMicrophone(), object(), sink, activation_enabled=lambda: False, manual_enabled=lambda: True,
        )
        stop = threading.Event()
        thread = threading.Thread(target=agent.run, args=(stop,), daemon=True)
        thread.start()
        try:
            self.assertEqual(agent.wait_until_started(2.0), BackgroundAgentStatus.READY)
            event = push_to_talk()
            self.assertTrue(agent.request_activation(event))
            for _ in range(100):
                if sink.events:
                    break
                threading.Event().wait(0.01)
            self.assertEqual(sink.events, [event])
        finally:
            stop.set()
            thread.join(2.0)

    def test_alt_space_is_still_refused_when_voice_is_switched_off(self):
        sink = RecordingSink()
        agent = BackgroundClapAgent(
            NoMicrophone(), object(), sink, activation_enabled=lambda: False, manual_enabled=lambda: False,
        )
        self.assertFalse(agent.request_activation(push_to_talk()))
        self.assertIsNone(agent.poll_once())
        self.assertEqual(sink.events, [])

    def test_dispatcher_passes_push_to_talk_but_not_the_wake_word_in_quiet_mode(self):
        handled = []

        class Controller:
            def handle(self, event):
                handled.append(event)
                return None

        mailbox = ActivationMailbox()
        dispatcher = ActivationDispatcher(
            mailbox, Controller(), activation_enabled=lambda: False, manual_enabled=lambda: True,
        )
        wake = InteractionEvent(EventName.VOICE_WAKE_DETECTED, 1.0, "wake")
        hotkey = push_to_talk(2.0)
        mailbox.publish(wake)
        mailbox.publish(hotkey)
        dispatcher.dispatch_once(0.1)
        dispatcher.dispatch_once(0.1)
        self.assertEqual(handled, [hotkey])


class BackgroundRuntimeTests(unittest.TestCase):
    def test_rejected_event_does_not_release_a_queued_wake_microphone_pause(self):
        stop = threading.Event()
        mailbox = ActivationMailbox()
        rejected = InteractionEvent(EventName.ACTIVATION_REJECTED, 1.0, "microphone")
        wake = InteractionEvent(EventName.VOICE_WAKE_DETECTED, 2.0, "wake")
        mailbox.publish(rejected)
        mailbox.publish(wake)

        class Observer:
            def start(self): pass
            def stop(self): pass

        class Agent:
            activation_pending = True  # Capture paused for the queued wake.
            status = BackgroundAgentStatus.READY
            detector = object()
            resumes = 0
            def run(self, stop_event): stop_event.wait()
            def wait_until_started(self, timeout): return BackgroundAgentStatus.READY
            def close(self): pass
            def resume(self):
                self.resumes += 1
                self.activation_pending = False

        agent = Agent()
        test_case = self
        handled = []

        class Controller:
            def handle(self, event):
                test_case.assertEqual(agent.resumes, 0,
                    "background capture resumed before the queued wake was handled")
                handled.append(event)
                stop.set()
                return None

        dispatcher = ActivationDispatcher(mailbox, Controller())
        PerUserActivationHost(Observer(), agent, dispatcher).run(stop)
        self.assertEqual(handled, [wake])
        self.assertEqual(agent.resumes, 1)

    def test_idle_poll_does_not_resume_microphone_for_a_new_queued_activation(self):
        stop = threading.Event()
        class Observer:
            def start(self): pass
            def stop(self): pass
        class Agent:
            activation_pending = False
            status = BackgroundAgentStatus.READY
            detector = object()
            resumes = 0
            def run(self, stop_event): stop_event.wait()
            def wait_until_started(self, timeout): return BackgroundAgentStatus.READY
            def close(self): pass
            def resume(self): self.resumes += 1
        class Dispatcher:
            event_received = False
            def dispatch_once(self, timeout): return None
        agent = Agent()
        def idle():
            agent.activation_pending = True  # Hotkey/wake arrives while an HTTP poll finishes.
            stop.set()
        PerUserActivationHost(Observer(), agent, Dispatcher(), on_idle=idle).run(stop)
        self.assertEqual(agent.resumes, 0)

    def test_shutdown_closes_microphone_only_on_capture_thread_after_read(self):
        stop = threading.Event()
        reading = threading.Event()
        state = {"in_read": False, "overlap": False, "close_threads": [], "reset_overlap": False}

        class Observer:
            def start(self): pass
            def stop(self): pass

        class Source:
            def open(self): pass
            def read(self):
                state["in_read"] = True
                reading.set()
                stop.wait(0.5)  # A blocking PortAudio read still in progress at shutdown.
                threading.Event().wait(0.05)
                state["in_read"] = False
                return MicrophoneFrame([0.0], 16_000, 1.0)
            def close(self):
                state["close_threads"].append(threading.current_thread().name)
                if state["in_read"]:
                    state["overlap"] = True

        class Detector:
            def process_samples(self, *args): return None
            def reset(self):
                if state["in_read"]:
                    state["reset_overlap"] = True

        class Dispatcher:
            event_received = False
            def activation_enabled(self): return True
            def dispatch_once(self, timeout): return None

        agent = BackgroundClapAgent(lambda: Source(), Detector(), RecordingSink())
        def idle():
            if reading.wait(1):
                stop.set()
        PerUserActivationHost(Observer(), agent, Dispatcher(), on_idle=idle).run(stop)
        self.assertFalse(state["overlap"], "microphone closed during an in-flight read")
        self.assertFalse(state["reset_overlap"], "detector reset during an in-flight read")
        self.assertEqual(state["close_threads"], ["BakshiClapDetector"])

    def test_stage_timing_log_rotates_with_bounded_backups(self) -> None:
        from voice.run_background import stage_logger
        with TemporaryDirectory() as directory:
            logger = stage_logger(Path(directory))
            handler = logger.handlers[0]
            try:
                handler.maxBytes = 100
                for _ in range(40):
                    logger.info("stage=transcription duration_ms=123")
            finally:
                handler.close()
            self.assertEqual(len(list(Path(directory).glob("voice-timings.log*"))), 4)

    def test_latency_intervals_require_observed_endpoints_in_the_same_turn(self) -> None:
        from voice.turn_control import TurnLatencySession
        stages = {}
        tick = iter((0, 1, 2, 3, 4, 5))
        turn = TurnLatencySession(stages.__setitem__, clock=lambda: next(tick))
        for mark in ("last_user_speech", "final_transcript", "first_text_delta", "first_audio_write", "completion"):
            turn.mark(mark)
        self.assertEqual(stages["speech_end_to_audio_write"], 3000)
        self.assertEqual(stages["first_delta_to_audio_write"], 1000)
        stages.clear()
        TurnLatencySession(stages.__setitem__).mark("completion")
        self.assertNotIn("speech_end_to_audio_write", stages)

    def test_tts_warmup_starts_once_only_after_voice_is_enabled(self) -> None:
        state = {"enabled": False, "warmups": 0}
        stop = threading.Event()
        warmed = threading.Event()

        class Observer:
            def start(self):
                pass

            def stop(self):
                pass

        class Agent:
            activation_pending = False
            status = BackgroundAgentStatus.READY
            detector = object()

            def run(self, stop_event):
                stop_event.wait()

            def wait_until_started(self, _timeout):
                return BackgroundAgentStatus.READY

            def close(self):
                pass

        class Dispatcher:
            event_received = False
            def activation_enabled(self):
                return state["enabled"]

            def dispatch_once(self, timeout):
                stop.wait(timeout)

        def warmup():
            state["warmups"] += 1
            warmed.set()

        host = PerUserActivationHost(Observer(), Agent(), Dispatcher(), warmup=warmup)
        worker = threading.Thread(target=host.run, args=(stop,))
        worker.start()
        try:
            self.assertFalse(warmed.wait(0.15))
            state["enabled"] = True
            self.assertTrue(warmed.wait(1))
            state["enabled"] = False
            state["enabled"] = True
            self.assertEqual(state["warmups"], 1)
        finally:
            stop.set()
            worker.join(1)
        self.assertFalse(worker.is_alive())

    def test_activation_setting_defaults_on_and_damaged_state_fails_quiet(self) -> None:
        with TemporaryDirectory() as directory:
            control = Path(directory) / "control.json"
            self.assertTrue(activation_enabled(control))
            control.write_text('{"enabled": false}', encoding="utf-8")
            self.assertFalse(activation_enabled(control))
            control.write_text("broken", encoding="utf-8")
            self.assertFalse(activation_enabled(control))

    def test_off_switch_releases_microphone_and_prevents_activation(self) -> None:
        state = {"enabled": True}
        sources = []

        class Source:
            closed = False

            def open(self):
                pass

            def read(self):
                return MicrophoneFrame([0.0] * 512, 16_000, 1.0)

            def close(self):
                self.closed = True

        class Detector:
            resets = 0

            def process_samples(self, samples, sample_rate, timestamp):
                return None

            def reset(self):
                self.resets += 1

        def source_factory():
            source = Source()
            sources.append(source)
            return source

        detector = Detector()
        agent = BackgroundClapAgent(
            source_factory, detector, RecordingSink(),
            activation_enabled=lambda: state["enabled"],
        )
        agent.poll_once()
        self.assertEqual(agent.status, BackgroundAgentStatus.READY)
        state["enabled"] = False
        self.assertIsNone(agent.poll_once())
        self.assertTrue(sources[0].closed)
        self.assertEqual(detector.resets, 1)
        state["enabled"] = True
        agent.poll_once()
        self.assertEqual(len(sources), 2)
        agent.close()

    def test_disabled_host_reports_ready_without_opening_microphone(self) -> None:
        opened = []
        agent = BackgroundClapAgent(
            lambda: opened.append(True),
            object(),
            RecordingSink(),
            activation_enabled=lambda: False,
        )
        stop = threading.Event()
        worker = threading.Thread(target=agent.run, args=(stop,))
        worker.start()
        try:
            self.assertEqual(agent.wait_until_started(1), BackgroundAgentStatus.READY)
            self.assertEqual(opened, [])
        finally:
            stop.set()
            worker.join(1)

    def test_ready_marker_is_created_atomically(self) -> None:
        with TemporaryDirectory() as directory:
            marker = Path(directory) / "nested" / "activation.ready"
            write_ready_marker(marker)
            self.assertEqual(marker.read_text(encoding="utf-8"), "ready\n")
            self.assertEqual(list(marker.parent.glob("*.tmp")), [])

    def test_fanout_keeps_one_normalized_event_for_activation_and_hud(self) -> None:
        left = RecordingSink()
        right = RecordingSink()
        event = InteractionEvent(EventName.CLAP_DOUBLE_DETECTED, 1.0, "test", {"interval_ms": 300})
        FanoutEventSink((left, right)).publish(event)
        self.assertEqual(left.events, [event])
        self.assertEqual(right.events, [event])

    def test_hud_network_failure_is_best_effort_and_unsafe_events_are_not_sent(self) -> None:
        class FailingAdapter(LocalHudEventAdapter):
            def __init__(self) -> None:
                pass

            def publish(self, event: InteractionEvent) -> None:
                raise ConnectionError("offline")

        sink = BestEffortHudSink(FailingAdapter())
        sink.publish(InteractionEvent(EventName.VOICE_LISTENING, 2.0, "test", {"active": True}))
        self.assertIsInstance(sink.last_error, ConnectionError)
        sink.publish(InteractionEvent(EventName.AUTH_CHALLENGE_ISSUED, 3.0, "test"))
        self.assertIsInstance(sink.last_error, ConnectionError)


class PushToTalkStopsAnswerTests(unittest.TestCase):
    def test_alt_space_stops_a_thinking_or_speaking_answer_and_starts_listening_otherwise(self) -> None:
        from voice.run_background import push_to_talk
        from voice.state import VoiceState

        for state, expected in (
            (VoiceState.PROCESSING, "stop"), (VoiceState.SPEAKING, "stop"),
            (VoiceState.LISTENING_FOR_WAKE_WORD, "start"), (VoiceState.IDLE, "start"),
            (VoiceState.LISTENING, "start"),
        ):
            calls: list[str] = []
            push_to_talk(state, "event", lambda _event: calls.append("start"), lambda: calls.append("stop"))
            self.assertEqual(calls, [expected], state)


if __name__ == "__main__":
    unittest.main()


class QueuedHudSinkTests(unittest.TestCase):
    def test_visual_updates_never_wait_for_a_slow_hud_and_a_cancel_arrives_after_them(self) -> None:
        # Reliability sprint P2-16: 7 updates x 50 ms used to delay the first word by ~355 ms.
        import time

        from voice.run_background import QueuedHudSink

        delivered: list[str] = []

        class SlowHud:
            def publish(self, event: InteractionEvent) -> None:
                time.sleep(0.05)
                delivered.append(event.name.value)

        sink = QueuedHudSink(SlowHud())
        started = time.monotonic()
        for name in (EventName.VOICE_LISTENING, EventName.VOICE_TRANSCRIBING, EventName.VOICE_THINKING,
                     EventName.VOICE_SPEAKING, EventName.VOICE_THINKING, EventName.VOICE_SPEAKING, EventName.VOICE_LISTENING):
            sink.publish(InteractionEvent(name, 1.0, "test", {"active": True}))
        self.assertLess(time.monotonic() - started, 0.05, "speech is not held up")
        sink.publish(InteractionEvent(EventName.VOICE_CANCELLED, 2.0, "voice", {"reason": "user_stop"}))
        self.assertEqual(delivered[-1], "voice.cancelled", "the cancel waited for, and came after, every update")
        self.assertEqual(len(delivered), 8)

    def test_a_backed_up_hud_drops_visual_updates_only(self) -> None:
        import threading

        from voice.run_background import QueuedHudSink

        gate = threading.Event()
        delivered: list[str] = []

        class StuckHud:
            def publish(self, event: InteractionEvent) -> None:
                gate.wait(5)
                delivered.append(event.name.value)

        sink = QueuedHudSink(StuckHud(), max_pending=2, wait_seconds=0.2)
        for _ in range(6):
            sink.publish(InteractionEvent(EventName.VOICE_AUDIO_LEVEL, 1.0, "test", {"level": 0.1}))
        self.assertGreaterEqual(sink.dropped, 3)
        gate.set()
        sink.publish(InteractionEvent(EventName.VOICE_CANCELLED, 2.0, "voice", {"reason": "user_stop"}))
        self.assertIn("voice.cancelled", delivered)
