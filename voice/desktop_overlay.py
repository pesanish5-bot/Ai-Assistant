"""Private pipe to the sandboxed island. No cloud/native-event credentials cross it."""
from __future__ import annotations

import json
import os
import queue
import secrets
import subprocess
import threading
import time
from pathlib import Path

from .windows_hud import HudOpenResult


def overlay_environment(base_url: str, data_dir: str, pipe: str) -> dict[str, str]:
    allowed = {"SYSTEMROOT", "WINDIR", "TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "USERPROFILE", "PATH"}
    env = {key: value for key, value in os.environ.items() if key.upper() in allowed}
    env.update(BAKSHI_LOCAL_BASE_URL=base_url, BAKSHI_DATA_DIR=data_dir, BAKSHI_ISLAND_PIPE=pipe)
    return env


def new_pipe_name() -> str:
    """Per-launch private command pipe. Electron's GUI main process cannot read stdin on Windows."""
    return "\\\\.\\pipe\\bakshi-island-" + secrets.token_hex(16)


def _open_pipe(name: str):
    return open(name, "wb", buffering=0)


class ElectronOverlayClient:
    """One warm child, bounded acknowledgments; closing the pipe shuts it down if the host dies."""

    def __init__(self, base_url: str, data_dir: Path, *, root: Path | None = None,
                 popen=subprocess.Popen, startup_timeout: float = 35.0, open_pipe=_open_pipe):
        self.root = root or Path(__file__).resolve().parents[1]
        self.base_url, self.data_dir = base_url, data_dir
        self.popen, self.startup_timeout, self.open_pipe = popen, startup_timeout, open_pipe
        self.process = None
        self.pipe = None
        self._pipe_name = ""
        self._listening = threading.Event()
        self._ready = threading.Event()
        self._replies = queue.Queue(maxsize=32)
        self._lock = threading.RLock()
        self._sequence = 0
        # Why the last start failed, for one privacy-safe log line (never Chromium output).
        self.last_failure = ""

    def _read(self, process) -> None:
        replies = self._replies
        try:
            for line in iter(lambda: process.stdout.readline(8193), ""):
                if len(line) > 8192:
                    break
                try:
                    message = json.loads(line)
                    if not isinstance(message, dict): continue
                    if message.get("event") == "listening" and self.process is process: self._listening.set()
                    elif message.get("event") == "ready" and self.process is process: self._ready.set()
                    elif message.get("event") in {"shown", "hidden"}:
                        try: replies.put_nowait(message)
                        except queue.Full: pass
                except (ValueError, TypeError):
                    pass  # Never copy Chromium output or page contents into voice logs.
        except (OSError, ValueError):
            pass

    def _spawn(self, executable: Path, script: Path, timeout: float):
        # Windows reputation/policy checks may block inside CreateProcess itself.
        # Bound that call as well as the renderer startup; never stall a voice turn.
        condition = threading.Condition()
        result = {"done": False, "abandoned": False, "process": None, "failure": ""}
        def launch():
            process = None
            try:
                process = self.popen([str(executable), str(script)], cwd=str(self.root),
                    env=overlay_environment(self.base_url, str(self.data_dir), self._pipe_name),
                    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                    text=True, encoding="utf-8", bufsize=1, close_fds=True,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            except PermissionError:
                # Windows or an antivirus refused to run electron.exe (Access is denied).
                result["failure"] = "launch_blocked"
            except (OSError, ValueError):
                result["failure"] = "launch_failed"
            with condition:
                abandoned = result["abandoned"]
                result.update(done=True, process=None if abandoned else process)
                condition.notify_all()
            if abandoned and process is not None:
                self._dispose(process)
        threading.Thread(target=launch, daemon=True, name="BakshiIslandLaunch").start()
        with condition:
            if not condition.wait_for(lambda: result["done"], timeout):
                result["abandoned"] = True
                self.last_failure = "launch_timeout"
                return None
            if result["failure"]:
                self.last_failure = result["failure"]
            return result["process"]

    def prewarm(self) -> bool:
        with self._lock:
            if self.process is not None and self.process.poll() is None and self._ready.is_set():
                return True
            self.close()
            executable = self.root / "node_modules/electron/dist/electron.exe"
            script = self.root / "electron/overlay.cjs"
            if not executable.is_file() or not script.is_file():
                self.last_failure = "missing"
                return False
            self.last_failure = ""
            self._ready.clear()
            self._listening.clear()
            self._pipe_name = new_pipe_name()
            self._replies = queue.Queue(maxsize=32)
            try:
                deadline = time.monotonic() + self.startup_timeout
                self.process = self._spawn(executable, script, self.startup_timeout)
                if self.process is None: return False
                threading.Thread(target=self._read, args=(self.process,), daemon=True, name="BakshiIslandPipe").start()
                while self.process.poll() is None and time.monotonic() < deadline:
                    if self._listening.wait(0.1): break
                if not self._listening.is_set():
                    self.last_failure = "exited" if self.process.poll() is not None else "no_pipe"
                    raise OSError("island pipe never opened")
                self.pipe = self.open_pipe(self._pipe_name)
                while self.process.poll() is None and time.monotonic() < deadline:
                    if self._ready.wait(0.1): return True
                self.last_failure = "not_ready"
            except (OSError, ValueError):
                pass
            self.close()
            return False

    def request(self, command: str, point: tuple[int, int] | None = None) -> bool:
        if command not in {"show", "hide"}: return False
        with self._lock:
            if command == "hide":
                if self.process is None or self.process.poll() is not None or not self._ready.is_set(): return False
            elif not self.prewarm(): return False
            self._sequence += 1
            payload = {"command": command, "id": self._sequence}
            if point is not None: payload["point"] = {"x": point[0], "y": point[1]}
            try:
                self.pipe.write((json.dumps(payload) + "\n").encode("utf-8"))
                deadline = time.monotonic() + 3.0
                while time.monotonic() < deadline:
                    reply = self._replies.get(timeout=max(0.01, deadline - time.monotonic()))
                    if reply.get("id") == self._sequence:
                        return reply.get("event") == ("shown" if command == "show" else "hidden")
            except (OSError, ValueError, queue.Empty):
                pass
            self.close()
            return False

    def close(self) -> None:
        with self._lock:
            process, self.process = self.process, None
            pipe, self.pipe = self.pipe, None
            if pipe is not None:
                try: pipe.close()  # Disconnecting is the lifecycle signal.
                except OSError: pass
            self._ready.clear()
            self._listening.clear()
            if process is None: return
            self._dispose(process)

    @staticmethod
    def _dispose(process) -> None:
        try:
            process.wait(timeout=2)
        except (OSError, subprocess.TimeoutExpired):
            if process.poll() is None:
                process.kill()
                process.wait(timeout=2)
        finally:
            if process.stdout: process.stdout.close()


def _schedule(delay, callback):
    timer = threading.Timer(delay, callback)
    timer.daemon = True
    timer.start()


class IslandMiniHudController:
    """Prefer Electron, retain the existing Edge fallback and approval linger."""

    def __init__(self, client, fallback, foreground_point, *, keep_open=lambda: False,
                 scheduler=_schedule, clock=time.monotonic):
        self.client, self.fallback, self.foreground_point = client, fallback, foreground_point
        self.keep_open, self.scheduler, self.clock = keep_open, scheduler, clock
        self._fallback = False
        self._closed = False
        self._generation = 0
        self._lock = threading.RLock()

    def prewarm(self) -> bool:
        with self._lock:
            if self._closed: return False
            if not self._fallback and self.client.prewarm(): return True
            if not self._fallback:
                self._report_fallback()
            self.client.close()
            self._fallback = True
            return self.fallback.prewarm()

    def show(self) -> HudOpenResult:
        with self._lock:
            if self._closed: return HudOpenResult(False, False, False, False, False, error="Island stopped")
            self._generation += 1
            if not self._fallback:
                try:
                    if self.client.request("show", self.foreground_point()):
                        return HudOpenResult(True, False, True, False, False)
                except Exception:
                    pass
                self._report_fallback()
                self.client.close()
                self._fallback = True
            return self.fallback.show()

    def _report_fallback(self) -> None:
        reason = getattr(self.client, "last_failure", "") or "unknown"
        print(f"bakshi.voice.hud island_unavailable=true reason={reason} fallback=edge", flush=True)
        if reason == "launch_blocked":
            print("bakshi.voice.hud island_blocked=true hint=allow_electron_exe_in_antivirus", flush=True)

    def hide_after(self, delay_seconds: float) -> None:
        if self._fallback:
            self.fallback.hide_after(delay_seconds)
            return
        generation = self._generation
        deadline = self.clock() + 300

        def hide():
            with self._lock:
                if generation != self._generation: return
                try: hold = self.keep_open()
                except Exception: hold = False
                if hold and self.clock() < deadline:
                    self.scheduler(2, hide)
                else:
                    self.client.request("hide")
        self.scheduler(max(0, delay_seconds), hide)

    def close(self):
        with self._lock:
            self._closed = True
            self._generation += 1
            self.client.close()
