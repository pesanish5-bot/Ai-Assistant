"""Conversation mode and small talk (owner, 2026-12-09).

"ChatGPT doesn't need its name to be called": after an answer Bakshi keeps
listening while the user keeps talking, until "bye", silence or a cap. And
"I say hi, he's like, wait a moment": small talk waits longer before a
thinking line.
"""

from __future__ import annotations

import unittest
from pathlib import Path

from voice.config import VoiceSettings
from voice.conversation import FILLER_PHRASES, DoubleClapListeningSession, SMALL_TALK_FILLER_SECONDS
from voice.local_conversation_audio import UtteranceTimeoutError
from voice.phrases import is_goodbye, is_small_talk
from voice.tests.test_conversation import FakeCapture, FakeCore, QueueStt, make_pipeline
from voice.tests.test_filler import SlowCore, pipeline_with


class TalkThenSilence(FakeCapture):
    """Speech for ``turns`` captures, then nobody speaks (follow-up timeout)."""

    def __init__(self, turns: int) -> None:
        super().__init__()
        self.turns = turns

    def capture(self, destination: Path, *, timeout_seconds: float | None = None) -> None:
        if len(self.paths) >= self.turns:
            self.paths.append(destination)
            self.timeouts.append(timeout_seconds)
            raise UtteranceTimeoutError("no follow-up speech")
        super().capture(destination, timeout_seconds=timeout_seconds)


def session_for(transcripts: list[str], **options) -> tuple[DoubleClapListeningSession, FakeCore, TalkThenSilence]:
    capture = TalkThenSilence(len(transcripts))
    core = FakeCore()
    pipeline, _sink, _tts, _gate = make_pipeline(capture=capture, stt=QueueStt(*transcripts), core=core)
    options.setdefault("sleeper", lambda _seconds: None)
    return DoubleClapListeningSession(pipeline, **options), core, capture


class ConversationModeTests(unittest.TestCase):
    def test_keeps_listening_past_the_old_follow_up_limit(self) -> None:
        said = ["Hello Bakshi", "Tell me a joke", "Another one", "Why is that funny", "Okay and the weather", "What about tomorrow"]
        session, core, capture = session_for(said, max_follow_ups=3, follow_up_timeout_seconds=10.0, keep_listening=True)
        session.start(1.0)
        self.assertEqual(core.messages, said)
        self.assertEqual(capture.timeouts, [None] + [10.0] * 6, "every follow-up waits the same window")

    def test_without_conversation_mode_the_old_limit_stays(self) -> None:
        said = ["Hello Bakshi", "One", "Two", "Three", "Four"]
        session, core, _capture = session_for(said, max_follow_ups=3)
        session.start(1.0)
        self.assertEqual(core.messages, said[:4])

    def test_bye_ends_the_conversation_after_its_reply(self) -> None:
        session, core, capture = session_for(["Hello", "How are you", "Okay bye Bakshi.", "never heard"], keep_listening=True)
        session.start(1.0)
        self.assertEqual(core.messages, ["Hello", "How are you", "Okay bye Bakshi."])
        self.assertEqual(len(capture.paths), 3)

    def test_stop_listening_ends_the_session_without_the_brain_on_any_turn(self) -> None:
        # Privacy (reliability sprint P0-1): the first turn too, with the wake word in front.
        for said, heard in (
            (["Bakshi, stop listening", "never heard"], []),
            (["Hello", "stop listening please", "never heard"], ["Hello"]),
            (["Hello", "Bakshi go to sleep", "never heard"], ["Hello"]),
        ):
            with self.subTest(said=said):
                session, core, capture = session_for(said, keep_listening=True)
                session.start(1.0)
                self.assertEqual(core.messages, heard)
                self.assertEqual(len(capture.paths), len(said) - 1, "nothing is recorded after it")

    def test_bye_as_the_first_turn_is_answered_then_ends(self) -> None:
        session, core, capture = session_for(["Bakshi, bye", "never heard"], keep_listening=True)
        session.start(1.0)
        self.assertEqual(core.messages, ["bye"], "the wake word is stripped first")
        self.assertEqual(len(capture.paths), 1)

    def test_due_reminders_get_a_chance_between_turns_of_a_long_talk(self) -> None:
        # Reliability sprint P1-14: reminders waited until the whole conversation ended.
        calls: list[int] = []

        def between_turns() -> None:
            calls.append(len(core.messages))
            raise RuntimeError("reminder server restarting")  # never ends the talk

        session, core, _capture = session_for(["Hello", "Tell me more", "And then?"], keep_listening=True, between_turns=between_turns)
        session.start(1.0)
        self.assertEqual(core.messages, ["Hello", "Tell me more", "And then?"])
        self.assertEqual(calls, [1, 2, 3], "before every follow-up window")

    def test_silence_ends_the_conversation(self) -> None:
        session, core, capture = session_for(["Hello", "Thanks"], keep_listening=True)
        session.start(1.0)
        self.assertEqual(core.messages, ["Hello", "Thanks"])
        self.assertEqual(len(capture.paths), 3, "the third capture timed out and closed the session")

    def test_turn_and_time_caps_keep_the_session_bounded(self) -> None:
        said = [f"Turn {n}" for n in range(10)]
        session, core, _capture = session_for(said, keep_listening=True, max_conversation_turns=4)
        session.start(1.0)
        self.assertEqual(len(core.messages), 5, "the first turn plus four follow-ups")

        now = [0.0]

        def clock() -> float:
            now[0] += 100.0
            return now[0]

        session, core, _capture = session_for(said, keep_listening=True, max_conversation_seconds=250.0, clock=clock)
        session.start(1.0)
        # Deadline 100 + 250 = 350; checks at 200 and 300 pass, 400 closes the session.
        self.assertEqual(len(core.messages), 3, "the time cap closes the session")

    def test_its_own_reply_heard_back_is_ignored_and_listening_goes_on(self) -> None:
        # FakeCore answers "Here is your plan."; the speakers' echo must not become a new
        # question, and must not end the talk either: the next real question is answered.
        session, core, _capture = session_for(["Plan my day", "here is your plan", "And tomorrow?"], keep_listening=True)
        session.start(1.0)
        self.assertEqual(core.messages, ["Plan my day", "And tomorrow?"])

    def test_a_one_word_answer_to_its_question_is_heard(self) -> None:
        # Reliability sprint P1-6: "Hindi or Bengali?" -> "Bengali" was dropped as echo.
        capture = TalkThenSilence(2)
        core = FakeCore("Do you want it in Hindi or Bengali?")
        pipeline, _sink, _tts, _gate = make_pipeline(capture=capture, stt=QueueStt("Translate this", "Bengali"), core=core)
        DoubleClapListeningSession(pipeline, keep_listening=True, sleeper=lambda _s: None).start(1.0)
        self.assertEqual(core.messages, ["Translate this", "Bengali"])

    def test_an_echoed_yes_never_reaches_a_waiting_voice_approval(self) -> None:
        from voice.write_approval import PendingWriteApproval

        core = FakeCore()
        pipeline, _sink, _tts, _gate = make_pipeline(capture=TalkThenSilence(1), stt=QueueStt("yes"), core=core)
        pipeline._pending_write = PendingWriteApproval("c1", "Rename the file", "reversible_write", "files", "Rename")
        result = pipeline.run_once(echo_of="Should I rename it? Say yes.")
        self.assertFalse(result.accepted)
        self.assertEqual(core.messages, [])

    def test_an_unclear_follow_up_does_not_end_the_talk(self) -> None:
        session, core, _capture = session_for(["Hello", "", "What time is it"], keep_listening=True)
        session.start(1.0)
        self.assertEqual(core.messages, ["Hello", "What time is it"])

    def test_zero_follow_ups_still_means_no_follow_up(self) -> None:
        session, core, _capture = session_for(["Hello", "More"], keep_listening=True, max_follow_ups=0)
        session.start(1.0)
        self.assertEqual(core.messages, ["Hello"])

    def test_setting_is_on_by_default_and_can_be_switched_off(self) -> None:
        self.assertTrue(VoiceSettings.from_env({}).conversation_mode)
        self.assertEqual(VoiceSettings.from_env({}).follow_up_timeout_seconds, 30.0)
        for value in ("0", "off", "false"):
            self.assertFalse(VoiceSettings.from_env({"BAKSHI_VOICE_CONVERSATION_MODE": value}).conversation_mode)
        self.assertEqual(VoiceSettings.from_env({"BAKSHI_VOICE_FOLLOW_UP_TIMEOUT_S": "45"}).follow_up_timeout_seconds, 45.0)


class PhraseRuleTests(unittest.TestCase):
    def test_goodbyes(self) -> None:
        for text in ("Bye.", "bye bye", "Okay, bye Bakshi!", "Goodbye", "That's all.", "thanks bye", "See you later", "chalo bye", "अलविदा"):
            self.assertTrue(is_goodbye(text), text)
        for text in ("Say bye to my mom on WhatsApp", "Why did he say goodbye", "Hello", ""):
            self.assertFalse(is_goodbye(text), text)

    def test_small_talk(self) -> None:
        for text in ("Hi.", "Hey Bakshi", "Hello!", "How are you?", "Thank you so much", "Good morning", "kemon acho", "नमस्ते", "কেমন আছো?"):
            self.assertTrue(is_small_talk(text), text)
        for text in ("Open notepad", "What's on my screen?", "Hi, what is the weather in Kolkata today?", ""):
            self.assertFalse(is_small_talk(text), text)


class SmallTalkFillerTests(unittest.TestCase):
    def test_small_talk_waits_longer_before_a_thinking_line(self) -> None:
        self.assertGreater(SMALL_TALK_FILLER_SECONDS, 2.0)
        pipeline, tts = pipeline_with(SlowCore(0.3), filler_after=0.05)
        pipeline.stt = QueueStt("Hi.")
        pipeline.run_once()
        self.assertEqual(tts.messages, ["Notepad is open now."], "no 'let me think' in answer to hi")

    def test_other_slow_answers_still_get_a_filler(self) -> None:
        pipeline, tts = pipeline_with(SlowCore(0.3), filler_after=0.05)
        pipeline.run_once()
        self.assertEqual(len(tts.messages), 2, tts.messages)
        self.assertIn(tts.messages[0], FILLER_PHRASES)


if __name__ == "__main__":
    unittest.main()


class SpokenLengthTests(unittest.TestCase):
    def test_long_replies_stop_and_offer_to_go_on(self) -> None:
        from voice.conversation import SAY_GO_ON, SPOKEN_REPLY_CHARACTERS, capped_units

        drained: list[str] = []

        def reply():
            for n in range(40):
                drained.append(str(n))
                yield f"This is sentence number {n} of a long list answer."

        spoken = list(capped_units(reply()))
        self.assertEqual(spoken[-1], SAY_GO_ON)
        self.assertLessEqual(sum(map(len, spoken[:-1])), SPOKEN_REPLY_CHARACTERS + 60)
        self.assertEqual(len(drained), 40, "the rest of the reply is still read, just not spoken")
        short = ["Hi!", "I'm good, thanks."]
        self.assertEqual(list(capped_units(iter(short))), short)

    def test_one_cap_for_every_reply_path_and_no_long_phrase_slips_through(self) -> None:
        # Reliability sprint P1-10: a 200-character phrase crossing the cap let ~800 through.
        from voice.conversation import SAY_GO_ON, SPOKEN_REPLY_CHARACTERS, capped_text, capped_units

        phrases = ["A" * 150 + "." for _ in range(7)] + ["B" * 300 + "."]
        spoken = list(capped_units(iter(phrases)))
        self.assertLessEqual(sum(map(len, spoken[:-1])), SPOKEN_REPLY_CHARACTERS)
        self.assertEqual(spoken[-1], SAY_GO_ON)
        long = " ".join(f"Sentence {n} is part of a very long single answer." for n in range(40))
        capped = capped_text(long)
        self.assertLessEqual(len(capped), SPOKEN_REPLY_CHARACTERS + len(SAY_GO_ON) + 1)
        self.assertTrue(capped.endswith("answer. " + SAY_GO_ON), "cut at a sentence end")
        self.assertEqual(capped_text("Short answer."), "Short answer.")

    def test_a_blocking_reply_is_capped_too(self) -> None:
        from voice.conversation import SAY_GO_ON

        long = " ".join(f"Point {n} of a long blocking answer." for n in range(60))
        capture = TalkThenSilence(1)
        pipeline, _sink, tts, _gate = make_pipeline(capture=capture, stt=QueueStt("List everything"), core=FakeCore(long))
        result = pipeline.run_once()
        self.assertEqual(result.response, long, "the full reply is still shown and recorded")
        self.assertTrue(tts.messages[-1].endswith(SAY_GO_ON))
        core = FakeCore(long)
        heard: list[str] = []
        core.note_interrupted = heard.append
        make_pipeline(capture=TalkThenSilence(1), stt=QueueStt("List everything"), core=core)[0].run_once()
        self.assertEqual(len(heard), 1, "go on begins where the voice stopped")
        self.assertTrue(long.startswith(heard[0]) and heard[0].endswith("answer."))
