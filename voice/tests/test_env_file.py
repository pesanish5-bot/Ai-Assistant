from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from voice.local_endpoint import load_project_env


class ProjectEnvTests(unittest.TestCase):
    def test_allowlisted_values_fill_gaps_without_loading_secrets_or_overrides(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / ".env.local"
            env_file.write_text(
                "\n".join(
                    [
                        "# comment",
                        "OPENAI_API_KEY=sk-test-secret",
                        "GITHUB_TOKEN=ghp-test-secret",
                        'ULTRON_SPEAKER_NAME="Test User"',
                        "ULTRON_LOCAL_BASE_URL=http://localhost:3010",
                        "ULTRON_TIMEZONE=",
                        "export ULTRON_VOICE_MODEL_DIR=/tmp/models",
                        "ULTRON_LOCAL_EVENT_TOKEN=already-set-should-win",
                        "ULTRON_VOICE_FOLLOW_UP_TURNS=2",
                    ]
                ),
                encoding="utf-8",
            )
            environ = {"ULTRON_LOCAL_EVENT_TOKEN": "launcher-token"}
            applied = load_project_env(env_file, environ)

        self.assertEqual(applied, ["ULTRON_SPEAKER_NAME", "ULTRON_LOCAL_BASE_URL", "ULTRON_VOICE_MODEL_DIR", "ULTRON_VOICE_FOLLOW_UP_TURNS"])
        self.assertEqual(environ["ULTRON_SPEAKER_NAME"], "Test User")
        self.assertEqual(environ["ULTRON_LOCAL_BASE_URL"], "http://localhost:3010")
        self.assertEqual(environ["ULTRON_LOCAL_EVENT_TOKEN"], "launcher-token")
        self.assertEqual(environ["ULTRON_VOICE_FOLLOW_UP_TURNS"], "2")
        self.assertNotIn("OPENAI_API_KEY", environ)
        self.assertNotIn("GITHUB_TOKEN", environ)
        self.assertNotIn("ULTRON_TIMEZONE", environ)

    def test_voice_settings_load_but_credential_like_names_never_do(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / ".env.local"
            env_file.write_text(
                "\n".join(
                    [
                        "ULTRON_VOICE_STT_LANGUAGE=en",
                        "ULTRON_VOICE_BARGE_IN=off",
                        "ULTRON_DATA_DIR=D:/ultron-data",
                        "ULTRON_VOICE_CLOUD_API_KEY=sk-test-secret",
                        "ULTRON_VOICE_UPLOAD_TOKEN=test-secret",
                        "GEMINI_API_KEY=test-secret",
                        "ULTRON_LLM_MODEL=some-model",
                    ]
                ),
                encoding="utf-8",
            )
            environ: dict[str, str] = {}
            applied = load_project_env(env_file, environ)

        self.assertEqual(applied, ["ULTRON_VOICE_STT_LANGUAGE", "ULTRON_VOICE_BARGE_IN", "ULTRON_DATA_DIR"])
        self.assertEqual(environ["ULTRON_VOICE_STT_LANGUAGE"], "en")
        self.assertNotIn("ULTRON_VOICE_CLOUD_API_KEY", environ)
        self.assertNotIn("ULTRON_VOICE_UPLOAD_TOKEN", environ)
        self.assertNotIn("GEMINI_API_KEY", environ)
        self.assertNotIn("ULTRON_LLM_MODEL", environ)
