"""Download one supported faster-whisper model into the private Ultron model cache.

Usage (from the repository root, inside the voice environment):

    python -m voice.download_stt_model large-v3-turbo

Then set ``ULTRON_VOICE_STT_MODEL=large-v3-turbo`` in ``.env.local``. The host
loads models with ``local_files_only=True``, so nothing is fetched at runtime.
"""

from __future__ import annotations

import argparse
import sys

from .local_conversation_audio import SUPPORTED_STT_MODELS, default_voice_model_root


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", choices=SUPPORTED_STT_MODELS + ("turbo",))
    args = parser.parse_args()
    model = "large-v3-turbo" if args.model == "turbo" else args.model
    root = default_voice_model_root().expanduser().resolve()
    root.mkdir(parents=True, exist_ok=True)
    try:
        from faster_whisper import download_model
    except ImportError:
        print("faster-whisper is not installed in this Python environment.")
        return 1
    print(f"Downloading faster-whisper '{model}' into {root} ...", flush=True)
    try:
        path = download_model(model, cache_dir=str(root))
    except Exception as error:
        print(f"Download failed: {type(error).__name__}")
        return 1
    print(f"Ready: {path}")
    print(f"Set ULTRON_VOICE_STT_MODEL={model} in .env.local and restart Ultron.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
