"""Child of the normal launcher; restart only its own activation host."""

from __future__ import annotations

from collections import deque
from collections.abc import Callable
from contextlib import contextmanager
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from uuid import uuid4

from .activation_control import activation_enabled
from .paths import ultron_runtime_dir

RESTART_LIMIT = 3
RESTART_WINDOW = 600
POLL_SECONDS = 0.25


def supervise(
    run_child: Callable[[], int],
    voice_enabled: Callable[[], bool],
    stopped: Callable[[], bool],
    event: Callable[[int, int, int], None],
    exhausted: Callable[[], None],
    *,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
) -> int:
    """First launch is normal; crash retries are bounded and never bypass Voice Off."""
    restarts: deque[float] = deque()
    retry = False
    while not stopped():
        if retry:
            now = clock()
            while restarts and now - restarts[0] >= RESTART_WINDOW:
                restarts.popleft()
            restarts.append(now)
            event(2, len(restarts), 0)
        try:
            code = run_child()
        except OSError:
            code = -1
        if code == 0 or stopped():
            return 0
        now = clock()
        while restarts and now - restarts[0] >= RESTART_WINDOW:
            restarts.popleft()
        event(1, len(restarts), code)
        if len(restarts) >= RESTART_LIMIT:
            event(3, len(restarts), code)
            exhausted()
            return 1
        due = now + (2 ** len(restarts))
        while not stopped() and (clock() < due or not voice_enabled()):
            sleep(POLL_SECONDS)
        retry = True
    return 0


@contextmanager
def windows_server_lifetime(server_pid: int):
    """Wait on a process object, not a repeatedly looked-up, reusable PID."""
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    kernel.WaitForSingleObject.restype = wintypes.DWORD
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    kernel.CloseHandle.restype = wintypes.BOOL
    handle = kernel.OpenProcess(0x00100000, False, server_pid)  # SYNCHRONIZE only
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        yield lambda: kernel.WaitForSingleObject(handle, 0) == 0x102  # WAIT_TIMEOUT: still running
    finally:
        kernel.CloseHandle(handle)


def record_event(runtime: Path, event: int, count: int, exit_code: int) -> None:
    try:
        # Epoch milliseconds, event (1 crash, 2 restart, 3 exhausted), count, code.
        with (runtime / "voice-supervisor.log").open("a", encoding="utf-8") as log:
            log.write(f"{time.time_ns() // 1_000_000} {event:d} {count:d} {exit_code:d}\n")
    except OSError:
        pass  # A logging failure must not change the restart policy.


def record_limit(runtime: Path) -> None:
    target = runtime / "voice-status.json"
    temporary = target.with_name(f"voice-status.supervisor.{uuid4().hex}.tmp")
    try:
        temporary.write_text(json.dumps({
            "state": "stopped", "reason": "supervisor_limit", "since": time.time_ns() // 1_000_000,
        }), encoding="utf-8")
        temporary.replace(target)
    except OSError:
        pass
    finally:
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            pass


def run_session(server_alive: Callable[[], bool], runtime: Path, voice_args: list[str]) -> int:
    stop_marker = runtime / "voice-supervisor.stop"
    original_ready = os.environ.get("ULTRON_ACTIVATION_READY_FILE")
    launcher_ready = Path(original_ready) if original_ready else None
    startup_announced = False

    def stopped() -> bool:
        return not server_alive() or stop_marker.exists()

    def run_child() -> int:
        nonlocal startup_announced
        if stopped():
            return 0
        child_ready = runtime / f"activation-worker.{uuid4().hex}.signal" if launcher_ready and not startup_announced else None
        environment = os.environ.copy()  # The launcher already withheld cloud credentials.
        environment.pop("ULTRON_ACTIVATION_READY_FILE", None)
        if child_ready:
            environment["ULTRON_ACTIVATION_READY_FILE"] = str(child_ready)
        try:
            with subprocess.Popen([sys.executable, "-m", "voice.run_background", *voice_args], env=environment) as child:
                ready_since = None
                while (code := child.poll()) is None:
                    if not server_alive():
                        # Normally stop-ultron ends the verified supervisor tree.
                        # If the HUD died instead, never leave the voice worker listening.
                        if not stop_marker.exists():
                            child.terminate()
                        return 0
                    if child_ready and launcher_ready and not startup_announced and child_ready.is_file() and not stopped():
                        now = time.monotonic()
                        if ready_since is None:
                            ready_since = now
                        elif now - ready_since >= POLL_SECONDS:
                            launcher_ready.touch(exist_ok=True)
                            startup_announced = True
                            child_ready.unlink(missing_ok=True)
                    time.sleep(POLL_SECONDS)
                if startup_announced and launcher_ready and launcher_ready.is_file():
                    # A failed worker must not hand a stale proof to the startup wait.
                    launcher_ready.unlink(missing_ok=True)
                    startup_announced = False
                return code
        finally:
            if child_ready:
                child_ready.unlink(missing_ok=True)

    return supervise(
        run_child, lambda: activation_enabled(runtime / "activation-control.json"), stopped,
        lambda *entry: record_event(runtime, *entry), lambda: record_limit(runtime),
    )


def main() -> int:
    if os.name != "nt" or len(sys.argv) < 2 or not sys.argv[1].isdigit():
        return 2
    server_pid = int(sys.argv[1])
    if not 0 < server_pid <= 0xFFFFFFFF:
        return 2
    try:
        with windows_server_lifetime(server_pid) as server_alive:
            return run_session(server_alive, ultron_runtime_dir(), sys.argv[2:])
    except OSError:
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
