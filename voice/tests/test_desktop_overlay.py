import unittest
import time
import threading
import tempfile
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

import os
import shutil

from voice.desktop_overlay import ElectronOverlayClient, IslandMiniHudController, new_pipe_name, overlay_environment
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
        with patch.dict("os.environ", {"GEMINI_API_KEY": "never-copy", "BAKSHI_LOCAL_EVENT_TOKEN": "never-copy",
                "NODE_OPTIONS": "--require unsafe", "ELECTRON_RUN_AS_NODE": "1", "SystemRoot": "C:/Windows"}, clear=True):
            env = overlay_environment("http://localhost:3000", "F:/ultron/data", new_pipe_name())
        self.assertEqual({key.upper(): value for key, value in env.items()}["SYSTEMROOT"], "C:/Windows")
        self.assertEqual({key.upper() for key in env},
                         {"SYSTEMROOT", "BAKSHI_LOCAL_BASE_URL", "BAKSHI_DATA_DIR", "BAKSHI_ISLAND_PIPE"})

    def test_each_launch_gets_a_fresh_unguessable_pipe(self):
        first, second = new_pipe_name(), new_pipe_name()
        self.assertNotEqual(first, second)
        self.assertRegex(first, r"^\\\\\.\\pipe\\bakshi-island-[0-9a-f]{32}$")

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

    def test_access_denied_electron_is_reported_as_blocked(self):
        # An antivirus (360 Total Security on the owner's PC) refuses to run the
        # unsigned electron.exe: say so in the log instead of falling back silently.
        def denied(*args, **kwargs):
            raise PermissionError(13, "Access is denied")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "node_modules/electron/dist").mkdir(parents=True)
            (root / "node_modules/electron/dist/electron.exe").touch()
            (root / "electron").mkdir()
            (root / "electron/overlay.cjs").touch()
            client = ElectronOverlayClient("http://localhost:3000", root, root=root, popen=denied, startup_timeout=1.0)
            fallback = Fallback()
            panel = IslandMiniHudController(client, fallback, lambda: (0, 0), scheduler=lambda delay, callback: None)
            try:
                with patch("builtins.print") as printed:
                    self.assertTrue(panel.prewarm())
                self.assertEqual(client.last_failure, "launch_blocked")
            finally:
                client.close()
        lines = " ".join(str(call.args[0]) for call in printed.call_args_list)
        self.assertIn("island_unavailable=true reason=launch_blocked fallback=edge", lines)
        self.assertIn("island_blocked=true", lines)
        self.assertEqual(fallback.calls, ["warm"])

    def test_missing_electron_is_reported_as_missing(self):
        with tempfile.TemporaryDirectory() as directory:
            client = ElectronOverlayClient("http://localhost:3000", Path(directory), root=Path(directory))
            self.assertFalse(client.prewarm())
            self.assertEqual(client.last_failure, "missing")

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
            node = shutil.which("node")
            if node is None or sys.platform != "win32":
                self.skipTest("needs Windows named pipes and node, like the real overlay")
            launched = []
            # Same protocol as electron/overlay.cjs: listen on the private pipe named in
            # the environment, one client, acknowledge on stdout, quit on disconnect.
            relay_js = (
                "const net=require('node:net');let c=null;"
                "const s=net.createServer(k=>{if(c){k.destroy();return}c=k;s.close();"
                "console.log(JSON.stringify({event:'ready'}));let b='';k.setEncoding('utf8');"
                "k.on('data',d=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const v=JSON.parse(b.slice(0,i));b=b.slice(i+1);"
                "console.log(JSON.stringify({id:v.id,event:v.command==='show'?'shown':'hidden'}))}});"
                "k.on('close',()=>process.exit(0))});"
                "s.listen(process.env.BAKSHI_ISLAND_PIPE,()=>console.log(JSON.stringify({event:'listening'})));"
            )
            def relay(command, **options):
                launched.append(command)
                options["env"] = {**options["env"], "PATH": os.environ.get("PATH", "")}
                return subprocess.Popen([node, "-e", relay_js], **options)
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
