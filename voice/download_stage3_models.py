"""Download the official Silero VAD and selected Kokoro model files."""

from __future__ import annotations

import argparse
import hashlib
import os
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path


VAD_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
    "asr-models/silero_vad.onnx"
)
KOKORO_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
    "tts-models/kokoro-en-v0_19.tar.bz2"
)
KOKORO_NAME = "kokoro-en-v0_19"
VAD_SHA256 = "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6"
KOKORO_ARCHIVE_SHA256 = "912804855a04745fa77a30be545b3f9a5d15c4d66db00b88cbcd4921df605ac7"
KOKORO_MULTI_NAME = "kokoro-multi-lang-v1_0"
KOKORO_MULTI_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
    f"tts-models/{KOKORO_MULTI_NAME}.tar.bz2"
)
# GitHub release metadata: k2-fsa/sherpa-onnx, tag tts-models.
KOKORO_MULTI_SHA256 = "60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4"
KOKORO_MULTI_SIZE = 349_886_476

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def default_model_directory() -> Path:
    configured = os.environ.get("ULTRON_VOICE_MODEL_DIR")
    if configured:
        return Path(configured).expanduser().resolve()
    return Path.home() / ".cache" / "ultron-voice" / "models"


def verify_sha256(path: Path, expected: str) -> None:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    actual = digest.hexdigest()
    if actual != expected:
        raise RuntimeError(f"SHA-256 mismatch for {path.name}: expected {expected}, got {actual}")


def download(url: str, destination: Path, *, sha256: str | None = None, size: int | None = None) -> None:
    def verify(path: Path) -> None:
        if size is not None and path.stat().st_size != size:
            raise RuntimeError(f"Unexpected download size for {destination.name}")
        if sha256:
            verify_sha256(path, sha256)

    if destination.is_file():
        try:
            verify(destination)
        except RuntimeError:
            print(f"Cached model failed verification; downloading a verified replacement: {destination.name}")
        else:
            print(f"Already downloaded: {destination}")
            return

    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_suffix(destination.suffix + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": "Ultron-Voice/1"})
    print(f"Downloading {url}\n  -> {destination}")
    try:
        with urllib.request.urlopen(request, timeout=60) as response, partial.open("wb") as output:
            expected = int(response.headers.get("Content-Length", "0"))
            downloaded = 0
            next_report = 25 * 1024 * 1024
            while block := response.read(1024 * 1024):
                downloaded += len(block)
                if size is not None and downloaded > size:
                    raise RuntimeError(f"Download exceeds pinned size for {destination.name}")
                output.write(block)
                if downloaded >= next_report:
                    if expected:
                        print(f"  {downloaded / 1024 / 1024:.0f}/{expected / 1024 / 1024:.0f} MB")
                    else:
                        print(f"  {downloaded / 1024 / 1024:.0f} MB")
                    next_report += 25 * 1024 * 1024
        verify(partial)
        partial.replace(destination)
    except BaseException:
        partial.unlink(missing_ok=True)
        raise


def validate_kokoro(kokoro: Path, *, multi_lang: bool) -> None:
    required = ({
        kokoro / "model.onnx": 1,
        kokoro / "voices.bin": 1,
        kokoro / "tokens.txt": 1,
        kokoro / "lexicon-us-en.txt": 1,
    } if multi_lang else {
        kokoro / "model.onnx": 300_000_000,
        kokoro / "voices.bin": 5_000_000,
        kokoro / "tokens.txt": 500,
        kokoro / "LICENSE": 1_000,
    })
    for path, minimum_size in required.items():
        if not path.is_file() or path.stat().st_size < minimum_size:
            raise RuntimeError(f"Missing or unexpectedly small model file: {path}")
    if not (kokoro / "espeak-ng-data").is_dir():
        raise RuntimeError(f"Missing Kokoro language data: {kokoro / 'espeak-ng-data'}")


def validate_models(model_root: Path, *, multi_lang: bool = False) -> None:
    sherpa = model_root / "sherpa-onnx"
    vad = sherpa / "silero_vad.onnx"
    if not vad.is_file() or vad.stat().st_size < 200_000:
        raise RuntimeError(f"Missing or unexpectedly small model file: {vad}")
    validate_kokoro(sherpa / (KOKORO_MULTI_NAME if multi_lang else KOKORO_NAME), multi_lang=multi_lang)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, default=default_model_directory())
    parser.add_argument("--kokoro", choices=("english", "multi-lang"), default="english")
    args = parser.parse_args(argv)
    multi_lang = args.kokoro == "multi-lang"
    name = KOKORO_MULTI_NAME if multi_lang else KOKORO_NAME

    model_root = args.model_dir.expanduser().resolve()
    sherpa_root = model_root / "sherpa-onnx"
    sherpa_root.mkdir(parents=True, exist_ok=True)

    vad_path = sherpa_root / "silero_vad.onnx"
    download(VAD_URL, vad_path, sha256=VAD_SHA256)

    kokoro_dir = sherpa_root / name
    if not kokoro_dir.exists():
        archive = sherpa_root / f"{name}.tar.bz2"
        if multi_lang:
            download(KOKORO_MULTI_URL, archive, sha256=KOKORO_MULTI_SHA256, size=KOKORO_MULTI_SIZE)
        else:
            download(KOKORO_URL, archive, sha256=KOKORO_ARCHIVE_SHA256)
        with tempfile.TemporaryDirectory(prefix="ultron-kokoro-", dir=sherpa_root) as temporary:
            temporary_root = Path(temporary)
            with tarfile.open(archive, "r:bz2") as bundle:
                bundle.extractall(temporary_root, filter="data")
            extracted = temporary_root / name
            if not extracted.is_dir():
                raise RuntimeError(f"Archive did not contain {name}")
            validate_kokoro(extracted, multi_lang=multi_lang)
            extracted.rename(kokoro_dir)
        archive.unlink(missing_ok=True)
    else:
        print(f"Already extracted: {kokoro_dir}")

    validate_models(model_root, multi_lang=multi_lang)
    print(f"Stage 3 models verified in {sherpa_root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
