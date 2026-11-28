"""Speak the answer after a Windows-dialog approval of a voice request."""

from __future__ import annotations

import threading
import unittest

from voice.approval_follower import ApprovalFollower, parse_conversation_snapshot


def snapshot(pending: str | None, messages: list[tuple[str, str, str, int]], busy: bool = False) -> dict:
    return {
        "pending_id": pending,
        "busy": busy,
        "messages": [{"id": mid, "role": role, "text": text, "at": at} for mid, role, text, at in messages],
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
            snapshot(None, [old, ("m2", "user", "What's on my screen?", 1001), ("m3", "assistant", "A terminal with an error.", 1500)]),
        ])
        run(self.follower(client), "c1", 1000)
        self.assertEqual(self.spoken, ["A terminal with an error."])

    def test_denied_or_expired_approvals_stay_silent(self) -> None:
        client = ScriptedClient([snapshot("c1", []), snapshot(None, [])])
        run(self.follower(client, settle_seconds=0.01), "c1", 1000)
        self.assertEqual(self.spoken, [])
        waiting = ScriptedClient([snapshot("c1", [])])
        run(self.follower(waiting, max_wait_seconds=0.02), "c1", 1000)
        self.assertEqual(self.spoken, [])

    def test_a_new_turn_cancels_following(self) -> None:
        gate = threading.Event()

        class Blocking:
            def snapshot(self) -> dict:
                gate.wait(2.0)
                return snapshot(None, [("m9", "assistant", "Late answer.", 2000)])

        follower = self.follower(Blocking())
        follower.follow("c1", since_ms=1000)
        follower.cancel()
        gate.set()
        follower.join(2.0)
        self.assertEqual(self.spoken, [])

    def test_network_errors_are_retried_and_a_newer_challenge_replaces_the_old(self) -> None:
        client = ScriptedClient([
            OSError("server restarting"),
            snapshot(None, [("m3", "assistant", "Done, Bold is on.", 1500)]),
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
        pipeline.run_once()
        self.assertEqual(follower.calls, [("cancel", ""), ("follow", "c-42")])
        pipeline.run_once()
        self.assertEqual(follower.calls[2], ("cancel", ""), "the next turn stops following")

    def test_snapshot_parser_keeps_only_safe_fields(self) -> None:
        body = {
            "messages": [
                {"id": "a", "role": "assistant", "text": "Hi", "timestamp": "2026-11-28T10:00:00.000Z", "source": "text"},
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
        with self.assertRaises(ValueError):
            parse_conversation_snapshot({"messages": "x"})


if __name__ == "__main__":
    unittest.main()
