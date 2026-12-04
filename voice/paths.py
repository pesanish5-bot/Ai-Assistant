"""Resolve Bakshi private data roots without hardcoding the project folder."""

from __future__ import annotations

import os
from pathlib import Path


def project_root() -> Path:
    return Path(__file__).resolve().parents[1]


def bakshi_data_dir() -> Path:
    configured = os.environ.get("BAKSHI_DATA_DIR", "").strip()
    if configured:
        path = Path(configured).expanduser()
        if not path.is_absolute():
            path = project_root() / path
        return path.resolve()
    return (project_root() / ".bakshi").resolve()


def bakshi_runtime_dir() -> Path:
    return bakshi_data_dir() / "runtime"
