"""Bakshi keeps listening while it thinks (owner, 2026-12-24: cut off mid-sentence, "stop" not heard)."""

from __future__ import annotations

import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from voice.barge_in import is_stop_phrase
from voice.conversation import (
    ConversationMode, DoubleClapListeningSession, LocalConversationalVoicePipeline, UnclearSpeechError,
    UtteranceTimeoutError, VoicePipelineError, VoicePipelineStage,
)
from voice.interaction import TtsPlaybackGate
from voice.state import VoiceState, VoiceStateMachine
from voice.tests.test_barge_in import Sink
from voice.turn_control import TurnControl


class Room:
    """What is said while Bakshi thinks: one entry per recording; None is a cough, "" is silence."""

    def __init__(self, *said: str | None, talk_seconds: float = 0.02) -> None:
        self.said = list(said)
        self.talk_seconds = talk_seconds
        self.recordings = 0

    def capture(self, destination: Path, *, timeout_seconds, on_speech, allowed) -> None:
        self.recordings += 1
        text = self.said.pop(0) if self.said else ""
        if text == "":
            while allowed():
                time.sleep(0.005)
            raise UtteranceTimeoutError("nobody spoke")
        on_speech()
        time.sleep(self.talk_seconds)
        if text is None:
            raise UnclearSpeechError("a cough")
        destination.write_text(text, encoding="utf-8")


class Question:
    def __init__(self, *texts: str) -> None:
        self.texts = list(texts)

    def capture(self, destination: Path, *, timeout_seconds=None) -> None:
        if not self.texts:
            raise UtteranceTimeoutError("silence")
        destination.write_text(self.texts.pop(0), encoding="utf-8")


class ReadBack:
    def transcribe(self, path: Path) -> str:
        return path.read_text(encoding="utf-8")


class SlowBrain:
    supports_working_status = True

    def __init__(self, seconds: float = 0.25, tool: bool = False) -> None:
        self.seconds, self.tool = seconds, tool
        self.messages: list[str] = []

    def execute_stream(self, message: str, *, on_working):
        self.messages.append(message)
        if self.tool:
            on_working()
        time.sleep(self.seconds)
        yield f"Answer {len(self.messages)}."
        return f"Answer {len(self.messages)}."


class Speaker:
    def __init__(self, control: TurnControl) -> None:
        self.control = control
        self.before_sound = lambda: None
        self.spoken: list[str] = []

    def speak(self, text: str) -> None:
        self.before_sound()
        if self.control.is_cancelled():
            raise VoicePipelineError(VoicePipelineStage.TTS, "playback stopped")
        self.spoken.append(text)


def talk(room: Room, brain: SlowBrain, *questions: str):
    control = TurnControl()
    speaker = Speaker(control)
    pipeline = LocalConversationalVoicePipeline(
        capture=Question(*questions), stt=ReadBack(), core=brain, tts=speaker, events=Sink(),
        tts_gate=TtsPlaybackGate(post_playback_ms=0), turn_control=control,
        state_machine=VoiceStateMachine(strict=True), idle_state=lambda: VoiceState.IDLE,
    )
    pipeline.thinking_capture = room
    speaker.before_sound = pipeline.wait_for_the_user
    session = DoubleClapListeningSession(pipeline, keep_listening=True, sleeper=lambda _: None)
    session.start(1.0)
    return speaker.spoken, pipeline


class ThinkingListenerTests(unittest.TestCase):
    def test_the_rest_of_a_sentence_joins_the_question_and_only_that_is_answered(self) -> None:
        brain = SlowBrain()
        spoken, _ = talk(Room("and also for my logic exam"), brain, "Bakshi, make a plan for probability")
        self.assertEqual(brain.messages, ["make a plan for probability", "make a plan for probability and also for my logic exam"])
        self.assertEqual(spoken, ["Answer 2."])

    def test_stop_while_thinking_is_silence_and_keeps_listening(self) -> None:
        for word in ("Stop.", "wait wait bro", "one second", "रुको"):
            brain = SlowBrain()
            spoken, _ = talk(Room(word), brain, "Bakshi, explain Bayes")
            self.assertEqual((len(brain.messages), spoken), (1, []), word)

    def test_a_cough_noise_or_okay_does_not_cost_the_answer(self) -> None:
        for sound in (None, "Thank you for watching!", "okay"):
            brain = SlowBrain()
            spoken, _ = talk(Room(sound), brain, "Bakshi, explain Bayes")
            self.assertEqual((len(brain.messages), spoken), (1, ["Answer 1."]), sound)

    def test_an_answer_that_is_ready_waits_until_the_user_has_finished(self) -> None:
        brain = SlowBrain(seconds=0.05)
        spoken, _ = talk(Room("and then the second part", talk_seconds=0.4), brain, "Bakshi, first part")
        self.assertEqual(spoken, ["Answer 2."], "nothing was said over the user")

    def test_after_a_tool_started_the_first_request_is_not_sent_twice(self) -> None:
        brain = SlowBrain(tool=True)
        talk(Room("and call it water"), brain, "Bakshi, set a reminder")
        self.assertEqual(brain.messages, ["set a reminder", "and call it water"])

    def test_the_microphone_is_released_with_the_first_sound(self) -> None:
        room = Room()
        spoken, pipeline = talk(room, SlowBrain(), "Bakshi, explain Bayes")
        self.assertEqual((spoken, room.recordings), (["Answer 1."], 1))
        self.assertIsNone(pipeline._thinking)
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline and any(t.name == "BakshiThinkingListener" for t in threading.enumerate()):
            time.sleep(0.01)
        self.assertFalse([t for t in threading.enumerate() if t.name == "BakshiThinkingListener"])

    def test_a_tv_in_the_room_cannot_hold_the_answer_back_for_ever(self) -> None:
        brain = SlowBrain(seconds=0.1)
        spoken, _ = talk(Room(*["and now the news"] * 9), brain, "Bakshi, explain Bayes")
        self.assertEqual((len(brain.messages), spoken), (4, ["Answer 4."]))
        with patch("voice.conversation.USER_FINISH_SECONDS", 0.2):
            brain = SlowBrain(seconds=0.05)
            spoken, _ = talk(Room("a very long film", talk_seconds=1.0), brain, "Bakshi, explain Bayes")
        self.assertEqual(spoken, ["Answer 1."])

    def test_more_ways_to_say_stop_but_real_requests_stay_requests(self) -> None:
        for text in ("wait bro", "listen to me", "Don't speak.", "one second, one second"):
            self.assertTrue(is_stop_phrase(text), text)
        for text in ("listen to this song", "wait for the download and tell me", "one second is how many milliseconds"):
            self.assertFalse(is_stop_phrase(text), text)


if __name__ == "__main__":
    unittest.main()
