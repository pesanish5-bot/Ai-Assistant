from __future__ import annotations

import math
import threading
import time
import unittest
from pathlib import Path

import numpy as np

from voice.barge_in import (
    BLOCK_SIZE,
    SAMPLE_RATE,
    BargeInDetector,
    BargeInMonitor,
    BargeInPolicy,
    is_stop_phrase,
    looks_like_echo,
)
from voice.conversation import (
    ConversationMode,
    DoubleClapListeningSession,
    LocalConversationalVoicePipeline,
    UtteranceTimeoutError,
    VoicePipelineError,
    VoicePipelineStage,
)
from voice.interaction import InteractionEvent, TtsPlaybackGate
from voice.state import VoiceState, VoiceStateMachine
from voice.turn_control import TurnControl


BLOCK_SECONDS = BLOCK_SIZE / SAMPLE_RATE


def speech_envelope(t: float, level: float = 0.2) -> float:
    """A speech-like loudness contour: syllables with short pauses between words."""

    syllable = 0.55 + 0.45 * math.sin(2 * math.pi * 4.0 * t)
    pause = 0.0 if (t % 1.7) > 1.45 else 1.0
    return level * syllable * pause


def simulate(
    detector: BargeInDetector,
    *,
    seconds: float,
    echo_gain: float,
    echo_delay: float = 0.3,
    playback_level: float = 0.2,
    noise: float = 0.0008,
    user: callable = lambda t: 0.0,
    lead_in: float = 0.4,
    playing: callable = lambda t: True,
) -> float | None:
    """Run one reply through the detector. Returns the time of the trigger, if any.

    ``lead_in`` is the quiet stretch before audio reaches the speaker (synthesis
    time), during which the detector measures the room.
    """

    detector.reset()
    steps = round((lead_in + seconds) / BLOCK_SECONDS)
    for index in range(steps):
        now = index * BLOCK_SECONDS
        t = now - lead_in
        if t >= 0 and playing(t):
            detector.note_playback(speech_envelope(t, playback_level), now)
        echo_time = t - echo_delay
        echo = echo_gain * speech_envelope(echo_time, playback_level) if echo_time >= 0 and playing(echo_time) else 0.0
        mic = math.sqrt(echo ** 2 + noise ** 2 + user(t) ** 2)
        if detector.observe(mic, now, BLOCK_SECONDS):
            return t
    return None


class BargeInDetectorTests(unittest.TestCase):
    def test_own_voice_through_the_speaker_never_triggers(self) -> None:
        for gain, delay in [(0.05, 0.1), (0.2, 0.3), (0.5, 0.45), (1.0, 0.25)]:
            with self.subTest(gain=gain, delay=delay):
                detector = BargeInDetector()
                self.assertIsNone(simulate(detector, seconds=25, echo_gain=gain, echo_delay=delay))
                self.assertIsNone(simulate(detector, seconds=25, echo_gain=gain, echo_delay=delay))
                self.assertAlmostEqual(detector.echo_gain or 0.0, gain, delta=gain * 0.35)

    def test_user_speaking_over_playback_triggers_quickly(self) -> None:
        detector = BargeInDetector()
        triggered = simulate(
            detector, seconds=10, echo_gain=0.15,
            user=lambda t: 0.12 if t >= 3.0 else 0.0,
        )
        self.assertIsNotNone(triggered)
        self.assertGreaterEqual(triggered, 3.0)
        self.assertLess(triggered, 3.45)

    def test_quiet_laptop_microphone_still_detects_speech_above_a_faint_echo(self) -> None:
        detector = BargeInDetector()
        triggered = simulate(
            detector, seconds=8, echo_gain=0.015, noise=0.0004,
            user=lambda t: 0.02 if t >= 2.5 else 0.0,
        )
        self.assertIsNotNone(triggered)
        self.assertLess(triggered, 3.0)

    def test_fails_safe_when_the_echo_is_as_loud_as_the_user(self) -> None:
        detector = BargeInDetector()
        # Echo peaks near 0.16 at the mic; the user at 0.12 cannot be told apart reliably.
        self.assertIsNone(simulate(
            detector, seconds=10, echo_gain=0.8,
            user=lambda t: 0.12 if t >= 3.0 else 0.0,
        ))

    def test_brief_noises_do_not_trigger(self) -> None:
        detector = BargeInDetector()
        # A door slam and a few keyboard clicks: loud, but far shorter than speech.
        clicks = {3.0, 3.03, 5.0, 6.2, 6.5}
        self.assertIsNone(simulate(
            detector, seconds=10, echo_gain=0.1,
            user=lambda t: 0.5 if any(abs(t - click) < 0.02 for click in clicks) else 0.0,
        ))

    def test_first_reply_is_not_interruptible_until_the_echo_is_measured(self) -> None:
        detector = BargeInDetector()
        early = simulate(detector, seconds=0.9, echo_gain=0.1, user=lambda t: 0.3)
        self.assertIsNone(early)

    def test_later_replies_are_interruptible_from_the_start_and_tolerate_a_volume_change(self) -> None:
        detector = BargeInDetector()
        self.assertIsNone(simulate(detector, seconds=6, echo_gain=0.1))
        # The user turned the speaker up by about 3 dB between replies.
        self.assertIsNone(simulate(detector, seconds=12, echo_gain=0.14))
        triggered = simulate(detector, seconds=6, echo_gain=0.14, user=lambda t: 0.2 if t >= 0.2 else 0.0)
        self.assertIsNotNone(triggered)
        self.assertLess(triggered, 0.8)

    def test_a_user_who_starts_softly_and_gets_louder_still_interrupts(self) -> None:
        # Owner's live test 2026-12-19: a soft "wait..." was learned as echo, so "stop" never landed.
        detector = BargeInDetector()
        self.assertIsNone(simulate(detector, seconds=8, echo_gain=0.15))
        rising = lambda t: 0.0 if t < 10.0 else 0.03 + 0.09 * min(1.0, (t - 10.0) / 0.8)
        triggered = simulate(detector, seconds=20, echo_gain=0.15, user=rising)
        self.assertIsNotNone(triggered)
        self.assertLess(triggered, 11.2)

    def test_speech_in_a_pause_between_sentences_triggers(self) -> None:
        detector = BargeInDetector()
        triggered = simulate(
            detector, seconds=10, echo_gain=0.2,
            playing=lambda t: t < 3.0 or t > 7.0,
            user=lambda t: 0.03 if 5.0 <= t < 6.0 else 0.0,
        )
        self.assertIsNotNone(triggered)
        self.assertGreaterEqual(triggered, 5.0)
        self.assertLess(triggered, 5.5)

    def test_noisy_room_raises_the_floor(self) -> None:
        detector = BargeInDetector()
        # A fan at 0.01 RMS is constant; it must not look like speech in a pause.
        self.assertIsNone(simulate(
            detector, seconds=10, echo_gain=0.05, noise=0.01,
            playing=lambda t: t < 3.0 or t > 7.0,
        ))

    def test_rejects_nonsense_settings(self) -> None:
        with self.assertRaises(ValueError):
            BargeInDetector(margin=0.5)
        with self.assertRaises(ValueError):
            BargeInDetector(hold_ms=500, window_ms=300)


class QuietCheckTests(unittest.TestCase):
    """Bakshi lowers its voice on a doubtful sound; only a sound that stays is a person."""

    def run_reply(self, detector: BargeInDetector, user=lambda t: 0.0, seconds: float = 12.0):
        """Echo as loud as speech at the microphone, following the volume Bakshi really uses."""

        detector.reset()
        blocks: list[tuple[float, float]] = []  # (when it is heard, level heard)
        dips, lowest, down = [], 1.0, False
        for index in range(round(seconds / BLOCK_SECONDS)):
            now = index * BLOCK_SECONDS
            while 0.4 + len(blocks) * 0.05 <= now:
                at = len(blocks) * 0.05
                level = speech_envelope(at, 0.2)
                detector.note_playback(level, now)
                scale = detector.playback_scale
                if scale < 1.0 and (not blocks or not down):
                    dips.append(now)
                down = scale < 1.0
                lowest = min(lowest, scale)
                blocks.append((0.7 + at, level * scale))
            heard = next((level for at, level in reversed(blocks) if at <= now < at + 0.05), 0.0)
            if detector.observe(math.sqrt(heard ** 2 + 0.0008 ** 2 + user(now) ** 2), now, BLOCK_SECONDS):
                return now, dips, lowest
        return None, dips, detector.playback_scale

    def test_a_user_a_little_louder_than_the_echo_is_heard_after_the_voice_goes_down(self) -> None:
        detector = BargeInDetector()
        self.assertEqual(self.run_reply(detector), (None, [], 1.0), "his own echo never even lowers the voice")
        at, dips, lowest = self.run_reply(detector, lambda t: speech_envelope(t * 0.8 + 0.4, 0.3) if 5.0 <= t < 8.0 else 0.0)
        self.assertIsNotNone(at)
        self.assertGreater(at, 5.0)
        self.assertLess(at, 7.5)
        self.assertEqual((len(dips), lowest), (1, 0.25))

    def test_a_noise_that_stops_brings_the_voice_back(self) -> None:
        detector = BargeInDetector()
        self.run_reply(detector)
        at, dips, scale = self.run_reply(detector, lambda t: 0.3 if 5.0 <= t < 5.2 else 0.0)
        self.assertIsNone(at)
        self.assertEqual((len(dips), scale), (1, 1.0))

    def test_key_clicks_do_nothing(self) -> None:
        detector = BargeInDetector()
        self.run_reply(detector)
        self.assertEqual(self.run_reply(detector, lambda t: 0.5 if t % 0.5 < 0.05 else 0.0), (None, [], 1.0))


class BargeInPolicyTests(unittest.TestCase):
    def test_auto_mode_raises_margin_and_disables_after_two_false_triggers_in_a_row(self) -> None:
        policy = BargeInPolicy(mode="auto", margin=2.0)
        policy.record(genuine=False)
        self.assertTrue(policy.enabled)
        self.assertAlmostEqual(policy.margin, 2.6)
        policy.record(genuine=True)
        policy.record(genuine=False)
        self.assertTrue(policy.enabled, "a genuine interruption resets the count")
        policy.record(genuine=False)
        self.assertFalse(policy.enabled)
        self.assertEqual(policy.describe()["disabledReason"], "repeated_false_triggers")
        self.assertEqual(policy.describe()["falseTriggers"], 3)

    def test_the_switch_off_lasts_minutes_not_the_whole_session(self) -> None:
        now = {"t": 100.0}
        policy = BargeInPolicy(mode="auto", clock=lambda: now["t"])
        policy.record(genuine=False)
        policy.record(genuine=False)
        now["t"] += 299
        self.assertFalse(policy.enabled)
        now["t"] += 2
        self.assertTrue(policy.enabled)
        policy.record(genuine=False)
        self.assertTrue(policy.enabled, "it starts counting again from zero")

    def test_on_mode_never_disables_and_off_mode_never_runs(self) -> None:
        forced = BargeInPolicy(mode="on")
        for _ in range(10):
            forced.record(genuine=False)
        self.assertTrue(forced.enabled)
        self.assertLessEqual(forced.margin, forced.max_margin)
        self.assertFalse(BargeInPolicy(mode="off").enabled)
        with self.assertRaises(ValueError):
            BargeInPolicy(mode="sometimes")


class TextGuardTests(unittest.TestCase):
    def test_stop_phrases(self) -> None:
        for phrase in ["stop", "Stop.", "Bakshi, stop", "okay stop", "wait", "hold on", "that's enough", "be quiet please", "never mind"]:
            self.assertTrue(is_stop_phrase(phrase), phrase)
        for phrase in ["stop the build and run the tests", "wait for the download then open it", "what is a stop codon", ""]:
            self.assertFalse(is_stop_phrase(phrase), phrase)

    def test_echo_of_the_reply_is_recognized_but_real_requests_are_not(self) -> None:
        reply = "The tests finished with two failures in the voice module. Would you like me to show the output?"
        self.assertTrue(looks_like_echo("two failures in the voice module", reply))
        self.assertTrue(looks_like_echo("Would you like me to show", reply))
        self.assertTrue(looks_like_echo("failures", reply))
        self.assertFalse(looks_like_echo("open VS Code instead", reply))
        self.assertFalse(looks_like_echo("show me the first failure in detail", reply))
        self.assertFalse(looks_like_echo("stop", "Press stop to end the timer."))
        self.assertFalse(looks_like_echo("anything", ""))

    def test_a_run_of_stop_words_is_still_a_stop(self) -> None:
        # Reliability sprint P1-4: people say "wait, stop" or "stop stop", not one word.
        for phrase in ["wait, stop", "stop stop", "Stop. Stop!", "bas, ruk jao", "okay okay stop", "চুপ, থামো", "रुको रुको"]:
            self.assertTrue(is_stop_phrase(phrase), phrase)
        for phrase in ["stop the timer", "wait, what time is it", "stop stop the music app"]:
            self.assertFalse(is_stop_phrase(phrase), phrase)

    def test_a_one_word_answer_to_the_reply_is_not_echo_after_playback(self) -> None:
        # Reliability sprint P1-6: "Say yes." / "Hindi or Bengali?" then "Yes" / "Bengali".
        self.assertFalse(looks_like_echo("Yes", "Shall I open it? Say yes.", allow_short_answers=True))
        self.assertFalse(looks_like_echo("Bengali", "Hindi or Bengali?", allow_short_answers=True))
        self.assertFalse(looks_like_echo("হ্যাঁ", "খুলব? হ্যাঁ বলো।", allow_short_answers=True))
        # Still echo: a statement's word, or any one word while Bakshi is speaking (strict default).
        self.assertTrue(looks_like_echo("sunny", "The weather is sunny.", allow_short_answers=True))
        self.assertTrue(looks_like_echo("Yes", "Shall I open it? Say yes."))

    def test_bengali_and_hindi_stop_phrases(self) -> None:
        for phrase in ["থামো", "চুপ করো।", "বকশী, থামো", "আর না", "रुको", "बस करो", "बख्शी, चुप हो जाओ", "ruko", "chup koro please"]:
            self.assertTrue(is_stop_phrase(phrase), phrase)
        for phrase in ["থামো না, আরেকটু বলো তো কালকের প্ল্যান", "बस स्टॉप कहाँ है", "রুটিন বানাও"]:
            self.assertFalse(is_stop_phrase(phrase), phrase)

    def test_bengali_and_hindi_echo_is_recognized(self) -> None:
        bengali = "ঠিক আছে, এখন বাংলায় বলি। তোমার দিন কেমন গেলো?"
        self.assertTrue(looks_like_echo("তোমার দিন কেমন গেলো", bengali))
        self.assertTrue(looks_like_echo("এখন বাংলায় বলি", bengali))
        self.assertFalse(looks_like_echo("কালকের পরীক্ষার রুটিন বানাও", bengali))
        hindi = "ठीक है, मैं कल सुबह आठ बजे याद दिला दूँगा।"
        self.assertTrue(looks_like_echo("कल सुबह आठ बजे याद दिला", hindi))
        self.assertFalse(looks_like_echo("मौसम कैसा है आज", hindi))
        # Mixed: English words inside a Bengali reply still count.
        self.assertTrue(looks_like_echo("beta version পর্যন্ত পৌঁছানো", "এইটাকে একটা beta version পর্যন্ত পৌঁছানো দরকার।"))


class ScriptedStream:
    """A microphone that plays back a scripted level for each block."""

    def __init__(self, levels: list[float], on_block=None) -> None:
        self.levels = list(levels)
        self.index = 0
        self.on_block = on_block
        self.closed = False

    def read(self, frames: int):
        if self.index >= len(self.levels):
            time.sleep(0.01)
            level = 0.0
        else:
            level = self.levels[self.index]
        if self.on_block is not None:
            self.on_block(self.index)
        self.index += 1
        return np.full((frames, 1), level, dtype=np.float32), False

    def stop(self) -> None:
        pass

    def close(self) -> None:
        self.closed = True


class BargeInMonitorTests(unittest.TestCase):
    def _monitor(self, levels: list[float], playback_level: float = 0.2, **kwargs):
        clock = {"now": 0.0}
        fired = threading.Event()
        holder: dict[str, BargeInMonitor] = {}

        def on_block(index: int) -> None:
            clock["now"] = index * BLOCK_SECONDS
            if index >= 10:  # speaker starts after a short quiet lead-in
                holder["monitor"].note_playback(playback_level)

        stream = ScriptedStream(levels, on_block)
        monitor = BargeInMonitor(
            BargeInDetector(),
            on_barge_in=fired.set,
            open_stream=lambda device: stream,
            clock=lambda: clock["now"],
            **kwargs,
        )
        holder["monitor"] = monitor
        return monitor, stream, fired

    def test_trigger_hands_over_preroll_and_live_audio_then_releases_the_microphone(self) -> None:
        echo = [0.0005] * 10 + [0.02] * 60       # lead-in, then steady echo (gain 0.1)
        speech = [0.2] * 40                        # the user talks over it
        monitor, stream, fired = self._monitor(echo + speech)
        monitor.start()
        self.assertTrue(fired.wait(5.0))
        self.assertTrue(monitor.triggered)

        blocks = [monitor.read() for _ in range(20)]
        self.assertTrue(all(block is not None and len(block) == BLOCK_SIZE for block in blocks))
        levels = [float(block[0]) for block in blocks]
        # The hand-off starts before the trigger point, so the first words are kept.
        self.assertIn(0.2, [round(level, 3) for level in levels])
        self.assertGreaterEqual(sum(1 for level in levels if level > 0.1), 8)

        monitor.close()
        self.assertTrue(stream.closed)
        self.assertIsNone(monitor.read())

    def test_echo_only_never_fires_and_close_releases_the_microphone(self) -> None:
        monitor, stream, fired = self._monitor([0.0005] * 10 + [0.02] * 200)
        monitor.start()
        deadline = time.time() + 5.0
        while stream.index < 210 and time.time() < deadline:
            time.sleep(0.01)
        monitor.close()
        self.assertFalse(fired.is_set())
        self.assertFalse(monitor.triggered)
        self.assertTrue(stream.closed)

    def test_microphone_failure_is_contained(self) -> None:
        def broken(device):
            raise OSError("device busy")

        monitor = BargeInMonitor(BargeInDetector(), on_barge_in=lambda: None, open_stream=broken)
        monitor.start()
        monitor.close()
        self.assertEqual(monitor.failure, "OSError")
        self.assertFalse(monitor.triggered)

    def test_recording_stops_when_the_session_is_no_longer_allowed(self) -> None:
        allowed = {"value": True}
        monitor, stream, fired = self._monitor(
            [0.0005] * 10 + [0.02] * 60 + [0.2] * 400,
            capture_allowed=lambda: allowed["value"],
        )
        monitor.start()
        self.assertTrue(fired.wait(5.0))
        allowed["value"] = False
        deadline = time.time() + 5.0
        while not stream.closed and time.time() < deadline:
            time.sleep(0.01)
        self.assertTrue(stream.closed, "a locked session must release the microphone")
        monitor.close()


# ---------------------------------------------------------------------------
# Pipeline integration
# ---------------------------------------------------------------------------


class Sink:
    def __init__(self) -> None:
        self.events: list[InteractionEvent] = []

    def publish(self, event: InteractionEvent) -> None:
        self.events.append(event)


class HandoffCapture:
    """Capture fake that records whether audio came from a hand-off or a fresh stream."""

    def __init__(self, handoff_error: Exception | None = None, capture_error: Exception | None = None) -> None:
        self.handoff_error = handoff_error
        self.capture_error = capture_error
        #: Number of fresh-microphone captures that succeed before ``capture_error`` applies.
        self.successful_captures = 0
        self.calls: list[str] = []

    def capture(self, destination: Path, *, timeout_seconds: float | None = None) -> None:
        self.calls.append("microphone")
        if self.capture_error and self.calls.count("microphone") > self.successful_captures:
            raise self.capture_error
        destination.write_bytes(b"audio")

    def capture_from(self, source, destination: Path, *, timeout_seconds: float | None = None) -> None:
        self.calls.append("handoff")
        if self.handoff_error:
            raise self.handoff_error
        destination.write_bytes(b"audio")


class ScriptedStt:
    def __init__(self, *transcripts: str) -> None:
        self.transcripts = list(transcripts)

    def transcribe(self, audio_path: Path) -> str:
        return self.transcripts.pop(0)


class Core:
    def __init__(self, response: str = "The tests finished with two failures in the voice module.") -> None:
        self.response = response
        self.messages: list[str] = []

    def execute(self, message: str) -> str:
        self.messages.append(message)
        return self.response


class FakeMonitor:
    def __init__(self, on_barge_in) -> None:
        self.detector = BargeInDetector()
        self.on_barge_in = on_barge_in
        self.started = False
        self.closed = False
        self.failure = None
        self._triggered = False

    @property
    def triggered(self) -> bool:
        return self._triggered

    def start(self) -> None:
        self.started = True

    def note_playback(self, rms: float) -> None:
        pass

    def fire(self) -> None:
        self._triggered = True
        self.on_barge_in()

    def read(self):
        return None

    def close(self) -> None:
        self.closed = True


class InterruptibleTts:
    """Speaks instantly unless told that the user interrupts a given utterance."""

    def __init__(self, control: TurnControl) -> None:
        self.control = control
        self.on_playback_level = None
        self.spoken: list[str] = []
        self.interrupt_on: set[int] = set()
        self.monitors: list[FakeMonitor] = []

    def speak(self, text: str) -> None:
        index = len(self.spoken)
        self.spoken.append(text)
        if index in self.interrupt_on:
            self.monitors[-1].fire()
        if self.control.is_cancelled():
            raise VoicePipelineError(VoicePipelineStage.TTS, "playback stopped")


def build(*, stt: ScriptedStt, capture: HandoffCapture | None = None, policy: BargeInPolicy | None = None, core: Core | None = None,
          timings: list[tuple[str, int]] | None = None):
    control = TurnControl()
    tts = InterruptibleTts(control)

    def monitor_factory(on_barge_in):
        monitor = FakeMonitor(on_barge_in)
        tts.monitors.append(monitor)
        return monitor

    machine = VoiceStateMachine(strict=True)
    pipeline = LocalConversationalVoicePipeline(
        capture=capture or HandoffCapture(),
        stt=stt,
        core=core or Core(),
        tts=tts,
        events=Sink(),
        tts_gate=TtsPlaybackGate(post_playback_ms=650),
        turn_control=control,
        barge_in=policy or BargeInPolicy(),
        barge_in_monitor=monitor_factory,
        state_machine=machine,
        idle_state=lambda: VoiceState.LISTENING_FOR_WAKE_WORD,
        timing_reporter=None if timings is None else (lambda stage, ms: timings.append((stage, ms))),
    )
    return pipeline, tts, machine


class PipelineBargeInTests(unittest.TestCase):
    def test_interrupting_a_reply_stops_it_and_the_next_request_comes_from_the_same_audio(self) -> None:
        core = Core()
        pipeline, tts, machine = build(stt=ScriptedStt("Bakshi, run the tests", "open notepad instead"), core=core)
        tts.interrupt_on = {0}

        first = pipeline.run_once(ConversationMode.WAKE_WORD)
        self.assertTrue(first.cancelled)
        self.assertTrue(first.barge_in)
        self.assertIs(machine.state, VoiceState.INTERRUPTED)
        self.assertFalse(tts.monitors[0].closed, "the microphone stays open for the interruption")

        second = pipeline.run_once(ConversationMode.DIRECT, capture_timeout_seconds=8.0)
        self.assertEqual(pipeline.capture.calls, ["microphone", "handoff"])
        self.assertEqual(second.command, "open notepad instead")
        self.assertEqual(core.messages, ["run the tests", "open notepad instead"])
        self.assertFalse(second.barge_in)
        self.assertTrue(tts.monitors[0].closed)
        self.assertEqual(pipeline.barge_in.total_triggers, 1)
        self.assertEqual(pipeline.barge_in.total_false, 0)
        self.assertEqual(machine.invalid_transitions, 0)

    def test_the_time_from_hearing_the_user_to_silence_is_logged(self) -> None:
        timings: list[tuple[str, int]] = []
        pipeline, tts, _ = build(stt=ScriptedStt("Bakshi, run the tests"), timings=timings)
        tts.interrupt_on = {0}
        pipeline.run_once(ConversationMode.WAKE_WORD)
        stages = [stage for stage, _ms in timings]
        self.assertIn("barge_in_detected", stages)
        stop = [ms for stage, ms in timings if stage == "barge_in_stop"]
        self.assertEqual(len(stop), 1)
        self.assertGreaterEqual(stop[0], 0)
        self.assertLess(stages.index("barge_in_detected"), stages.index("barge_in_stop"))

    def test_saying_stop_just_silences_bakshi_without_a_new_model_request(self) -> None:
        core = Core()
        pipeline, tts, _ = build(stt=ScriptedStt("Bakshi, explain the fallback chain", "Bakshi, stop."), core=core)
        tts.interrupt_on = {0}
        pipeline.run_once(ConversationMode.WAKE_WORD)
        spoken_before = len(tts.spoken)

        result = pipeline.run_once(ConversationMode.DIRECT, capture_timeout_seconds=8.0)
        self.assertTrue(result.accepted)
        self.assertIsNone(result.response)
        self.assertEqual(core.messages, ["explain the fallback chain"])
        self.assertEqual(len(tts.spoken), spoken_before)

    def test_bakshis_own_echo_is_discarded_and_listening_continues_normally(self) -> None:
        core = Core("The tests finished with two failures in the voice module.")
        pipeline, tts, _ = build(
            stt=ScriptedStt("Bakshi, run the tests", "two failures in the voice module", "thanks"),
            core=core,
        )
        tts.interrupt_on = {0}
        pipeline.run_once(ConversationMode.WAKE_WORD)

        result = pipeline.run_once(ConversationMode.DIRECT, capture_timeout_seconds=8.0)
        self.assertEqual(pipeline.capture.calls, ["microphone", "handoff", "microphone"])
        self.assertEqual(result.command, "thanks")
        self.assertNotIn("two failures in the voice module", core.messages)
        self.assertEqual(pipeline.barge_in.total_false, 1)
        self.assertGreater(pipeline.barge_in.margin, 2.2)

    def test_two_false_triggers_in_a_row_switch_barge_in_off(self) -> None:
        capture = HandoffCapture(handoff_error=UtteranceTimeoutError("silence"))
        pipeline, tts, _ = build(
            stt=ScriptedStt("Bakshi, one", "two", "three", "four"),
            capture=capture,
        )
        tts.interrupt_on = {0, 1}
        pipeline.run_once(ConversationMode.WAKE_WORD)
        pipeline.run_once(ConversationMode.DIRECT, capture_timeout_seconds=8.0)   # false trigger 1, reply interrupted again
        pipeline.run_once(ConversationMode.DIRECT, capture_timeout_seconds=8.0)   # false trigger 2
        self.assertFalse(pipeline.barge_in.enabled)
        monitors_before = len(tts.monitors)
        pipeline.run_once(ConversationMode.DIRECT, capture_timeout_seconds=8.0)
        self.assertEqual(len(tts.monitors), monitors_before, "no monitor is started once disabled")

    def test_no_monitor_without_an_echo_reference_or_when_configured_off(self) -> None:
        pipeline, tts, _ = build(stt=ScriptedStt("Bakshi, hello"), policy=BargeInPolicy(mode="off"))
        pipeline.run_once(ConversationMode.WAKE_WORD)
        self.assertEqual(tts.monitors, [])

        pipeline, tts, _ = build(stt=ScriptedStt("Bakshi, hello"))
        del tts.on_playback_level
        pipeline.run_once(ConversationMode.WAKE_WORD)
        self.assertEqual(tts.monitors, [])

    def test_uninterrupted_reply_closes_the_monitor_and_ends_in_speaking_state(self) -> None:
        pipeline, tts, machine = build(stt=ScriptedStt("Bakshi, hello"))
        result = pipeline.run_once(ConversationMode.WAKE_WORD)
        self.assertFalse(result.barge_in)
        self.assertTrue(tts.monitors[0].started)
        self.assertTrue(tts.monitors[0].closed)
        self.assertIsNone(tts.on_playback_level)
        self.assertEqual(
            [change.current for change in machine.history()],
            [VoiceState.LISTENING, VoiceState.PROCESSING, VoiceState.SPEAKING],
        )
        pipeline.settle()
        self.assertIs(machine.state, VoiceState.LISTENING_FOR_WAKE_WORD)

    def test_session_listens_immediately_after_an_interruption_and_does_not_spend_a_follow_up(self) -> None:
        pipeline, tts, machine = build(
            stt=ScriptedStt("Bakshi, run the tests", "what failed", "goodbye"),
        )
        tts.interrupt_on = {0}
        sleeps: list[float] = []
        session = DoubleClapListeningSession(pipeline, max_follow_ups=1, sleeper=sleeps.append)
        session.start(1.0)
        # Turn 2 follows the interruption with no echo-guard wait and without using
        # the single allowed follow-up; turn 3 is that follow-up, after the wait.
        self.assertEqual(pipeline.capture.calls, ["microphone", "handoff", "microphone"])
        self.assertEqual(sleeps, [0.65])
        self.assertIs(machine.state, VoiceState.LISTENING_FOR_WAKE_WORD)
        self.assertEqual(machine.invalid_transitions, 0)

    def test_session_end_releases_a_pending_hand_off(self) -> None:
        pipeline, tts, _ = build(stt=ScriptedStt("Bakshi, run the tests"))
        tts.interrupt_on = {0}
        session = DoubleClapListeningSession(pipeline, max_follow_ups=0, sleeper=lambda _: None)
        # With no follow-ups allowed the interruption still gets one listen; make it silent.
        pipeline.capture.handoff_error = UtteranceTimeoutError("silence")
        pipeline.capture.capture_error = UtteranceTimeoutError("silence")
        pipeline.capture.successful_captures = 1
        session.start(1.0)
        self.assertEqual(pipeline.capture.calls, ["microphone", "handoff", "microphone"])
        self.assertEqual(len(tts.monitors), 1)
        self.assertTrue(tts.monitors[0].closed)
        self.assertIsNone(pipeline._handoff)


if __name__ == "__main__":
    unittest.main()
