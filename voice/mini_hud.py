"""Siri-style drop-down panel that never steals keyboard focus.

When you are working in another app (or the full HUD is minimised / not the
active window), an activation shows a small always-on-top "Bakshi Mini" Edge
app window at the top of the main screen. It is shown without
activation (SW_SHOWNOACTIVATE, WS_EX_NOACTIVATE), so typing continues in the
current app. It hides itself shortly after the voice turn ends. When the full
HUD is already the active window, it is used as before; when you leave it in
the middle of a talk, the panel drops down then.

Only supported user32 window APIs are used; no input is synthesised.
"""

from __future__ import annotations

import ctypes
import json
import os
import threading
import time
import urllib.parse
import urllib.request
from ctypes import wintypes
from datetime import datetime, timezone
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Protocol

from .local_endpoint import local_base_url
from .reminder_poller import NoRedirect
from .windows_hud import (
    HWND_TOPMOST,
    CtypesWindowApi,
    EdgeAppHudController,
    HudLaunchError,
    HudOpenResult,
    ProcessHandle,
    ProcessLauncher,
    SubprocessLauncher,
    discover_edge_executable,
)

SW_HIDE = 0
SW_SHOWNOACTIVATE = 4
SWP_NOACTIVATE = 0x0010
SWP_SHOWWINDOW = 0x0040
GWL_EXSTYLE = -20
WS_EX_TOPMOST = 0x00000008
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_NOACTIVATE = 0x08000000
MONITOR_DEFAULTTOPRIMARY = 1

MINI_TITLE = "Bakshi Mini [Local]"
# Visible panel size in device-independent pixels (scaled by the monitor DPI).
PANEL_WIDTH = 300
PANEL_HEIGHT = 300
PANEL_RADIUS = 0
# The window is cut to exactly two shapes, matching components/MiniPanel.module.css
# (CSS px inside the 300x300 drop box): the orb circle and the caption bubble.
# Everything else is real empty screen, also for mouse clicks. (Edge renders on
# the GPU, so colour-key transparency does not work for it; shaping does.)
ORB_CENTER = (150, 110)
ORB_RADIUS = 100
CAPTION_BOX = (10, 226, 290, 290)  # left, top, right, bottom
CAPTION_RADIUS = 18
TOP_MARGIN = 12
# Edge app windows draw their own title bar and have invisible resize borders.
# Measured as a per-monitor-DPI-aware process at 125 % scaling (Windows 11,
# Edge 2026): page starts 38 px down (30.4 DIP) and 9 px in (7.2 DIP). The
# window is made larger and clipped with a rounded region so only the panel
# shows; the page draws the panel PAGE_INSET_DIP inside its viewport so a
# pixel of measurement error never reveals the title bar.
# BAKSHI_MINI_TITLEBAR_DIP overrides the title bar height if Edge changes.
EDGE_TITLEBAR_DIP = 30.4
EDGE_BORDER_DIP = 7.2
PAGE_INSET_DIP = 4

HUD_MODES = ("adaptive", "full")


class MiniWindowApi(Protocol):
    def find_window(self, process_id: int | None, title_hint: str) -> int | None: ...
    def show_window(self, hwnd: int, command: int) -> None: ...
    def get_foreground_window(self) -> int | None: ...
    def is_iconic(self, hwnd: int) -> bool: ...
    def add_ex_style(self, hwnd: int, bits: int) -> None: ...
    def place_window(self, hwnd: int, insert_after: int, x: int, y: int, width: int, height: int, flags: int) -> bool: ...
    def main_work_area(self) -> tuple[int, int, int, int]: ...
    def window_title(self, hwnd: int) -> str | None: ...
    def dpi(self, hwnd: int) -> int: ...
    def set_rounded_region(self, hwnd: int, left: int, top: int, right: int, bottom: int, radius: int) -> bool: ...
    def set_orb_shape(
        self, hwnd: int, circle: tuple[int, int, int], bubble: tuple[int, int, int, int], bubble_radius: int,
    ) -> bool: ...


class _MonitorInfo(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("rcMonitor", wintypes.RECT),
        ("rcWork", wintypes.RECT),
        ("dwFlags", wintypes.DWORD),
    ]


class CtypesMiniWindowApi(CtypesWindowApi):
    """Adds the few extra user32 calls the non-activating panel needs."""

    def __init__(self) -> None:
        super().__init__()
        user32 = self._user32
        user32.GetForegroundWindow.restype = wintypes.HWND
        user32.IsIconic.argtypes = [wintypes.HWND]
        user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
        user32.GetWindowLongW.restype = ctypes.c_long
        user32.SetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_long]
        user32.SetWindowLongW.restype = ctypes.c_long
        user32.SetWindowPos.argtypes = [
            wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT,
        ]
        user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
        user32.MonitorFromWindow.restype = wintypes.HANDLE
        user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(_MonitorInfo)]
        user32.SetWindowRgn.argtypes = [wintypes.HWND, wintypes.HANDLE, wintypes.BOOL]
        user32.SetWindowRgn.restype = ctypes.c_int
        self._gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
        self._gdi32.CreateRoundRectRgn.argtypes = [ctypes.c_int] * 6
        self._gdi32.CreateRoundRectRgn.restype = wintypes.HANDLE
        self._gdi32.DeleteObject.argtypes = [wintypes.HANDLE]
        self._get_dpi = getattr(user32, "GetDpiForWindow", None)
        if self._get_dpi is not None:
            self._get_dpi.argtypes = [wintypes.HWND]
            self._get_dpi.restype = wintypes.UINT

    def dpi(self, hwnd: int) -> int:
        value = int(self._get_dpi(wintypes.HWND(hwnd))) if self._get_dpi is not None else 0
        return value if 48 <= value <= 768 else 96

    def set_orb_shape(
        self, hwnd: int, circle: tuple[int, int, int], bubble: tuple[int, int, int, int], bubble_radius: int,
    ) -> bool:
        gdi32 = self._gdi32
        gdi32.CreateEllipticRgn.argtypes = [ctypes.c_int] * 4
        gdi32.CreateEllipticRgn.restype = wintypes.HANDLE
        gdi32.CombineRgn.argtypes = [wintypes.HANDLE] * 3 + [ctypes.c_int]
        gdi32.CombineRgn.restype = ctypes.c_int
        cx, cy, radius = circle
        orb = gdi32.CreateEllipticRgn(cx - radius, cy - radius, cx + radius + 1, cy + radius + 1)
        left, top, right, bottom = bubble
        caption = gdi32.CreateRoundRectRgn(left, top, right + 1, bottom + 1, bubble_radius * 2, bubble_radius * 2)
        try:
            if not orb or not caption or gdi32.CombineRgn(orb, orb, caption, 2) == 0:  # RGN_OR
                if orb:
                    gdi32.DeleteObject(orb)
                return False
            if self._user32.SetWindowRgn(wintypes.HWND(hwnd), orb, True):
                return True  # The system now owns the combined region.
            gdi32.DeleteObject(orb)
            return False
        finally:
            if caption:
                gdi32.DeleteObject(caption)

    def set_rounded_region(self, hwnd: int, left: int, top: int, right: int, bottom: int, radius: int) -> bool:
        region = self._gdi32.CreateRoundRectRgn(left, top, right + 1, bottom + 1, radius * 2, radius * 2)
        if not region:
            return False
        if self._user32.SetWindowRgn(wintypes.HWND(hwnd), region, True):
            return True  # The system now owns the region.
        self._gdi32.DeleteObject(region)
        return False

    def get_foreground_window(self) -> int | None:
        hwnd = self._user32.GetForegroundWindow()
        return int(hwnd) if hwnd else None

    def window_title(self, hwnd: int) -> str | None:
        """Title of one window, or None if the handle is no longer a window."""
        handle = wintypes.HWND(hwnd)
        if not self._user32.IsWindow(handle):
            return None
        length = self._user32.GetWindowTextLengthW(handle)
        buffer = ctypes.create_unicode_buffer(length + 1)
        self._user32.GetWindowTextW(handle, buffer, len(buffer))
        return buffer.value

    def is_iconic(self, hwnd: int) -> bool:
        return bool(self._user32.IsIconic(wintypes.HWND(hwnd)))

    def add_ex_style(self, hwnd: int, bits: int) -> None:
        current = self._user32.GetWindowLongW(wintypes.HWND(hwnd), GWL_EXSTYLE)
        if (current & bits) != bits:
            self._user32.SetWindowLongW(wintypes.HWND(hwnd), GWL_EXSTYLE, ctypes.c_long(current | bits).value)

    def place_window(self, hwnd: int, insert_after: int, x: int, y: int, width: int, height: int, flags: int) -> bool:
        return bool(self._user32.SetWindowPos(
            wintypes.HWND(hwnd), wintypes.HWND(ctypes.c_void_p(insert_after).value), x, y, width, height, flags,
        ))

    def main_work_area(self) -> tuple[int, int, int, int]:
        """The main screen: following the active window put the panel on the other one (owner, 2026-12-24)."""
        monitor = self._user32.MonitorFromWindow(wintypes.HWND(0), MONITOR_DEFAULTTOPRIMARY)
        info = _MonitorInfo()
        info.cbSize = ctypes.sizeof(_MonitorInfo)
        if monitor and self._user32.GetMonitorInfoW(monitor, ctypes.byref(info)):
            rect = info.rcWork
            return int(rect.left), int(rect.top), int(rect.right), int(rect.bottom)
        return 0, 0, 1920, 1080


def _title_matches(title: str | None, hint: str) -> bool:
    if title is None:
        return False
    normalized, expected = title.casefold(), hint.casefold()
    return normalized in {expected, f"{expected} - microsoft edge"}


def panel_rect(work: tuple[int, int, int, int], scale: float = 1.0) -> tuple[int, int, int, int]:
    """Visible panel at the top-centre of the work area, clamped for small screens."""
    left, top, right, bottom = work
    margin = round(TOP_MARGIN * scale)
    width = min(round(PANEL_WIDTH * scale), max(200, right - left - 2 * margin))
    height = min(round(PANEL_HEIGHT * scale), max(100, bottom - top - 2 * margin))
    x = left + (right - left - width) // 2
    return x, top + margin, width, height


def titlebar_dip(environment: dict[str, str] | None = None) -> float:
    raw = (environment if environment is not None else os.environ).get("BAKSHI_MINI_TITLEBAR_DIP", "").strip()
    try:
        value = float(raw)
    except ValueError:
        return EDGE_TITLEBAR_DIP
    return value if 0 <= value <= 80 else EDGE_TITLEBAR_DIP


def framed_rect(
    visible: tuple[int, int, int, int], scale: float, title_dip: float = EDGE_TITLEBAR_DIP,
) -> tuple[tuple[int, int, int, int], tuple[int, int, int, int]]:
    """Window rect that places the panel exactly at `visible`, and the clip region inside it.

    Returns ((x, y, width, height) of the window, (left, top, right, bottom) of
    the region in window coordinates).
    """
    x, y, width, height = visible
    title = round(title_dip * scale)
    border = round(EDGE_BORDER_DIP * scale)
    inset = round(PAGE_INSET_DIP * scale)
    left, top = border + inset, title + inset
    window = (x - left, y - top, width + 2 * left, height + top + border + inset)
    region = (left, top, left + width, top + height)
    return window, region


def orb_shape(
    left: int, top: int, scale: float,
) -> tuple[tuple[int, int, int], tuple[int, int, int, int]]:
    """Window-coordinate circle (cx, cy, r) and caption bubble for a panel whose page box starts at (left, top)."""
    cx, cy = ORB_CENTER
    circle = (left + round(cx * scale), top + round(cy * scale), round(ORB_RADIUS * scale))
    bl, bt, br, bb = CAPTION_BOX
    bubble = (left + round(bl * scale), top + round(bt * scale), left + round(br * scale), top + round(bb * scale))
    return circle, bubble


def enable_per_monitor_dpi() -> bool:
    """Work in real pixels so placement and clipping match what Edge draws.

    Without this, Windows silently rescales every coordinate of this process on
    displays above 100 %. The host creates no windows of its own, so this only
    changes how it measures and positions the Edge panel.
    """
    try:
        user32 = ctypes.WinDLL("user32")
        return bool(user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)))  # PER_MONITOR_AWARE_V2
    except Exception:
        return False


def _schedule(delay: float, callback: Callable[[], None]) -> None:
    timer = threading.Timer(delay, callback)
    timer.daemon = True
    timer.start()


@dataclass(slots=True)
class EdgeMiniHudController:
    """A warm, hidden Edge app window shown on demand without activation."""

    api: MiniWindowApi
    hud_url: str = field(default_factory=lambda: local_base_url() + "/mini")
    title_hint: str = MINI_TITLE
    edge_executable: Path | None = None
    launcher: ProcessLauncher = field(default_factory=SubprocessLauncher)
    scheduler: Callable[[float, Callable[[], None]], None] = _schedule
    # True while something on the panel still needs the user (e.g. an approval).
    keep_open: Callable[[], bool] = lambda: False
    clock: Callable[[], float] = time.monotonic
    recheck_seconds: float = 2.0
    max_hold_seconds: float = 300.0
    window_attempts: int = 40
    retry_interval_seconds: float = 0.1
    _process: ProcessHandle | None = field(default=None, init=False)
    _hwnd: int | None = field(default=None, init=False)
    _generation: int = field(default=0, init=False)
    _lock: threading.Lock = field(default_factory=threading.Lock, init=False)

    def __post_init__(self) -> None:
        parsed = urllib.parse.urlparse(self.hud_url)
        if parsed.scheme != "http" or parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise ValueError("Mini HUD URL must be loopback HTTP")

    def _ensure_window(self) -> tuple[int | None, bool]:
        # Fast path: the remembered panel still exists and still has our title
        # (a closed window's handle can be reused by another program).
        if self._hwnd is not None and _title_matches(self.api.window_title(self._hwnd), self.title_hint):
            return self._hwnd, False
        self._hwnd = None
        hwnd = self.api.find_window(None, self.title_hint)
        if hwnd is not None:
            return hwnd, False
        edge = self.edge_executable or discover_edge_executable()
        self._process = self.launcher.launch([
            str(edge), f"--app={self.hud_url}", "--new-window", "--no-first-run",
            f"--window-size={PANEL_WIDTH + 40},{PANEL_HEIGHT + 60}", "--window-position=-32000,-32000",
        ])
        for attempt in range(self.window_attempts):
            hwnd = self.api.find_window(None, self.title_hint)
            if hwnd is not None:
                return hwnd, True
            if attempt + 1 < self.window_attempts and self.retry_interval_seconds:
                time.sleep(self.retry_interval_seconds)
        return None, True

    def prewarm(self) -> bool:
        """Load the panel once in the background so later activations are instant."""
        with self._lock:
            try:
                hwnd, _ = self._ensure_window()
            except Exception:
                return False
            if hwnd is None:
                return False
            self._hwnd = hwnd
            self.api.add_ex_style(hwnd, WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST)
            if self._generation == 0:
                self.api.show_window(hwnd, SW_HIDE)
            return True

    def show(self) -> HudOpenResult:
        with self._lock:
            self._generation += 1
            try:
                hwnd, launched = self._ensure_window()
            except Exception as error:
                return HudOpenResult(False, False, False, False, False, error=str(error))
            if hwnd is None:
                return HudOpenResult(False, True, False, False, False, error="Bakshi mini panel was not found")
            self._hwnd = hwnd
            self.api.add_ex_style(hwnd, WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST)
            scale = self.api.dpi(hwnd) / 96
            visible = panel_rect(self.api.main_work_area(), scale)
            (x, y, width, height), (left, top, right, bottom) = framed_rect(visible, scale, titlebar_dip())
            self.api.place_window(hwnd, HWND_TOPMOST, x, y, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW)
            # Cut the window to the orb circle + caption bubble: no title bar, no box.
            circle, bubble = orb_shape(left, top, scale)
            if not self.api.set_orb_shape(hwnd, circle, bubble, round(CAPTION_RADIUS * scale)):
                self.api.set_rounded_region(hwnd, left, top, right, bottom, round(PANEL_RADIUS * scale))
            self.api.show_window(hwnd, SW_SHOWNOACTIVATE)
            return HudOpenResult(
                ready=True, launched=launched, reused=not launched,
                foreground_acquired=False, fallback_used=False, hwnd=hwnd,
            )

    def hide_after(self, delay_seconds: float) -> None:
        """Hide once the turn is over, unless shown again or an approval is still waiting."""
        generation = self._generation
        hwnd = self._hwnd
        if hwnd is None:
            return
        deadline = self.clock() + self.max_hold_seconds

        def hide_if_current() -> None:
            if generation != self._generation:
                return
            try:
                hold = bool(self.keep_open())
            except Exception:
                hold = False
            if hold and self.clock() < deadline:
                self.scheduler(self.recheck_seconds, hide_if_current)
                return
            with self._lock:
                if generation == self._generation:
                    self.api.show_window(hwnd, SW_HIDE)

        self.scheduler(max(0.0, delay_seconds), hide_if_current)


class IslandPanel(Protocol):
    def prewarm(self) -> bool: ...
    def show(self) -> HudOpenResult: ...
    def hide_after(self, delay_seconds: float) -> None: ...


@dataclass(slots=True)
class AdaptiveHudController:
    """Use the full HUD only when it is already the active window; otherwise drop down the mini panel."""

    full: EdgeAppHudController
    mini: EdgeMiniHudController | IslandPanel
    api: MiniWindowApi
    mode: str = "adaptive"
    linger_seconds: float = 4.0
    # True while Bakshi listens, thinks or speaks.
    talking: Callable[[], bool] = lambda: False
    watch_seconds: float = 0.3
    _last_was_mini: bool = field(default=False, init=False)
    _was_talking: bool = field(default=False, init=False)
    _away_checks: int = field(default=0, init=False)
    _stopped: threading.Event = field(default_factory=threading.Event, init=False)

    def __post_init__(self) -> None:
        if self.mode not in HUD_MODES:
            raise ValueError(f"HUD mode must be one of {', '.join(HUD_MODES)}")

    def _full_hud_is_active(self) -> bool:
        # Only the active window matters, so inspect that one window instead of
        # enumerating every window. A look-alike title merely routes to the full
        # HUD controller, which still verifies the Edge executable itself.
        hwnd = self.api.get_foreground_window()
        if hwnd is None or self.api.is_iconic(hwnd):
            return False
        return _title_matches(self.api.window_title(hwnd), self.full.title_hint)

    def open_or_focus(self) -> HudOpenResult:
        self._last_was_mini = False
        if self.mode == "full":
            return self.full.open_or_focus()
        try:
            if self._full_hud_is_active():
                return self.full.open_or_focus()
        except Exception:
            pass
        result = self.mini.show()
        if result.ready:
            self._last_was_mini = True
            return result
        print("bakshi.voice.hud mini_unavailable=true fallback=full", flush=True)
        return self.full.open_or_focus()

    def turn_finished(self) -> None:
        """Called after each routed activation completes."""
        if self._last_was_mini:
            self.mini.hide_after(self.linger_seconds)

    def follow(self) -> None:
        """One check: a talk that goes on after the full HUD was minimised or left moves to the panel."""
        if not self.talking():
            if self._was_talking and self._last_was_mini:
                self._last_was_mini = False
                self.mini.hide_after(self.linger_seconds)
            self._was_talking = False
            self._away_checks = 0
            return
        self._was_talking = True
        if self._full_hud_is_active():
            self._away_checks = 0
            if self._last_was_mini:
                self._last_was_mini = False
                self.mini.hide_after(0)
        elif not self._last_was_mini:
            # Twice in a row: switching windows passes through moments without an active one.
            self._away_checks += 1
            if self._away_checks >= 2:
                self._last_was_mini = self.mini.show().ready

    def _watch(self) -> None:
        while not self._stopped.wait(self.watch_seconds):
            try:
                self.follow()
            except Exception as error:
                print(f"bakshi.voice.hud follow_failure={type(error).__name__}", flush=True)

    def prewarm(self) -> bool:
        return self.mode == "full" or self.mini.prewarm()

    def start(self) -> None:
        # Warmup remains behind the existing models-ready / voice-on gate.
        if self.mode != "full":
            threading.Thread(target=self._watch, name="BakshiPanelWatch", daemon=True).start()

    def stop(self) -> None:
        self._stopped.set()
        close = getattr(self.mini, "close", None)
        if close is not None:
            close()


def hud_mode_from_env(environment: dict[str, str] | None = None) -> str:
    value = (environment if environment is not None else os.environ).get("BAKSHI_HUD_MODE", "adaptive").strip().lower()
    if value not in HUD_MODES:
        raise ValueError(f"BAKSHI_HUD_MODE must be one of {', '.join(HUD_MODES)}")
    return value


def parse_pending_approval(body: object, now: datetime | None = None) -> bool:
    """True when the local conversation snapshot holds an unexpired confirmation."""
    if not isinstance(body, dict):
        return False
    pending = body.get("pending")
    if not isinstance(pending, dict) or not isinstance(pending.get("expiresAt"), str):
        return False
    try:
        expires = datetime.fromisoformat(pending["expiresAt"].replace("Z", "+00:00"))
    except ValueError:
        return False
    if expires.tzinfo is None:
        return False
    return expires > (now or datetime.now(timezone.utc))


def local_approval_pending(timeout: float = 1.0) -> bool:
    """Ask the loopback core whether the local conversation waits for approval. Fails closed (False)."""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        with opener.open(local_base_url() + "/api/conversation?sessionId=local", timeout=timeout) as response:
            raw = response.read(65_537)
        if len(raw) > 65_536:
            return False
        return parse_pending_approval(json.loads(raw))
    except Exception:
        return False


def build_adaptive_hud(mode: str | None = None, talking: Callable[[], bool] = lambda: False) -> AdaptiveHudController:
    if os.name != "nt":
        raise HudLaunchError("Bakshi HUD activation requires Windows")
    enable_per_monitor_dpi()
    api = CtypesMiniWindowApi()
    from .desktop_overlay import ElectronOverlayClient, IslandMiniHudController
    def main_screen_point():
        left, top, right, bottom = api.main_work_area()
        return ((left + right) // 2, (top + bottom) // 2)
    fallback = EdgeMiniHudController(api=api, keep_open=local_approval_pending)
    mini = IslandMiniHudController(
        ElectronOverlayClient(local_base_url(), Path(os.environ.get("BAKSHI_DATA_DIR") or Path(__file__).resolve().parents[2] / "data").resolve()),
        fallback, main_screen_point, keep_open=local_approval_pending,
    )
    return AdaptiveHudController(
        full=EdgeAppHudController(),
        mini=mini,
        api=api,
        mode=mode or hud_mode_from_env(),
        talking=talking,
    )
