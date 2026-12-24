from __future__ import annotations

import unittest
import io
import json
import urllib.error
from unittest.mock import patch

from voice.adapters import LocalHudEventAdapter, LocalBakshiHttpAdapter
from voice.interaction import EventName, InteractionEvent
from voice.local_endpoint import local_base_url


class LocalCoreAdapterTests(unittest.TestCase):
    def test_local_core_read_timeout_is_bounded_near_model_timeout(self) -> None:
        self.assertEqual(LocalBakshiHttpAdapter().timeout, 35.0)

    def test_voice_uses_the_shared_conversation_and_preserves_text(self) -> None:
        with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps({"status": "ok", "human": "Hello"}).encode())) as mocked:
            self.assertEqual(LocalBakshiHttpAdapter().execute("Hello Bakshi"), "Hello")
            request = mocked.call_args.args[0]
            self.assertEqual(json.loads(request.data), {"message": "Hello Bakshi", "source": "voice", "sessionId": "local"})

    def test_an_interrupted_reply_is_reported_once_with_the_next_request(self) -> None:
        adapter = LocalBakshiHttpAdapter()
        adapter.note_interrupted("The tests finished with two")
        with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps({"status": "ok", "human": "Sure"}).encode())) as mocked:
            adapter.execute("show the failures")
            self.assertEqual(json.loads(mocked.call_args.args[0].data)["interruptedReply"], "The tests finished with two")
        stream = io.BytesIO(b'{"type":"delta","text":"Okay"}\n{"type":"done","response":{"status":"ok","human":"Okay"}}\n')
        with patch("urllib.request.urlopen", return_value=stream) as mocked:
            self.assertEqual(list(adapter.execute_stream("next")), ["Okay"])
            self.assertNotIn("interruptedReply", json.loads(mocked.call_args.args[0].data))
        adapter.note_interrupted("")  # Interrupted before any word was heard.
        stream = io.BytesIO(b'{"type":"delta","text":"Hi"}\n{"type":"done","response":{"status":"ok","human":"Hi"}}\n')
        with patch("urllib.request.urlopen", return_value=stream) as mocked:
            list(adapter.execute_stream("hello"))
            self.assertEqual(json.loads(mocked.call_args.args[0].data)["interruptedReply"], "")

    def test_dictation_acknowledges_without_reading_private_text_aloud(self) -> None:
        payload = {"status": "ok", "human": "private dictated text", "output": {"skill": "dictation"}}
        with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(payload).encode())):
            self.assertEqual(LocalBakshiHttpAdapter().execute("dictate private dictated text"), "Your words are written in the Bakshi HUD.")

    def test_voice_does_not_auto_approve_cloud_context(self) -> None:
        with patch("urllib.request.urlopen", return_value=io.BytesIO(b'{"status":"confirmation_required"}')):
            self.assertIn("approval", LocalBakshiHttpAdapter().execute("My saved project"))

    def test_safe_core_error_is_spoken_instead_of_a_fake_success(self) -> None:
        error = urllib.error.HTTPError("http://localhost:3000/api/bakshi", 500, "error", {}, io.BytesIO(b'{"status":"error","human":"Cloud usage limit reached."}'))
        with patch("urllib.request.urlopen", side_effect=error):
            self.assertEqual(LocalBakshiHttpAdapter().execute("Hello"), "Cloud usage limit reached.")

    def test_an_error_before_any_word_is_spoken_in_a_stream_too(self) -> None:
        failed = b'{"type":"error","response":{"status":"error","human":"Cloud usage limit reached."}}\n'
        adapter = LocalBakshiHttpAdapter()

        def drain():
            stream = adapter.execute_stream("Hello")
            while True:
                try:
                    next(stream)
                except StopIteration as done:
                    return done.value

        with patch("urllib.request.urlopen", return_value=io.BytesIO(failed)):
            self.assertEqual(drain(), "Cloud usage limit reached.")
        with patch("urllib.request.urlopen", return_value=io.BytesIO(b'{"type":"delta","text":"The tests"}\n' + failed)):
            with self.assertRaises(RuntimeError):
                drain()

    def test_custom_port_reaches_the_same_core_and_hud(self) -> None:
        with patch.dict("os.environ", {"BAKSHI_LOCAL_BASE_URL": "http://localhost:3010"}):
            self.assertEqual(local_base_url(), "http://localhost:3010")
            self.assertEqual(LocalBakshiHttpAdapter().endpoint, "http://localhost:3010/api/bakshi")
            self.assertEqual(LocalHudEventAdapter(token="x" * 32).endpoint, "http://localhost:3010/api/interaction")

    def test_custom_origin_rejects_remote_or_credentialed_urls(self) -> None:
        for value in ("http://example.com:3010", "http://user:pass@localhost:3010", "http://localhost:3010/api", "http://localhost:0"):
            with self.subTest(value=value), patch.dict("os.environ", {"BAKSHI_LOCAL_BASE_URL": value}):
                with self.assertRaises(ValueError):
                    local_base_url()

    def test_only_loopback_bakshi_endpoint_is_allowed(self) -> None:
        self.assertEqual(
            LocalBakshiHttpAdapter().endpoint,
            "http://localhost:3000/api/bakshi",
        )
        with self.assertRaises(ValueError):
            LocalBakshiHttpAdapter("http://192.168.1.5:3000/api/bakshi")
        with self.assertRaises(ValueError):
            LocalBakshiHttpAdapter("https://example.com/api/bakshi")
        with self.assertRaises(ValueError):
            LocalBakshiHttpAdapter("http://127.0.0.1:3000/api/auth")

    def test_hud_adapter_requires_loopback_entropy_and_safe_events(self) -> None:
        token = "x" * 32
        adapter = LocalHudEventAdapter(token=token)
        self.assertEqual(adapter.endpoint, "http://localhost:3000/api/interaction")
        with self.assertRaises(ValueError):
            LocalHudEventAdapter(token="short")
        with self.assertRaises(ValueError):
            LocalHudEventAdapter("http://192.168.1.5:3000/api/interaction", token=token)
        with self.assertRaises(ValueError):
            adapter.publish(InteractionEvent(EventName.AUTH_CHALLENGE_ISSUED, 1.0, "test"))


if __name__ == "__main__":
    unittest.main()
