import unittest
import time
import threading
import tempfile
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

from voice.desktop_overlay import ElectronOverlayClient, IslandMiniHudController, overlay_environment
from voice.windows_hud import HudOpenResult


class Client:
    def __init__(self): self.calls, self.healthy = [], True
    def prewarm(self): self.calls.append("warm"); return self.healthy
    def request(self, command, point=None): self.calls.append((command, point)); return self.healthy
    def close(self): self.calls.append("close")


class Fallback:
    def __init__(self): self.calls = []
    def prewarm(self): self.calls.append("warm"); return True
    def show(self): self.calls.append("show"); return HudOpenResult(True, False, True, False, False)
    def hide_after(self, delay): self.calls.append(("hide", delay))


class DesktopOverlayTests(unittest.TestCase):
    def make(self):
        client, fallback, timers = Client(), Fallback(), []
        panel = IslandMiniHudController(client, fallback, lambda: (1000, 500),
            scheduler=lambda delay, callback: timers.append(callback))
        return panel, client, fallback, timers

    def test_overlay_is_preferred_and_never_claims_foreground(self):
        panel, client, fallback, _ = self.make()
        self.assertTrue(panel.prewarm())
        result = panel.show()
        self.assertTrue(result.ready)
        self.assertFalse(result.foreground_acquired)
        self.assertIn(("show", (1000, 500)), client.calls)
        self.assertEqual(fallback.calls, [])

    def test_failed_overlay_closes_then_falls_back_to_edge(self):
        panel, client, fallback, _ = self.make()
        client.healthy = False
        self.assertTrue(panel.prewarm())
        self.assertTrue(panel.show().ready)
        panel.hide_after(4)
        self.assertIn("close", client.calls)
        self.assertEqual(fallback.calls, ["warm", "show", ("hide", 4)])

    def test_new_wake_cancels_old_hide_and_approval_holds_panel(self):
        panel, client, _, timers = self.make()
        panel.show(); panel.hide_after(4)
        panel.show(); timers.pop(0)()
        self.assertNotIn(("hide", None), client.calls)
        panel.keep_open = lambda: True
        panel.hide_after(4); timers.pop(0)()
        self.assertNotIn(("hide", None), client.calls)
        panel.keep_open = lambda: False
        timers.pop(0)()
        self.assertIn(("hide", None), client.calls)

    def test_close_invalidates_timers(self):
        panel, client, _, timers = self.make()
        panel.show(); panel.hide_after(4); panel.close()
        timers.pop(0)()
        self.assertEqual(client.calls[-1], "close")

    def test_overlay_gets_no_cloud_keys_native_token_or_node_injection(self):
        with patch.dict("os.environ", {"GEMINI_API_KEY": "never-copy", "ULTRON_LOCAL_EVENT_TOKEN": "never-copy",
                "NODE_OPTIONS": "--require unsafe", "ELECTRON_RUN_AS_NODE": "1", "SystemRoot": "C:/Windows"}, clear=True):
            env = overlay_environment("http://localhost:3000", "F:/ultron/data")
        self.assertEqual({key.upper(): value for key, value in env.items()}["SYSTEMROOT"], "C:/Windows")
        self.assertEqual({key.upper() for key in env}, {"SYSTEMROOT", "ULTRON_LOCAL_BASE_URL", "ULTRON_DATA_DIR"})

    def test_blocked_windows_process_creation_cannot_stall_voice_activation(self):
        release = threading.Event()
        def blocked(*args, **kwargs):
            release.wait(2)
            raise PermissionError("Windows denied process creation")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "node_modules/electron/dist").mkdir(parents=True)
            (root / "node_modules/electron/dist/electron.exe").touch()
            (root / "electron").mkdir()
            (root / "electron/overlay.cjs").touch()
            client = ElectronOverlayClient("http://localhost:3000", root, root=root,
                popen=blocked, startup_timeout=0.05)
            started = time.monotonic()
            try:
                self.assertFalse(client.prewarm())
                self.assertLess(time.monotonic() - started, 0.5)
            finally:
                release.set(); client.close()

    def test_stopped_panel_does_not_relaunch_from_late_warmup_or_hide(self):
        panel, client, fallback, _ = self.make()
        panel.close()
        self.assertFalse(panel.prewarm())
        self.assertFalse(panel.show().ready)
        self.assertEqual(client.calls, ["close"])
        self.assertEqual(fallback.calls, [])

    def test_hide_never_starts_a_new_process(self):
        client = ElectronOverlayClient("http://localhost:3000", Path("F:/ultron/data"))
        with patch.object(client, "prewarm", side_effect=AssertionError("hide must not launch")):
            self.assertFalse(client.request("hide"))

    def test_pipe_handshake_show_hide_and_eof_cleanup(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "node_modules/electron/dist").mkdir(parents=True)
            (root / "node_modules/electron/dist/electron.exe").touch()
            (root / "electron").mkdir()
            (root / "electron/overlay.cjs").touch()
            launched = []
            def relay(command, **options):
                launched.append(command)
                return subprocess.Popen([sys.executable, "-u", "-c",
                    "import json,sys; print(json.dumps({'event':'ready'})); "
                    "\nfor line in sys.stdin:"
                    "\n v=json.loads(line); print(json.dumps({'id':v['id'],'event':'shown' if v['command']=='show' else 'hidden'}))"], **options)
            client = ElectronOverlayClient("http://localhost:3000", root, root=root, popen=relay, startup_timeout=3)
            try:
                self.assertTrue(client.prewarm())
                process = client.process
                self.assertTrue(client.request("show", (100, 200)))
                self.assertTrue(client.request("hide"))
                self.assertEqual(len(launched), 1)
            finally:
                client.close()
            self.assertIsNotNone(process.poll())


if __name__ == "__main__": unittest.main()
