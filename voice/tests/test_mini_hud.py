import unittest
from pathlib import Path

from voice.mini_hud import (
    MINI_TITLE,
    SW_HIDE,
    SW_SHOWNOACTIVATE,
    SWP_NOACTIVATE,
    WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW,
    AdaptiveHudController,
    EdgeMiniHudController,
    hud_mode_from_env,
    panel_rect,
)
from voice.windows_hud import HWND_TOPMOST, HudOpenResult

FULL_TITLE = "Bakshi HUD [Local]"


class FakeApi:
    def __init__(self):
        self.windows = {}  # title -> hwnd
        self.foreground = 500  # some other app, e.g. Brave
        self.iconic = set()
        self.calls = []
        self.finds = 0

    def find_window(self, process_id, title_hint):
        self.finds += 1
        return self.windows.get(title_hint)

    def window_title(self, hwnd):
        for title, handle in self.windows.items():
            if handle == hwnd:
                return title
        return "Brave" if hwnd == 500 else None

    def show_window(self, hwnd, command):
        self.calls.append(("show", hwnd, command))

    def get_foreground_window(self):
        return self.foreground

    def is_iconic(self, hwnd):
        return hwnd in self.iconic

    def add_ex_style(self, hwnd, bits):
        self.calls.append(("exstyle", hwnd, bits))

    def place_window(self, hwnd, insert_after, x, y, width, height, flags):
        self.calls.append(("place", hwnd, insert_after, x, y, width, height, flags))
        return True

    def main_work_area(self):
        return (0, 0, 1920, 1040)

    dpi_value = 96

    def dpi(self, hwnd):
        return self.dpi_value

    def set_rounded_region(self, hwnd, left, top, right, bottom, radius):
        self.calls.append(("region", hwnd, left, top, right, bottom, radius))
        return True

    def set_orb_shape(self, hwnd, circle, bubble, bubble_radius):
        self.calls.append(("shape", hwnd, circle, bubble, bubble_radius))
        return True

    def set_foreground_window(self, hwnd):  # must never be called for the mini panel
        raise AssertionError("mini panel stole focus")


class FakeLauncher:
    def __init__(self, api, hwnd=77):
        self.api, self.hwnd, self.commands = api, hwnd, []

    def launch(self, command):
        self.commands.append(command)
        self.api.windows[MINI_TITLE] = self.hwnd + len(self.commands) - 1

        class Process:
            pid = 1234
            def poll(self): return None
        return Process()


class FakeFull:
    title_hint = FULL_TITLE

    def __init__(self):
        self.opened = 0

    def open_or_focus(self):
        self.opened += 1
        return HudOpenResult(True, False, True, True, False, hwnd=9)


class ManualScheduler:
    def __init__(self):
        self.pending = []

    def __call__(self, delay, callback):
        self.pending.append((delay, callback))

    def run_all(self):
        pending, self.pending = self.pending, []
        for _, callback in pending:
            callback()


def make(api, scheduler=None, mode="adaptive"):
    launcher = FakeLauncher(api)
    mini = EdgeMiniHudController(
        api=api, hud_url="http://localhost:3000/mini", edge_executable=Path("C:/edge/msedge.exe"),
        launcher=launcher, scheduler=scheduler or ManualScheduler(), retry_interval_seconds=0,
    )
    full = FakeFull()
    return AdaptiveHudController(full=full, mini=mini, api=api, mode=mode), full, launcher, mini


class MiniHudTests(unittest.TestCase):
    def test_activation_while_in_another_app_drops_down_without_focus(self):
        api = FakeApi()
        hud, full, launcher, _ = make(api)
        result = hud.open_or_focus()
        self.assertTrue(result.ready)
        self.assertFalse(result.foreground_acquired)
        self.assertEqual(full.opened, 0)
        self.assertIn("--app=http://localhost:3000/mini", launcher.commands[0])
        self.assertIn(("exstyle", 77, WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | 0x8), api.calls)
        place = next(call for call in api.calls if call[0] == "place")
        _, hwnd, insert_after, x, y, width, height, flags = place
        self.assertEqual((hwnd, insert_after), (77, HWND_TOPMOST))
        self.assertTrue(flags & SWP_NOACTIVATE)
        # The page lands top-centre of the monitor the user is working on; the
        # window is larger so Edge's 36 px title bar and 8 px borders sit outside
        # the rounded clip region.
        visible_x = (1920 - 300) // 2
        # 100 %: title 30 px, border 7 px, page inset 4 px.
        self.assertEqual((x, y, width, height), (visible_x - 11, 12 - 34, 300 + 22, 300 + 34 + 11))
        # Cut to the orb circle + caption bubble (page box starts at 11, 34).
        shape = next(call for call in api.calls if call[0] == "shape")
        self.assertEqual(shape, ("shape", 77, (11 + 150, 34 + 110, 100), (11 + 10, 34 + 226, 11 + 290, 34 + 290), 18))
        names = [call[0] for call in api.calls]
        self.assertNotIn("region", names, "the box-shaped fallback is not used")
        self.assertLess(names.index("shape"), names.index("show"))

    def test_shape_failure_falls_back_to_the_clipped_box(self):
        api = FakeApi()
        api.set_orb_shape = lambda *args: False
        hud, _, _, _ = make(api)
        self.assertTrue(hud.open_or_focus().ready)
        self.assertIn("region", [call[0] for call in api.calls])
        self.assertIn(("show", 77, SW_SHOWNOACTIVATE), api.calls)

    def test_high_dpi_scales_panel_title_bar_and_corners(self):
        api = FakeApi()
        api.dpi_value = 144  # 150 % display scaling
        hud, _, _, _ = make(api)
        hud.open_or_focus()
        place = next(call for call in api.calls if call[0] == "place")
        shape = next(call for call in api.calls if call[0] == "shape")
        # 150 %: title 46 px, border 11 px, inset 6 px; shapes scale too.
        self.assertEqual(place[5:7], (450 + 34, 450 + 52 + 17))
        self.assertEqual(shape[2:], ((17 + 225, 52 + 165, 150), (17 + 15, 52 + 339, 17 + 435, 52 + 435), 27))

    def test_measured_edge_chrome_at_125_percent(self):
        from voice.mini_hud import framed_rect
        window, region = framed_rect((100, 12, 600, 170), 1.25)
        # Page measured at 38 px down / 9 px in; panel drawn 5 px inside it.
        self.assertEqual(region[:2], (9 + 5, 38 + 5))
        self.assertEqual(window[:2], (100 - 14, 12 - 43))

    def test_active_full_hud_is_used_as_before(self):
        api = FakeApi()
        api.windows[FULL_TITLE] = 9
        api.foreground = 9
        hud, full, launcher, _ = make(api)
        hud.open_or_focus()
        self.assertEqual(full.opened, 1)
        self.assertEqual(launcher.commands, [])

    def test_minimised_or_background_full_hud_still_gets_the_mini_panel(self):
        for minimised in (True, False):
            api = FakeApi()
            api.windows[FULL_TITLE] = 9
            if minimised:
                api.iconic.add(9)
                api.foreground = 9
            hud, full, _, _ = make(api)
            hud.open_or_focus()
            self.assertEqual(full.opened, 0, f"minimised={minimised}")

    def test_mini_failure_falls_back_to_the_full_hud(self):
        api = FakeApi()
        hud, full, launcher, mini = make(api)
        launcher.launch = lambda command: (_ for _ in ()).throw(OSError("edge missing"))
        self.assertTrue(hud.open_or_focus().ready)
        self.assertEqual(full.opened, 1)

    def test_full_mode_never_uses_the_mini_panel(self):
        api = FakeApi()
        hud, full, launcher, _ = make(api, mode="full")
        hud.open_or_focus()
        self.assertEqual((full.opened, launcher.commands), (1, []))
        with self.assertRaises(ValueError):
            make(api, mode="sideways")

    def test_panel_hides_after_the_turn_unless_shown_again(self):
        api = FakeApi()
        scheduler = ManualScheduler()
        hud, _, _, _ = make(api, scheduler)
        hud.open_or_focus()
        hud.turn_finished()
        self.assertEqual(scheduler.pending[0][0], 4.0)
        hud.open_or_focus()  # a new wake before the old hide fires
        scheduler.run_all()
        self.assertNotIn(("show", 77, SW_HIDE), api.calls)
        hud.turn_finished()
        scheduler.run_all()
        self.assertEqual(api.calls[-1], ("show", 77, SW_HIDE))

    def test_full_hud_turn_does_not_schedule_a_hide(self):
        api = FakeApi()
        api.windows[FULL_TITLE] = 9
        api.foreground = 9
        scheduler = ManualScheduler()
        hud, _, _, _ = make(api, scheduler)
        hud.open_or_focus()
        hud.turn_finished()
        self.assertEqual(scheduler.pending, [])

    def test_leaving_the_full_hud_during_a_talk_brings_the_panel(self):
        api = FakeApi()
        api.windows[FULL_TITLE] = 9
        api.foreground = 9
        scheduler = ManualScheduler()
        hud, _, _, _ = make(api, scheduler)
        talk = {"on": False}
        hud.talking = lambda: talk["on"]
        shown = lambda: [call for call in api.calls if call[:3] == ("show", 77, SW_SHOWNOACTIVATE)]
        hud.open_or_focus()
        talk["on"] = True
        hud.follow()
        api.iconic.add(9)  # minimised while he speaks
        hud.follow()
        self.assertEqual(shown(), [], "one check may be a passing moment")
        hud.follow()
        hud.follow()
        self.assertEqual(len(shown()), 1)
        api.iconic.clear()  # the full HUD is back: the panel leaves at once
        hud.follow()
        scheduler.run_all()
        self.assertEqual(api.calls[-1], ("show", 77, SW_HIDE))
        api.foreground = 500
        hud.follow()
        hud.follow()
        self.assertEqual(len(shown()), 2)
        talk["on"] = False
        hud.follow()
        hud.turn_finished()
        self.assertEqual([delay for delay, _ in scheduler.pending], [4.0])
        for _ in range(3):
            hud.follow()
        self.assertEqual(len(shown()), 2, "nothing pops up without a talk")

    def test_prewarm_loads_hidden_and_reuses_the_window(self):
        api = FakeApi()
        hud, _, launcher, _ = make(api)
        self.assertTrue(hud.prewarm())
        self.assertEqual(api.calls[-1], ("show", 77, SW_HIDE))
        hud.open_or_focus()
        self.assertEqual(len(launcher.commands), 1)

    def test_repeat_activations_reuse_the_remembered_window_without_scanning(self):
        api = FakeApi()
        hud, _, launcher, _ = make(api)
        hud.prewarm()
        scans = api.finds
        for _ in range(3):
            self.assertTrue(hud.open_or_focus().ready)
        self.assertEqual(api.finds, scans, "no window enumeration after the panel is known")
        self.assertEqual(len(launcher.commands), 1)

    def test_closed_or_reused_handle_is_not_trusted(self):
        api = FakeApi()
        hud, _, launcher, mini = make(api)
        hud.prewarm()
        del api.windows[MINI_TITLE]          # the user closed the panel window
        api.windows["Notepad"] = 77          # Windows reused its handle for another app
        api.calls.clear()
        result = hud.open_or_focus()
        self.assertEqual(len(launcher.commands), 2, "a fresh panel is launched")
        self.assertTrue(result.ready)
        self.assertEqual(result.hwnd, 78)
        touched = {call[1] for call in api.calls if call[0] in {"place", "show", "exstyle"}}
        self.assertEqual(touched, {78}, "the other app's window is never moved or restyled")

    def test_full_hud_check_inspects_only_the_active_window(self):
        api = FakeApi()
        api.windows[FULL_TITLE + " - Microsoft Edge"] = 9
        api.foreground = 9
        hud, full, _, _ = make(api)
        before = api.finds
        hud.open_or_focus()
        self.assertEqual(full.opened, 1)
        self.assertEqual(api.finds, before)

    def test_panel_stays_while_an_approval_waits_then_hides(self):
        api = FakeApi()
        scheduler = ManualScheduler()
        hud, _, _, mini = make(api, scheduler)
        waiting = {"pending": True}
        mini.keep_open = lambda: waiting["pending"]
        hud.open_or_focus()
        hud.turn_finished()
        scheduler.run_all()  # first check: still waiting
        self.assertNotIn(("show", 77, SW_HIDE), api.calls)
        self.assertEqual(scheduler.pending[0][0], mini.recheck_seconds)
        waiting["pending"] = False  # user approved or denied in the panel
        scheduler.run_all()
        self.assertEqual(api.calls[-1], ("show", 77, SW_HIDE))

    def test_approval_hold_is_bounded_and_fails_closed(self):
        api = FakeApi()
        scheduler = ManualScheduler()
        now = {"t": 0.0}
        hud, _, _, mini = make(api, scheduler)
        mini.clock = lambda: now["t"]
        mini.keep_open = lambda: True
        hud.open_or_focus()
        hud.turn_finished()
        now["t"] = mini.max_hold_seconds + 1
        scheduler.run_all()
        self.assertEqual(api.calls[-1], ("show", 77, SW_HIDE))

        def broken():
            raise OSError("core offline")
        mini.keep_open = broken
        hud.open_or_focus()
        hud.turn_finished()
        scheduler.run_all()
        self.assertEqual(api.calls[-1], ("show", 77, SW_HIDE))

    def test_pending_approval_parsing(self):
        from datetime import datetime, timezone
        from voice.mini_hud import parse_pending_approval
        now = datetime(2026, 11, 21, 12, 0, tzinfo=timezone.utc)
        self.assertTrue(parse_pending_approval({"pending": {"expiresAt": "2026-11-21T12:05:00.000Z"}}, now))
        self.assertFalse(parse_pending_approval({"pending": {"expiresAt": "2026-11-21T11:59:00Z"}}, now))
        self.assertFalse(parse_pending_approval({"pending": None}, now))
        self.assertFalse(parse_pending_approval({"pending": {"expiresAt": "soon"}}, now))
        self.assertFalse(parse_pending_approval({"pending": {"expiresAt": "2026-11-21T12:05:00"}}, now))
        self.assertFalse(parse_pending_approval([], now))

    def test_layout_and_settings(self):
        self.assertEqual(panel_rect((0, 0, 1366, 728)), ((1366 - 300) // 2, 12, 300, 300))
        self.assertEqual(panel_rect((0, 0, 300, 200))[2], 276)
        from voice.mini_hud import titlebar_dip
        self.assertEqual(titlebar_dip({}), 30.4)
        self.assertEqual(titlebar_dip({"BAKSHI_MINI_TITLEBAR_DIP": "32"}), 32.0)
        self.assertEqual(titlebar_dip({"BAKSHI_MINI_TITLEBAR_DIP": "999"}), 30.4)
        self.assertEqual(titlebar_dip({"BAKSHI_MINI_TITLEBAR_DIP": "tall"}), 30.4)
        self.assertEqual(hud_mode_from_env({}), "adaptive")
        self.assertEqual(hud_mode_from_env({"BAKSHI_HUD_MODE": " FULL "}), "full")
        with self.assertRaises(ValueError):
            hud_mode_from_env({"BAKSHI_HUD_MODE": "tiny"})
        with self.assertRaises(ValueError):
            EdgeMiniHudController(api=FakeApi(), hud_url="https://evil.example/mini")


if __name__ == "__main__":
    unittest.main()
