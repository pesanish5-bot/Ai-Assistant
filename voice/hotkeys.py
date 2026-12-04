"""Global Windows push-to-talk hotkey (Alt+Space) for the activation host.

Uses RegisterHotKey in a dedicated thread. Pressing the chord publishes a
wake-style activation event into the existing mailbox so listening reuses the
same unlocked-session path as the wake word. No Electron or tray dependency.
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import threading
import time
from dataclasses import dataclass
from typing import Callable

from .interaction import EventName, InteractionEvent

MOD_ALT = 0x0001
MOD_NOREPEAT = 0x4000
VK_SPACE = 0x20
WM_HOTKEY = 0x0312
HOTKEY_ID = 0x554C  # "UL"


@dataclass(slots=True)
class PushToTalkHotkey:
    """Register Alt+Space for this process and emit activation events on press."""

    on_activate: Callable[[InteractionEvent], None]
    enabled: Callable[[], bool] = lambda: True
    clock: Callable[[], float] = time.time
    user32: object | None = None
    on_status: Callable[[bool], None] = lambda registered: None
    _thread: threading.Thread | None = None
    _stop: threading.Event | None = None

    def start(self) -> None:
        if self._thread is not None:
            return
        stop = threading.Event()
        self._stop = stop
        thread = threading.Thread(target=self._run, args=(stop,), name="BakshiPushToTalk", daemon=True)
        self._thread = thread
        thread.start()

    def stop(self, timeout: float = 1.0) -> None:
        stop = self._stop
        if stop is not None:
            stop.set()
        thread = self._thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=timeout)
        if thread is None or not thread.is_alive():
            self._thread = None
            self._stop = None

    def _run(self, stop: threading.Event) -> None:
        user32 = self.user32 or ctypes.windll.user32
        if not user32.RegisterHotKey(None, HOTKEY_ID, MOD_ALT | MOD_NOREPEAT, VK_SPACE):
            self.on_status(False)
            print("bakshi.voice.hotkey failure=RegisterHotKey", flush=True)
            return
        print("bakshi.voice.hotkey registered=Alt+Space", flush=True)
        try:
            self._report_status(True)
            msg = wintypes.MSG()
            while not stop.is_set():
                # Peek so Ctrl+C / host stop can unwind without a stuck GetMessage.
                has = user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 1)
                if not has:
                    stop.wait(0.05)
                    continue
                if msg.message == WM_HOTKEY and msg.wParam == HOTKEY_ID:
                    self._handle_press()
                else:
                    user32.TranslateMessage(ctypes.byref(msg))
                    user32.DispatchMessageW(ctypes.byref(msg))
        finally:
            user32.UnregisterHotKey(None, HOTKEY_ID)
            self._report_status(False)

    def _handle_press(self) -> None:
        # One failing gate or callback must not end push-to-talk for the session.
        try:
            if self.enabled():
                self.on_activate(
                    InteractionEvent(
                        EventName.VOICE_WAKE_DETECTED,
                        self.clock(),
                        "push-to-talk-hotkey",
                        {"activation_method": "push_to_talk"},
                    )
                )
        except Exception as error:
            print(f"bakshi.voice.hotkey press_failure={type(error).__name__}", flush=True)

    def _report_status(self, registered: bool) -> None:
        try:
            self.on_status(registered)
        except Exception as error:
            print(f"bakshi.voice.hotkey status_failure={type(error).__name__}", flush=True)
