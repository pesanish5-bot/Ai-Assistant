"""Private quiet-mode switch shared with the HUD; no microphone data is stored here."""

from __future__ import annotations

import json
from pathlib import Path

from .paths import bakshi_data_dir


def quiet_mode_path() -> Path:
    return bakshi_data_dir() / "state" / "quiet-mode.json"


def quiet_mode_enabled(path: Path | None = None) -> bool:
    """Missing file = off. Damaged file = on (less proactive / safer)."""
    target = path or quiet_mode_path()
    try:
        value = json.loads(target.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return False
    except (OSError, ValueError):
        return True
    return type(value) is dict and value.get("enabled") is True
