"""Replay recorded voice clips through Bakshi's own end-of-turn and hearing code.

Step V0 of docs/VOICE-CONVERSATION-PLAN.md. No microphone and no speaker: each
WAV file in a folder goes through the same Silero VAD settings the live voice
uses (to see where Bakshi would decide "you've finished") and through one or
more Whisper models (to see what it would hear). Run it before and after a
change to compare.

The clips and the results stay where they are, in your private data folder
(for example ``D:\\bakshi\\data\\voice-tests\\baseline``). Never put them in git.
The console shows numbers only; add ``--show-text`` to see what was heard.

Folder layout: WAV files plus ``clips.tsv`` (tab-separated, header line):

    file            kind        lang    text
    en-01.wav       complete    en      What's the weather like today?
    bn-07.wav       unfinished  bn      আমি ভাবছিলাম মানে ... কালকের পরীক্ষার কথা

``kind`` is one of: complete, unfinished (a deliberate mid-sentence pause),
handoff ("you tell", "বলো"), stop, interrupt. ``text`` is what you really
said; it may be left empty, but then no error rate can be computed.

Examples:
    python -m voice.replay D:/bakshi/data/voice-tests/baseline
    python -m voice.replay D:/bakshi/data/voice-tests/baseline --stt small large-v3-turbo
    python -m voice.replay D:/bakshi/data/voice-tests/baseline --end-silence-ms 1200
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import statistics
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Iterable

from .turn_control import language_label
from .turn_end import UNFINISHED, classify

#: The VAD's min_speech_duration: during a hold, resumed speech is noticed this late.
RESUME_DETECT_S = 0.25

SAMPLE_RATE = 16_000
WINDOW = 512
KINDS = ("complete", "unfinished", "handoff", "stop", "interrupt")


@dataclass(frozen=True)
class Clip:
    file: str
    kind: str
    lang: str
    text: str


@dataclass
class ClipResult:
    file: str
    kind: str
    lang: str
    seconds: float
    segments: int
    first_commit_s: float | None
    pauses_s: list[float]
    premature: bool
    # Speech end to commit, for clips Bakshi did not cut short (fixed in V0; V2 makes it vary).
    endpoint_wait_s: float | None = None
    heard: dict[str, dict[str, object]] = field(default_factory=dict)
    # V2 hold (--hold-ms): the same clip with the unfinished-sentence hold.
    hold_premature: bool | None = None
    hold_wait_s: float | None = None
    hold_decisions: list[str] = field(default_factory=list)
    hold_prefixes: list[dict[str, object]] = field(default_factory=list)  # text heard at each pause (private)


def load_manifest(folder: Path) -> list[Clip]:
    """Read clips.tsv. Unknown kinds and missing files are errors, not guesses."""

    manifest = folder / "clips.tsv"
    if not manifest.is_file():
        raise FileNotFoundError(f"{manifest} is missing (see the docstring of voice/replay.py)")
    clips: list[Clip] = []
    with manifest.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle, delimiter="\t"):
            name = (row.get("file") or "").strip()
            if not name:
                continue
            kind = (row.get("kind") or "").strip().lower()
            if kind not in KINDS:
                raise ValueError(f"{name}: kind must be one of {', '.join(KINDS)}")
            if not (folder / name).is_file():
                raise FileNotFoundError(f"{name} is listed in clips.tsv but not in {folder}")
            clips.append(Clip(name, kind, (row.get("lang") or "").strip(), (row.get("text") or "").strip()))
    return clips


def vad_segments(samples: object, vad: object) -> list[tuple[int, int]]:
    """Feed a whole clip to a sherpa VAD in live-sized windows: (start, length) per segment."""

    segments: list[tuple[int, int]] = []

    def drain() -> None:
        while not vad.empty():  # type: ignore[attr-defined]
            segment = vad.front  # type: ignore[attr-defined]
            segments.append((int(segment.start), len(segment.samples)))
            vad.pop()  # type: ignore[attr-defined]

    total = len(samples)  # type: ignore[arg-type]
    for offset in range(0, total, WINDOW):
        vad.accept_waveform(samples[offset:offset + WINDOW])  # type: ignore[attr-defined,index]
        drain()
    vad.flush()  # type: ignore[attr-defined]
    drain()
    return segments


def endpoint_report(segments: list[tuple[int, int]], end_silence_s: float, rate: int = SAMPLE_RATE) -> tuple[float | None, list[float], bool]:
    """Where live Bakshi would commit, the pauses it saw, and whether that was too early.

    Live capture ends at the first finished segment. If speech continues after
    it (a second segment), Bakshi would have answered before you finished.
    """

    if not segments:
        return None, [], False
    first_start, first_length = segments[0]
    first_commit = (first_start + first_length) / rate + end_silence_s
    pauses = [
        round((start - (previous_start + previous_length)) / rate, 3)
        for (previous_start, previous_length), (start, _length) in zip(segments, segments[1:])
    ]
    return round(first_commit, 3), pauses, len(segments) > 1


def hold_endpoint(
    pauses: list[float], decide: Callable[[int], tuple[str, float]], *, base_s: float, hold_s: float,
) -> tuple[bool, float | None, list[str]]:
    """The live V2 rule replayed: (premature, silence waited before the commit, verdicts).

    ``pauses`` are the gaps between the base VAD's segments (each about the base
    silence or longer). ``decide(i)`` gives the ``turn_end`` verdict on the
    speech up to segment ``i`` and how many seconds after that segment ended its
    early transcript was ready. Like ``SileroVadMicrophoneCapture``: a verdict
    other than unfinished commits at the base silence (or when it arrives, if
    later); unfinished, or no verdict yet, keeps listening up to ``hold_s``.
    """

    decisions: list[str] = []
    for index in range(len(pauses) + 1):
        kind, ready_s = decide(index)
        decisions.append(kind)
        if hold_s <= base_s or (kind != UNFINISHED and ready_s <= base_s):
            commit = base_s
        elif kind != UNFINISHED and ready_s < hold_s:
            commit = ready_s
        else:
            commit = hold_s
        if index == len(pauses):
            return False, round(commit, 3), decisions
        if hold_s <= base_s or pauses[index] + RESUME_DETECT_S >= commit:
            return True, None, decisions
    raise AssertionError("unreachable")


def _normal_chars(text: str) -> str:
    text = unicodedata.normalize("NFC", text.casefold())
    text = re.sub(r"[^\w\s\u0900-\u0963\u0966-\u09FF]", " ", text)
    return " ".join(text.split())


def char_error_rate(reference: str, hypothesis: str) -> float | None:
    """Character error rate (edit distance / reference length). Fair for Bengali and Hindi too."""

    expected, actual = _normal_chars(reference), _normal_chars(hypothesis)
    if not expected:
        return None
    previous = list(range(len(actual) + 1))
    for row, expected_char in enumerate(expected, 1):
        current = [row]
        for column, actual_char in enumerate(actual, 1):
            current.append(min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + (expected_char != actual_char)))
        previous = current
    return round(previous[-1] / len(expected), 4)


def summarise(results: Iterable[ClipResult], models: list[str]) -> dict[str, object]:
    """The numbers the acceptance tests in the plan need, per clip kind and language."""

    results = list(results)
    summary: dict[str, object] = {"clips": len(results)}
    for kind in KINDS:
        chosen = [result for result in results if result.kind == kind]
        if chosen:
            summary[f"{kind}_premature_rate"] = round(sum(result.premature for result in chosen) / len(chosen), 3)
    waits = [result.endpoint_wait_s for result in results
             if result.kind in {"complete", "handoff"} and result.endpoint_wait_s is not None]
    if waits:
        summary["endpoint_wait_s_median"] = round(statistics.median(waits), 3)
    held = [result for result in results if result.hold_premature is not None]
    for kind in KINDS:
        chosen = [result for result in held if result.kind == kind]
        if chosen:
            summary[f"hold_{kind}_premature_rate"] = round(sum(bool(result.hold_premature) for result in chosen) / len(chosen), 3)
    hold_waits = [result.hold_wait_s for result in held
                  if result.kind in {"complete", "handoff"} and result.hold_wait_s is not None]
    if hold_waits:
        summary["hold_endpoint_wait_s_median"] = round(statistics.median(hold_waits), 3)
        summary["hold_endpoint_wait_s_mean"] = round(statistics.mean(hold_waits), 3)
    for model in models:
        for lang in sorted({result.lang or "?" for result in results}):
            rates = [result.heard[model]["cer"] for result in results
                     if (result.lang or "?") == lang and model in result.heard and result.heard[model].get("cer") is not None]
            times = [result.heard[model]["ms"] for result in results if (result.lang or "?") == lang and model in result.heard]
            if rates:
                summary[f"{model}_{lang}_cer"] = round(statistics.mean(rates), 4)  # type: ignore[arg-type]
            if times:
                summary[f"{model}_{lang}_ms_median"] = round(statistics.median(times))  # type: ignore[arg-type]
    return summary


def read_clip(path: Path) -> object:
    """Mono float32 at 16 kHz, like the live microphone."""

    import numpy as np
    import soundfile as sf

    samples, rate = sf.read(str(path), dtype="float32", always_2d=True)
    mono = samples.mean(axis=1)
    if rate != SAMPLE_RATE:
        positions = np.linspace(0, len(mono) - 1, int(len(mono) * SAMPLE_RATE / rate))
        mono = np.interp(positions, np.arange(len(mono)), mono).astype(np.float32)
    return mono.astype(np.float32)


def run(
    folder: Path, *, models: list[str], end_silence_ms: int,
    make_vad: Callable[[float], object], make_stt: Callable[[str], object], only: str = "",
    hold_ms: int | None = None, early_ms: int = 300,
) -> tuple[list[ClipResult], dict[str, object]]:
    clips = [clip for clip in load_manifest(folder) if clip.file.startswith(only)]
    results: list[ClipResult] = []
    all_segments: list[list[tuple[int, int]]] = []
    end_silence = end_silence_ms / 1000
    for clip in clips:
        samples = read_clip(folder / clip.file)
        segments = vad_segments(samples, make_vad(end_silence))
        all_segments.append(segments)
        commit, pauses, premature = endpoint_report(segments, end_silence)
        results.append(ClipResult(
            clip.file, clip.kind, clip.lang, round(len(samples) / SAMPLE_RATE, 2),  # type: ignore[arg-type]
            len(segments), commit, pauses, premature,
            endpoint_wait_s=end_silence if commit is not None and not premature else None,
        ))
    import tempfile

    import numpy as np
    import soundfile as sf

    from .local_conversation_audio import SileroVadMicrophoneCapture

    with tempfile.TemporaryDirectory(prefix="bakshi-replay-") as temporary:
        # Live Bakshi raises quiet speech to a steady level before recognition; do the same.
        levelled: dict[str, Path] = {}
        for clip in clips:
            path = Path(temporary) / clip.file
            sf.write(str(path), SileroVadMicrophoneCapture._normalize_level(np, read_clip(folder / clip.file)), SAMPLE_RATE, subtype="PCM_16")
            levelled[clip.file] = path
        _transcribe_all(clips, results, models, make_stt, levelled)
        if hold_ms is not None and models:
            _replay_hold(clips, results, all_segments, make_stt(models[0]), levelled, Path(temporary),
                         base_s=end_silence, hold_s=hold_ms / 1000, early_s=early_ms / 1000)
    return results, summarise(results, models)


def _replay_hold(clips: list[Clip], results: list[ClipResult], all_segments: list[list[tuple[int, int]]],
                 stt: object, levelled: dict[str, Path], temporary: Path, *,
                 base_s: float, hold_s: float, early_s: float) -> None:
    """Transcribe each clip up to every pause, like the live early snapshots, and replay the hold."""

    import soundfile as sf

    getattr(stt, "prewarm", lambda: None)()
    for clip, result, segments in zip(clips, results, all_segments):
        if not segments:
            continue
        samples, _rate = sf.read(str(levelled[clip.file]), dtype="float32")

        # Every pause, not only up to the commit, so other hold limits can be replayed from the JSON.
        for index, (start, length) in enumerate(segments):
            path = temporary / f"{Path(clip.file).stem}.prefix{index}.wav"
            sf.write(str(path), samples[segments[0][0]:start + length], SAMPLE_RATE, subtype="PCM_16")
            started = time.perf_counter()
            text = stt.transcribe(path)  # type: ignore[attr-defined]
            result.hold_prefixes.append({"text": text, "ready_s": round(early_s + time.perf_counter() - started, 3)})

        def decide(index: int) -> tuple[str, float]:
            prefix = result.hold_prefixes[index]
            return classify(str(prefix["text"])), float(prefix["ready_s"])  # type: ignore[arg-type]

        premature, wait, decisions = hold_endpoint(result.pauses_s, decide, base_s=base_s, hold_s=hold_s)
        result.hold_premature, result.hold_wait_s, result.hold_decisions = premature, wait, decisions


def _transcribe_all(clips: list[Clip], results: list[ClipResult], models: list[str],
                    make_stt: Callable[[str], object], levelled: dict[str, Path]) -> None:
    for model in models:
        stt = make_stt(model)
        getattr(stt, "prewarm", lambda: None)()
        for clip, result in zip(clips, results):
            started = time.perf_counter()
            heard = stt.transcribe(levelled[clip.file])  # type: ignore[attr-defined]
            result.heard[model] = {
                "ms": round((time.perf_counter() - started) * 1000),
                "text": heard,
                "heard_lang": language_label(heard),
                "cer": char_error_rate(clip.text, heard) if clip.text else None,
            }
        stt = None  # Free GPU memory before the next model loads.


def main() -> int:
    from .config import VoiceSettings
    from .local_conversation_audio import FasterWhisperSmallAdapter, conversation_stt, default_voice_model_root
    from .local_endpoint import load_project_env

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path, help="Folder with WAV files and clips.tsv")
    parser.add_argument("--stt", nargs="+", default=["small"], help="Whisper models to compare (small, large-v3-turbo …, or routed: what live turns use)")
    parser.add_argument("--end-silence-ms", type=int, help="Silence that ends a turn (default: Bakshi's setting)")
    parser.add_argument("--hold-ms", type=int, help="Also replay the V2 hold for unfinished sentences (default: Bakshi's setting; 0 = off)")
    parser.add_argument("--language", help="Force Whisper's language (en, bn, hi); default: Bakshi's setting (auto)")
    parser.add_argument("--only", default="", help="Only clips whose file name starts with this (bn-, mx- …)")
    parser.add_argument("--show-text", action="store_true", help="Also print what was heard (private)")
    parser.add_argument("--json", type=Path, help="Results file (default: results-<time>.json in the folder)")
    args = parser.parse_args()
    load_project_env(Path(__file__).resolve().parents[1] / ".env.local")
    config = VoiceSettings.from_env()
    model_root = default_voice_model_root().expanduser().resolve()
    end_silence_ms = args.end_silence_ms or config.end_silence_ms
    vad_path = model_root / "sherpa-onnx" / "silero_vad.onnx"

    def make_vad(silence_seconds: float) -> object:
        import sherpa_onnx

        vad_config = sherpa_onnx.VadModelConfig()
        vad_config.silero_vad.model = str(vad_path)
        vad_config.silero_vad.threshold = config.vad_threshold
        vad_config.silero_vad.min_silence_duration = silence_seconds
        vad_config.silero_vad.min_speech_duration = 0.25
        vad_config.silero_vad.max_speech_duration = float(config.max_utterance_seconds)
        vad_config.silero_vad.window_size = WINDOW
        vad_config.sample_rate = SAMPLE_RATE
        vad_config.num_threads = 1
        vad_config.provider = "cpu"
        return sherpa_onnx.VoiceActivityDetector(vad_config, buffer_size_in_seconds=float(config.max_utterance_seconds) + 5.0)

    def make_stt(model: str) -> object:
        # "routed": exactly what live conversation turns use (V4 language routing on the main model).
        adapter = FasterWhisperSmallAdapter(
            model_root=model_root, model_size=config.stt_model if model == "routed" else model,
            language=args.language or config.stt_language,
            beam_size=config.stt_beam_size, hotwords=config.stt_hotwords,
        )
        return conversation_stt(adapter, config, model_root) if model == "routed" else adapter

    hold_ms = config.hold_ms if args.hold_ms is None else args.hold_ms
    results, summary = run(args.folder, models=args.stt, end_silence_ms=end_silence_ms, make_vad=make_vad, make_stt=make_stt,
                           only=args.only, hold_ms=hold_ms or None, early_ms=config.early_stt_ms)
    print(f"Replayed {len(results)} clips  end-silence={end_silence_ms} ms  models={', '.join(args.stt)}")
    for result in results:
        line = (f"{result.file:<22} {result.kind:<10} {result.lang:<8} segments={result.segments} "
                f"premature={'YES' if result.premature else 'no '} pauses={result.pauses_s}")
        if result.hold_premature is not None:
            line += f" hold: premature={'YES' if result.hold_premature else 'no '} wait={result.hold_wait_s} {result.hold_decisions}"
        for model, heard in result.heard.items():
            cer = heard["cer"]
            line += f"  {model}: {heard['ms']} ms cer={'-' if cer is None else f'{cer:.0%}'} heard={heard['heard_lang']}"
            if args.show_text:
                line += f" «{heard['text']}»"
        print(line)
    print("Summary:", json.dumps(summary, ensure_ascii=False))
    destination = args.json or args.folder / f"results-{time.strftime('%Y%m%d-%H%M%S')}.json"
    document = {
        "measuredAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "endSilenceMs": end_silence_ms,
        "holdMs": hold_ms,
        "models": args.stt,
        "language": args.language or config.stt_language or "auto",
        "summary": summary,
        "clips": [vars(result) for result in results],
    }
    destination.write_text(json.dumps(document, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {destination}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
