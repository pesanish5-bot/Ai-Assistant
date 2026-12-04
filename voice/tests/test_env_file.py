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
                        'BAKSHI_SPEAKER_NAME="Test User"',
                        "BAKSHI_LOCAL_BASE_URL=http://localhost:3010",
                        "BAKSHI_TIMEZONE=",
                        "export BAKSHI_VOICE_MODEL_DIR=/tmp/models",
                        "BAKSHI_LOCAL_EVENT_TOKEN=already-set-should-win",
                        "BAKSHI_VOICE_FOLLOW_UP_TURNS=2",
                    ]
                ),
                encoding="utf-8",
            )
            environ = {"BAKSHI_LOCAL_EVENT_TOKEN": "launcher-token"}
            applied = load_project_env(env_file, environ)

        self.assertEqual(applied, ["BAKSHI_SPEAKER_NAME", "BAKSHI_LOCAL_BASE_URL", "BAKSHI_VOICE_MODEL_DIR", "BAKSHI_VOICE_FOLLOW_UP_TURNS"])
        self.assertEqual(environ["BAKSHI_SPEAKER_NAME"], "Test User")
        self.assertEqual(environ["BAKSHI_LOCAL_BASE_URL"], "http://localhost:3010")
        self.assertEqual(environ["BAKSHI_LOCAL_EVENT_TOKEN"], "launcher-token")
        self.assertEqual(environ["BAKSHI_VOICE_FOLLOW_UP_TURNS"], "2")
        self.assertNotIn("OPENAI_API_KEY", environ)
        self.assertNotIn("GITHUB_TOKEN", environ)
        self.assertNotIn("BAKSHI_TIMEZONE", environ)

    def test_voice_settings_load_but_credential_like_names_never_do(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / ".env.local"
            env_file.write_text(
                "\n".join(
                    [
                        "BAKSHI_VOICE_STT_LANGUAGE=en",
                        "BAKSHI_VOICE_BARGE_IN=off",
                        "BAKSHI_DATA_DIR=D:/bakshi-data",
                        "BAKSHI_VOICE_CLOUD_API_KEY=sk-test-secret",
                        "BAKSHI_VOICE_UPLOAD_TOKEN=test-secret",
                        "GEMINI_API_KEY=test-secret",
                        "BAKSHI_LLM_MODEL=some-model",
                    ]
                ),
                encoding="utf-8",
            )
            environ: dict[str, str] = {}
            applied = load_project_env(env_file, environ)

        self.assertEqual(applied, ["BAKSHI_VOICE_STT_LANGUAGE", "BAKSHI_VOICE_BARGE_IN", "BAKSHI_DATA_DIR"])
        self.assertEqual(environ["BAKSHI_VOICE_STT_LANGUAGE"], "en")
        self.assertNotIn("BAKSHI_VOICE_CLOUD_API_KEY", environ)
        self.assertNotIn("BAKSHI_VOICE_UPLOAD_TOKEN", environ)
        self.assertNotIn("GEMINI_API_KEY", environ)
        self.assertNotIn("BAKSHI_LLM_MODEL", environ)
