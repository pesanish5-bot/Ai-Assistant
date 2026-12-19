"""Speak the answer after a Windows-dialog approval of a voice request."""

from __future__ import annotations

import threading
import unittest

from voice.approval_follower import ApprovalFollower, parse_conversation_snapshot


def snapshot(pending: str | None, messages: list[tuple], busy: bool = False) -> dict:
    """Messages are (id, role, text, at) or (id, role, text, at, answers-confirmation-id)."""
    return {
        "pending_id": pending,
        "busy": busy,
        "messages": [
            {"id": mid, "role": role, "text": text, "at": at, **({"confirmation_id": rest[0]} if rest else {})}
            for mid, role, text, at, *rest in messages
        ],
    }


class ScriptedClient:
    def __init__(self, snapshots: list[dict]) -> None:
        self.snapshots = snapshots
        self.calls = 0

    def snapshot(self) -> dict:
        index = min(self.calls, len(self.snapshots) - 1)
        self.calls += 1
        value = self.snapshots[index]
        if isinstance(value, Exception):
            raise value
        return value


def run(follower: ApprovalFollower, challenge: str, since: int) -> None:
    follower.follow(challenge, since_ms=since)
    follower.join(5.0)


class ApprovalFollowerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.spoken: list[str] = []

    def follower(self, client, **kwargs) -> ApprovalFollower:
        return ApprovalFollower(client, self.speak, poll_seconds=0.001, **kwargs)

    def speak(self, text: str) -> bool:
        self.spoken.append(text)
        return True

    def test_speaks_the_answer_that_follows_the_approval(self) -> None:
        old = ("m1", "assistant", "Earlier answer.", 900)
        client = ScriptedClient([
            snapshot("c1", [old]),
            snapshot("c1", [old]),
            snapshot(None, [old, ("m2", "user", "What's on my screen?", 1001)], busy=True),
            snapshot(None, [old, ("m2", "user", "What's on my screen?", 1001), ("m3", "assistant", "A terminal with an error.", 1500, "c1")]),
        ])
        run(self.follower(client), "c1", 1000)
        self.assertEqual(self.spoken, ["A terminal with an error."])

    def test_only_the_answer_to_this_approval_is_spoken(self) -> None:
        # Reliability sprint P0-3: a newer reply to another request used to be picked by time.
        other = ("m4", "assistant", "It's 5 pm.", 1200)
        mine = ("m5", "assistant", "Your screen shows a terminal.", 1600, "c1")
        client = ScriptedClient([
            snapshot(None, [other]),
            snapshot(None, [other, ("m6", "assistant", "Another approval's answer.", 1300, "c0")]),
            snapshot(None, [other, mine]),
        ])
        run(self.follower(client, settle_seconds=5.0), "c1", 1000)
        self.assertEqual(self.spoken, ["Your screen shows a terminal."])

    def test_a_disappeared_approval_announces_cancellation_once(self) -> None:
        client = ScriptedClient([snapshot("c1", []), snapshot(None, [])])
        run(self.follower(client, settle_seconds=0.01), "c1", 1000)
        self.assertEqual(self.spoken, ["Okay, cancelled."])

    def test_opt_out_and_a_still_pending_timeout_stay_silent(self) -> None:
        client = ScriptedClient([snapshot("c1", []), snapshot(None, [])])
        run(self.follower(client, settle_seconds=0.01, announce_cancel=False), "c1", 1000)
        self.assertEqual(self.spoken, [])
        waiting = ScriptedClient([snapshot("c1", [])])
        run(self.follower(waiting, max_wait_seconds=0.02), "c1", 1000)
        self.assertEqual(self.spoken, [])

    def test_a_confirmed_but_busy_request_is_not_called_cancelled(self) -> None:
        client = ScriptedClient([snapshot(None, [], busy=True)] * 12
            + [snapshot(None, [("m9", "assistant", "A delayed answer.", 2000, "c1")])])
        run(self.follower(client, settle_seconds=0.001), "c1", 1000)
        self.assertEqual(self.spoken, ["A delayed answer."])

    def test_consequential_approval_names_the_white_box(self) -> None:
        from voice.adapters import LocalBakshiHttpAdapter

        result = LocalBakshiHttpAdapter._result_from_payload({
            "status": "confirmation_required",
            "confirmation": {"id": "test", "risk": "consequential_write", "scope": "test", "description": "Share."},
        }, original_message="Test")
        self.assertIn("Check it on screen, then click Yes in the white Windows box.", result.spoken)

    def test_a_new_turn_cancels_following(self) -> None:
        gate = threading.Event()

        class Blocking:
            def snapshot(self) -> dict:
                gate.wait(2.0)
                return snapshot(None, [("m9", "assistant", "Late answer.", 2000, "c1")])

        follower = self.follower(Blocking())
        follower.follow("c1", since_ms=1000)
        follower.cancel()
        gate.set()
        follower.join(2.0)
        self.assertEqual(self.spoken, [])

    def test_network_errors_are_retried_and_a_newer_challenge_replaces_the_old(self) -> None:
        client = ScriptedClient([
            OSError("server restarting"),
            snapshot(None, [("m3", "assistant", "Done, Bold is on.", 1500, "c1")]),
        ])
        run(self.follower(client), "c1", 1000)
        self.assertEqual(self.spoken, ["Done, Bold is on."])

    def test_the_pipeline_follows_an_approval_and_a_new_turn_cancels_it(self) -> None:
        from voice.adapters import PendingWriteApproval
        from voice.conversation import LocalConversationalVoicePipeline
        from voice.interaction import TtsPlaybackGate
        from voice.tests.test_conversation import FakeCapture, QueueStt, RecordingSink, StepClock

        class ApprovalCore:
            def __init__(self) -> None:
                self.pending: PendingWriteApproval | None = None

            def execute_stream(self, message: str):
                def gen():
                    self.pending = PendingWriteApproval(
                        challenge_id="c-42", message=message, risk="consequential_write",
                        scope="computer:screen:share", description="Share a screenshot", expires_at=None,
                    )
                    yield "Check it on screen, then click Yes in the Windows dialog."
                    return "Check it on screen, then click Yes in the Windows dialog."
                return gen()

            def take_last_pending(self):
                pending, self.pending = self.pending, None
                return pending

        class RecordingFollower:
            def __init__(self) -> None:
                self.calls: list[tuple[str, str]] = []

            def follow(self, challenge_id: str, *, since_ms: int) -> None:
                self.calls.append(("follow", challenge_id))

            def cancel(self) -> None:
                self.calls.append(("cancel", ""))

        class SpeakingTts:
            def speak(self, text: str) -> None:
                pass

        follower = RecordingFollower()
        pipeline = LocalConversationalVoicePipeline(
            capture=FakeCapture(), stt=QueueStt("What's on my screen?", "Thanks"), core=ApprovalCore(),
            tts=SpeakingTts(), events=RecordingSink(), tts_gate=TtsPlaybackGate(post_playback_ms=0), clock=StepClock(),
        )
        pipeline.approval_follower = follower  # type: ignore[assignment]
        first = pipeline.run_once()
        self.assertTrue(first.awaiting_approval)
        self.assertEqual(follower.calls, [("cancel", ""), ("follow", "c-42")])
        pipeline.run_once()
        self.assertEqual(follower.calls[2], ("cancel", ""), "a new question stops following")

    def test_a_silent_listening_window_does_not_cancel_following(self) -> None:
        from voice.conversation import ConversationMode, LocalConversationalVoicePipeline, UtteranceTimeoutError
        from voice.interaction import TtsPlaybackGate
        from voice.tests.test_conversation import QueueStt, RecordingSink, StepClock

        class SilentCapture:
            def capture(self, destination, **_kwargs):
                raise UtteranceTimeoutError("no speech")

        class Follower:
            cancelled = 0

            def cancel(self) -> None:
                Follower.cancelled += 1

        pipeline = LocalConversationalVoicePipeline(
            capture=SilentCapture(), stt=QueueStt(), core=object(), tts=object(),
            events=RecordingSink(), tts_gate=TtsPlaybackGate(post_playback_ms=0), clock=StepClock(),
        )
        pipeline.approval_follower = Follower()  # type: ignore[assignment]
        with self.assertRaises(UtteranceTimeoutError):
            pipeline.run_once(ConversationMode.DIRECT, capture_timeout_seconds=0.01)
        self.assertEqual(Follower.cancelled, 0)

    def test_a_busy_voice_is_retried_until_it_can_speak(self) -> None:
        # Live 2026-11-28: the answer never played because the voice was busy
        # (a follow-up listening window) at the moment the answer arrived.
        attempts: list[str] = []

        def busy_twice(text: str) -> bool:
            attempts.append(text)
            return len(attempts) >= 3

        client = ScriptedClient([snapshot(None, [("m3", "assistant", "Two windows side by side.", 1500, "c1")])])
        follower = ApprovalFollower(client, busy_twice, poll_seconds=0.001, retry_seconds=0.001)
        follower.follow("c1", since_ms=1000)
        follower.join(5.0)
        self.assertEqual(attempts, ["Two windows side by side."] * 3)

    def test_no_follow_up_listening_while_waiting_for_the_dialog(self) -> None:
        # Live 2026-11-28: listening for a follow-up right after "click Yes in the
        # Windows dialog" cancelled the follower, so the answer was only written.
        from voice.conversation import DoubleClapListeningSession, VoiceTurnResult

        class Pipeline:
            def __init__(self) -> None:
                self.calls = 0
                self.tts_gate = type("Gate", (), {"post_playback_ms": 0})()
                self.tts = object()

            def run_once(self, mode, capture_timeout_seconds=None):
                self.calls += 1
                return VoiceTurnResult(mode, "What's on my screen?", "What's on my screen?", "Check it.", True, awaiting_approval=True)

        pipeline = Pipeline()
        DoubleClapListeningSession(pipeline, sleeper=lambda _seconds: None).start(1.0)  # type: ignore[arg-type]
        self.assertEqual(pipeline.calls, 1, "no follow-up capture after an approval prompt")

    def test_snapshot_parser_keeps_only_safe_fields(self) -> None:
        body = {
            "messages": [
                {"id": "a", "role": "assistant", "text": "Hi", "timestamp": "2026-11-28T10:00:00.000Z", "source": "text", "confirmationId": "c1"},
                {"id": 5, "role": "assistant", "text": "bad id"},
                {"id": "b", "role": "system", "text": "nope", "timestamp": "2026-11-28T10:00:00.000Z"},
            ],
            "busy": False,
            "pending": {"id": "c1", "challenge": {"id": "c1"}},
        }
        parsed = parse_conversation_snapshot(body)
        self.assertEqual(parsed["pending_id"], "c1")
        self.assertEqual([m["id"] for m in parsed["messages"]], ["a"])
        from datetime import datetime, timezone
        expected = int(datetime(2026, 11, 28, 10, 0, tzinfo=timezone.utc).timestamp() * 1000)
        self.assertEqual(parsed["messages"][0]["at"], expected)
        self.assertEqual(parsed["messages"][0]["confirmation_id"], "c1")
        with self.assertRaises(ValueError):
            parse_conversation_snapshot({"messages": "x"})


if __name__ == "__main__":
    unittest.main()
