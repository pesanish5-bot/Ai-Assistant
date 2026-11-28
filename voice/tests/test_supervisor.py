import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from voice.supervisor import record_event, record_limit, run_session, supervise, windows_server_lifetime


class SupervisorTests(unittest.TestCase):
    def simulation(self, attempts, *, voice=lambda _time: True, stop=lambda _time: False):
        clock = [0.0]
        launched = []
        events = []
        limits = []
        codes = iter(attempts)

        def launch():
            launched.append(clock[0])
            elapsed, code = next(codes)
            clock[0] += elapsed
            return code

        def sleep(delay):
            clock[0] += delay

        supervise(
            launch, lambda: voice(clock[0]), lambda: stop(clock[0]),
            lambda *event: events.append(event), lambda: limits.append(clock[0]),
            clock=lambda: clock[0], sleep=sleep,
        )
        return launched, events, limits

    def test_three_retries_then_stop_with_backoff_after_crashes(self):
        launched, events, limits = self.simulation([(0, 11)] * 4)
        self.assertEqual(launched, [0, 1, 3, 7])
        self.assertEqual([event[1] for event in events if event[0] == 2], [1, 2, 3])
        self.assertEqual(events[-1], (3, 3, 11))
        self.assertEqual(limits, [7])

    def test_clean_exit_and_deliberate_stop_during_backoff_never_restart(self):
        self.assertEqual(self.simulation([(0, 0)])[0], [0])
        starts, _, limits = self.simulation([(0, 1)], stop=lambda now: now >= 0.5)
        self.assertEqual(starts, [0])
        self.assertEqual(limits, [])

    def test_voice_off_does_not_restart_until_explicitly_on(self):
        starts, _, limits = self.simulation([(0, 4), (0, 0)], voice=lambda now: now >= 5)
        self.assertEqual(starts, [0, 5])
        self.assertEqual(limits, [])

    def test_old_restarts_age_out_of_the_rolling_window(self):
        starts, _, limits = self.simulation([(0, 1), (0, 1), (601, 1), (0, 1), (0, 0)])
        self.assertEqual(len(starts), 5)
        self.assertEqual(starts[:3], [0, 1, 3])
        self.assertEqual(limits, [])

    def test_log_is_numeric_and_limit_is_an_explicit_at_rest_status(self):
        with tempfile.TemporaryDirectory() as directory:
            runtime = Path(directory)
            record_event(runtime, 1, 0, -1)
            record_limit(runtime)
            log = (runtime / "voice-supervisor.log").read_text(encoding="utf-8")
            self.assertRegex(log, r"^\d+ 1 0 -1\n$")
            status = json.loads((runtime / "voice-status.json").read_text(encoding="utf-8"))
            self.assertEqual(status["reason"], "supervisor_limit")
            self.assertEqual(status["state"], "stopped")
            self.assertNotIn("pid", status)
            self.assertIsInstance(status["since"], int)

    def test_launcher_readiness_comes_from_a_live_worker_and_no_stale_marker_remains(self):
        with tempfile.TemporaryDirectory() as directory:
            runtime = Path(directory)
            launcher_ready = runtime / "launcher-ready.signal"
            observed = []

            class FixtureWorker:
                def __init__(self, *, env):
                    self.ready = Path(env["ULTRON_ACTIVATION_READY_FILE"])

                def __enter__(self):
                    return self

                def __exit__(self, *_exc):
                    return False

                def poll(self):
                    if launcher_ready.exists():
                        observed.append(True)
                        return 0
                    self.ready.touch()
                    return None

            def launch(args, *, env):
                self.assertEqual(args[1:], ["-m", "voice.run_background", "--open-only"])
                return FixtureWorker(env=env)

            ticks = iter((0, 0.25))
            with patch.dict(os.environ, {"ULTRON_ACTIVATION_READY_FILE": str(launcher_ready)}), \
                    patch("voice.supervisor.subprocess.Popen", side_effect=launch), \
                    patch("voice.supervisor.time.sleep"), \
                    patch("voice.supervisor.time.monotonic", side_effect=ticks):
                self.assertEqual(run_session(lambda: True, runtime, ["--open-only"]), 0)
            self.assertEqual(observed, [True])
            self.assertEqual(list(runtime.iterdir()), [])

    @unittest.skipUnless(os.name == "nt", "Windows process handles")
    def test_server_lifetime_uses_the_original_process_handle(self):
        with subprocess.Popen([sys.executable, "-B", "-c", "import time; time.sleep(30)"]) as child:
            try:
                with windows_server_lifetime(child.pid) as alive:
                    self.assertTrue(alive())
                    child.terminate()
                    child.wait(timeout=10)
                    self.assertFalse(alive())
            finally:
                if child.poll() is None:
                    child.kill()
