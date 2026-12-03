from __future__ import annotations

import hashlib
import io
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import call, patch

from voice.download_stage3_models import download, main, verify_sha256


class ModelDownloadIntegrityTests(unittest.TestCase):
    def test_multilingual_opt_in_uses_pinned_asset_and_validates_before_install(self) -> None:
        prefix = "kokoro-multi-lang-v1_0"
        size = 349_886_476
        digest = "60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4"
        url = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/{prefix}.tar.bz2"

        for has_lexicon in (True, False):
            with self.subTest(has_lexicon=has_lexicon), tempfile.TemporaryDirectory() as temporary:
                model_root = Path(temporary)
                sherpa_root = model_root / "sherpa-onnx"
                archive = sherpa_root / f"{prefix}.tar.bz2"

                def fake_download(_url, destination, **_kwargs):
                    if destination.name == "silero_vad.onnx":
                        destination.write_bytes(b"x" * 200_000)
                        return
                    names = ["model.onnx", "voices.bin", "tokens.txt"]
                    if has_lexicon:
                        names.append("lexicon-us-en.txt")
                    with tarfile.open(destination, "w:bz2") as bundle:
                        language = tarfile.TarInfo(f"{prefix}/espeak-ng-data")
                        language.type = tarfile.DIRTYPE
                        bundle.addfile(language)
                        for name in names:
                            info = tarfile.TarInfo(f"{prefix}/{name}")
                            info.size = 1
                            bundle.addfile(info, io.BytesIO(b"x"))

                with patch("voice.download_stage3_models.download", side_effect=fake_download) as downloader:
                    args = ["--model-dir", str(model_root), "--kokoro", "multi-lang"]
                    if has_lexicon:
                        self.assertEqual(main(args), 0)
                    else:
                        with self.assertRaisesRegex(RuntimeError, "lexicon-us-en"):
                            main(args)
                    self.assertIn(call(url, archive, sha256=digest, size=size), downloader.call_args_list)
                    self.assertEqual((sherpa_root / prefix).is_dir(), has_lexicon)
                    self.assertFalse((sherpa_root / "kokoro-en-v0_19").exists())

    def test_existing_artifact_is_reused_only_when_checksum_matches(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            artifact = Path(temporary) / "model.bin"
            artifact.write_bytes(b"reviewed model bytes")
            expected = hashlib.sha256(artifact.read_bytes()).hexdigest()
            download("https://invalid.example/model", artifact, sha256=expected)

    def test_corrupt_cached_artifact_is_replaced_only_after_verified_download(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            artifact = Path(temporary) / "model.bin"
            artifact.write_bytes(b"")
            payload = b"reviewed model bytes"
            expected = hashlib.sha256(payload).hexdigest()
            response = io.BytesIO(payload)
            response.headers = {"Content-Length": str(len(payload))}
            with patch("voice.download_stage3_models.urllib.request.urlopen", return_value=response):
                download("https://invalid.example/model", artifact, sha256=expected)
            self.assertEqual(artifact.read_bytes(), payload)
            self.assertFalse(artifact.with_suffix(".bin.part").exists())

    def test_failed_replacement_preserves_existing_artifact(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            artifact = Path(temporary) / "model.bin"
            artifact.write_bytes(b"old corrupt cache")
            response = io.BytesIO(b"another corrupt download")
            response.headers = {}
            with patch("voice.download_stage3_models.urllib.request.urlopen", return_value=response):
                with self.assertRaises(RuntimeError):
                    download("https://invalid.example/model", artifact, sha256="0" * 64)
            self.assertEqual(artifact.read_bytes(), b"old corrupt cache")
            self.assertFalse(artifact.with_suffix(".bin.part").exists())

    def test_checksum_mismatch_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            artifact = Path(temporary) / "model.bin"
            artifact.write_bytes(b"unexpected")
            with self.assertRaises(RuntimeError):
                verify_sha256(artifact, hashlib.sha256(b"expected").hexdigest())

    def test_pinned_size_is_enforced_even_if_the_checksum_matches(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            artifact = Path(temporary) / "model.bin"
            payload = b"reviewed model bytes"
            response = io.BytesIO(payload)
            response.headers = {}
            with patch("voice.download_stage3_models.urllib.request.urlopen", return_value=response):
                with self.assertRaisesRegex(RuntimeError, "pinned size"):
                    download("https://invalid.example/model", artifact,
                             sha256=hashlib.sha256(payload).hexdigest(), size=len(payload) - 1)
            self.assertFalse(artifact.exists())
            self.assertFalse(artifact.with_suffix(".bin.part").exists())


if __name__ == "__main__":
    unittest.main()
