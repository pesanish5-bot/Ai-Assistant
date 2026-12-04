"""Resolve the shared loopback address for Bakshi's native components."""

import os
import re
from pathlib import Path
from urllib.parse import urlparse

# The voice process must not receive cloud or repository credentials.
PROJECT_ENV_ALLOWLIST = frozenset(
    {
        "BAKSHI_SPEAKER_NAME",
        "BAKSHI_LOCAL_BASE_URL",
        "BAKSHI_VOICE_MODEL_DIR",
        "BAKSHI_VOICE_PYTHON",
        "BAKSHI_TIMEZONE",
        "BAKSHI_LOCAL_EVENT_TOKEN",
        "BAKSHI_VOICE_FOLLOW_UP_TURNS",
        "BAKSHI_VOICE_STT_MODEL",
        "BAKSHI_DATA_DIR",
        "BAKSHI_DEBUG",
    }
)
# Every voice tuning setting (see voice/config.py) is read from the same file,
# so tools run by hand see what the launcher-started host sees.
_VOICE_SETTING = re.compile(r"^BAKSHI_VOICE_[A-Z0-9_]+$")
_CREDENTIAL_NAME = re.compile(r"(API_?KEY|SECRET|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL|(^|_)TOKEN$)")


def is_project_env_key_allowed(key: str) -> bool:
    if key in PROJECT_ENV_ALLOWLIST:
        return True
    return bool(_VOICE_SETTING.match(key)) and not _CREDENTIAL_NAME.search(key)


def local_base_url() -> str:
    value = os.environ.get("BAKSHI_LOCAL_BASE_URL", "http://localhost:3000").rstrip("/")
    parsed = urlparse(value)
    if (parsed.scheme != "http" or parsed.hostname not in {"localhost", "127.0.0.1", "::1"}
            or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment):
        raise ValueError("BAKSHI_LOCAL_BASE_URL must be a loopback HTTP origin")
    port = parsed.port
    if port is not None and not 1 <= port <= 65535:
        raise ValueError("Bakshi local port is invalid")
    return value


def load_project_env(path: Path, environ: dict[str, str] | None = None) -> list[str]:
    """Fill missing allowlisted variables from a local env file.

    Existing values win. Secrets outside the allowlist are ignored. The return
    value is the list of keys applied, never their values.
    """

    target = os.environ if environ is None else environ
    applied: list[str] = []
    if not path.is_file():
        return applied
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if not is_project_env_key_allowed(key) or target.get(key, "").strip():
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
            value = value[1:-1]
        if not value:
            continue
        target[key] = value
        applied.append(key)
    return applied
