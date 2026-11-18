import unittest
from voice.reminder_poller import ReminderPoller


class Client:
    def __init__(self): self.results = []; self.claims = 0
    def claim(self):
        self.claims += 1
        return {'id': 'one', 'deliveryId': 'attempt', 'text': 'stretch'}
    def finish(self, item, spoken): self.results.append(spoken)


class ReminderTests(unittest.TestCase):
    def test_notification_uses_speaking_gate_without_cloud_or_recording_and_recovers(self):
        from voice.tests.test_conversation import make_pipeline, FakeCapture, QueueStt, FakeCore
        from voice.state import VoiceStateMachine, VoiceState
        capture, core = FakeCapture(), FakeCore()
        pipeline, sink, tts, gate = make_pipeline(capture=capture, stt=QueueStt(), core=core)
        pipeline.state_machine = VoiceStateMachine()
        self.assertTrue(pipeline.speak_notification('Reminder: stretch'))
        self.assertEqual(capture.paths, [])
        self.assertEqual(core.messages, [])
        self.assertTrue(all(tts.was_gated))
        self.assertFalse(gate.is_suppressed(999))
        tts.error = OSError('speaker unplugged')
        with self.assertRaises(OSError):
            pipeline.speak_notification('Reminder: stretch')
        self.assertFalse(gate.is_suppressed(999))
        tts.error = None
        self.assertTrue(pipeline.speak_notification('Reminder: retry'))

    def test_failure_not_acknowledged_as_spoken(self):
        client = Client()
        def fail(text): raise OSError('private device detail')
        ReminderPoller(client=client, speak=fail).poll_once()
        self.assertEqual(client.results, [False])

    def test_quiet_or_disabled_does_not_claim_or_speak(self):
        client = Client()
        ReminderPoller(client=client, speak=lambda _: self.fail('muted'), enabled=lambda: False).poll_once()
        self.assertEqual(client.claims, 0)

    def test_success_acknowledged_only_after_playback(self):
        client = Client()
        messages = []
        def speak(text):
            self.assertEqual(client.results, [])
            messages.append(text)
            return True
        ReminderPoller(client=client, speak=speak).poll_once()
        self.assertEqual(messages, ['Reminder: stretch'])
        self.assertEqual(client.results, [True])

    def test_speech_succeeded_but_ack_failed_is_retried_without_speaking_twice(self):
        client = Client()
        messages = []
        original = client.finish
        def fail_once(item, spoken):
            client.finish = original
            raise ConnectionError('server restarted')
        client.finish = fail_once
        poller = ReminderPoller(client=client, speak=lambda text: messages.append(text) or True)
        poller.poll_once()
        poller.poll_once()
        self.assertEqual(len(messages), 1)
        self.assertEqual(client.results, [True])
