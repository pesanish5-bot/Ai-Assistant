"""Record the voice benchmark lines, one WAV per line (step V0 of the voice plan).

Shows each line from ``docs/voice-benchmark-lines.tsv``. Press Enter to start,
say it, press Enter to stop. Recording runs until you press Enter, so the
pauses you make on purpose (marked …) are kept exactly as you said them.

The clips go to your private data folder, never into the repository:

    python -m voice.record_clips D:/bakshi/data/voice-tests/baseline
    python -m voice.record_clips D:/bakshi/data/voice-tests/baseline --only bn-
    python -m voice.replay D:/bakshi/data/voice-tests/baseline --stt small large-v3-turbo

Turn Bakshi's voice off (Quiet Mode) first, so it doesn't answer the lines.
"""

from __future__ import annotations

import argparse
import csv
import threading
from pathlib import Path
from typing import Callable

REPO = Path(__file__).resolve().parents[1]
LINES = REPO / "docs" / "voice-benchmark-lines.tsv"
SAMPLE_RATE = 16_000
HINTS = {
    "complete": "say it normally",
    "unfinished": "pause for about 1–2 seconds where you see … , then finish",
    "handoff": "say it as if handing the conversation back",
    "stop": "say it as if Bakshi were talking and you want silence",
    "interrupt": "say it as if cutting Bakshi off mid-answer",
}


def check_destination(folder: Path) -> Path:
    """Recordings must never land inside the (public) repository."""

    folder = folder.expanduser().resolve()
    if folder == REPO or REPO in folder.parents:
        raise ValueError("Recordings must stay outside the repository, for example D:/bakshi/data/voice-tests/baseline")
    return folder


def read_lines(path: Path = LINES, only: str = "") -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return [row for row in csv.DictReader(handle, delimiter="\t") if row.get("file", "").startswith(only)]


def write_manifest(folder: Path, rows: list[dict[str, str]]) -> None:
    """clips.tsv lists only the lines that have a recording, in the original order."""

    recorded = [row for row in rows if (folder / row["file"]).is_file()]
    with (folder / "clips.tsv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=["file", "kind", "lang", "text"], delimiter="\t", extrasaction="ignore")
        writer.writeheader()
        writer.writerows(recorded)


def record_until_enter(ask: Callable[[str], str] = input) -> object:
    import numpy as np
    import sounddevice as sd

    from .audio_devices import preferred_input_device

    blocks: list[object] = []
    stop = threading.Event()

    def callback(data, _frames, _time, _status) -> None:  # noqa: ANN001
        if not stop.is_set():
            blocks.append(data.copy())

    with sd.InputStream(samplerate=SAMPLE_RATE, channels=1, dtype="float32",
                        device=preferred_input_device(sd), callback=callback):
        ask("  ● recording … press Enter to stop ")
        stop.set()
    return np.concatenate(blocks)[:, 0] if blocks else np.zeros(0, dtype=np.float32)


def main(argv: list[str] | None = None, ask: Callable[[str], str] = input) -> int:
    import soundfile as sf

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path, help="Private folder for the clips, outside the repository")
    parser.add_argument("--only", default="", help="Only lines whose file name starts with this (en-, bn-, mx-, hi-)")
    parser.add_argument("--redo", action="store_true", help="Record again lines that already have a clip")
    args = parser.parse_args(argv)
    folder = check_destination(args.folder)
    folder.mkdir(parents=True, exist_ok=True)
    all_rows = read_lines()
    rows = [row for row in all_rows if row["file"].startswith(args.only)]
    print(f"{len(rows)} lines → {folder}\nEnter = start/stop · s = skip · q = quit. Quiet Mode on, please.\n")
    for number, row in enumerate(rows, 1):
        target = folder / row["file"]
        if target.exists() and not args.redo:
            continue
        print(f"[{number}/{len(rows)}] {row['file']}  ({row['kind']}: {HINTS.get(row['kind'], '')})\n    {row['text']}")
        while True:
            answer = ask("  Enter to start, s to skip, q to quit: ").strip().lower()
            if answer == "q":
                write_manifest(folder, all_rows)
                return 0
            if answer == "s":
                break
            samples = record_until_enter(ask)
            if len(samples) < SAMPLE_RATE // 2:  # type: ignore[arg-type]
                print("  Too short, let's try again.")
                continue
            sf.write(str(target), samples, SAMPLE_RATE, subtype="PCM_16")
            write_manifest(folder, all_rows)
            if ask("  Saved. Enter = next, r = redo: ").strip().lower() != "r":
                break
    write_manifest(folder, all_rows)
    print(f"\nDone. Now run:  python -m voice.replay {folder} --stt small large-v3-turbo")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
