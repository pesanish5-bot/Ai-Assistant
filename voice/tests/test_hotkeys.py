import threading
import unittest

from voice.hotkeys import PushToTalkHotkey, HOTKEY_ID, WM_HOTKEY
from voice.background_agent import BackgroundClapAgent, MicrophoneFrame
from voice.interaction import EventName, InteractionEvent


class HotkeyTests(unittest.TestCase):
    def test_hotkey_has_no_locked_session_authority(self):
        from voice.windows_activation import WindowsActivationController, DeferredListeningController
        from voice.tests.test_windows_activation import FixedSessionState, FakeHud, FakeListeningSession, FakeAuthentication
        from voice.interaction import SessionState
        hud, auth, listener = FakeHud(), FakeAuthentication(), FakeListeningSession()
        session = FixedSessionState(SessionState.LOCKED)
        controller = WindowsActivationController(session, hud, DeferredListeningController(lambda: listener), auth)
        event = InteractionEvent(EventName.VOICE_WAKE_DETECTED, 1, 'push-to-talk-hotkey', {})
        result = controller.handle(event)
        self.assertFalse(result.listening_started)
        self.assertEqual(hud.calls, 0)
        self.assertEqual(auth.calls, 0)
        session.state = SessionState.UNLOCKED
        result = controller.handle(event)
        self.assertTrue(result.listening_started)
        self.assertEqual(result.routed_event.payload['activation_method'], 'push_to_talk')

    def test_registration_failure_is_reported_without_unregistering(self):
        class Api:
            def RegisterHotKey(self, *args): return False
            def UnregisterHotKey(self, *args): raise AssertionError('not registered')
        status = []
        key = PushToTalkHotkey(lambda event: self.fail('not registered'),
                              user32=Api(), on_status=status.append)
        key._run(threading.Event())
        self.assertEqual(status, [False])

    def test_disabled_hotkey_is_ignored_and_registration_released(self):
        stop = threading.Event()
        class Api:
            released = False
            def RegisterHotKey(self, *args): return True
            def UnregisterHotKey(self, *args): self.released = True
            def PeekMessageW(self, ptr, *args):
                ptr._obj.message = WM_HOTKEY
                ptr._obj.wParam = HOTKEY_ID
                stop.set()
                return True
        api = Api()
        events = []
        PushToTalkHotkey(events.append, enabled=lambda: False, user32=api)._run(stop)
        self.assertEqual(events, [])
        self.assertTrue(api.released)

    def test_callback_error_does_not_kill_hotkey_and_status_clears_on_exit(self):
        stop = threading.Event()
        presses = iter((True, True))

        class Api:
            released = False
            def RegisterHotKey(self, *args): return True
            def UnregisterHotKey(self, *args): self.released = True
            def PeekMessageW(self, ptr, *args):
                if next(presses, None) is None:
                    stop.set()
                    return False
                ptr._obj.message = WM_HOTKEY
                ptr._obj.wParam = HOTKEY_ID
                return True

        calls = {"enabled": 0}
        def enabled():
            calls["enabled"] += 1
            if calls["enabled"] == 1:
                raise OSError("session query failed")
            return True

        def flaky_status(registered):
            status.append(registered)
            if registered:
                raise OSError("status file locked")

        status, events = [], []
        api = Api()
        PushToTalkHotkey(events.append, enabled=enabled, user32=api, on_status=flaky_status)._run(stop)
        self.assertEqual(len(events), 1, "second press must still activate after a callback error")
        self.assertEqual(status, [True, False])
        self.assertTrue(api.released)

    def test_hotkey_releases_activation_mic_and_drops_busy_presses(self):
        class Source:
            closed = False
            def open(self): pass
            def read(self): return MicrophoneFrame([0], 16000, 1)
            def close(self): self.closed = True
        class Detector:
            def process_samples(self, *args): return None
        source = Source()
        events = []
        class Sink:
            def publish(self, event):
                self.assert_closed = source.closed
                events.append(event)
        sink = Sink()
        agent = BackgroundClapAgent(lambda: source, Detector(), sink)
        agent.poll_once()
        event = InteractionEvent(EventName.VOICE_WAKE_DETECTED, 1, 'push-to-talk-hotkey', {})
        self.assertTrue(agent.request_activation(event))
        self.assertFalse(agent.request_activation(event))
        agent.poll_once()
        self.assertTrue(sink.assert_closed)
        self.assertTrue(agent.activation_pending)
        self.assertFalse(agent.request_activation(event))
        self.assertEqual(events, [event])
        agent.resume()
        agent.activation_enabled = lambda: False
        self.assertFalse(agent.request_activation(event))
