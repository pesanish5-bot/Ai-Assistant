"""Measure local speech recognition and speech synthesis speed on this machine.

No microphone and no speaker are used. Test sentences are synthesized in memory
with the same Kokoro voice Bakshi speaks with, then recognized by each Whisper
configuration. That makes the timings real and repeatable, but note the limit:
synthetic speech is clean and has a neutral accent, so the word error rate here
is a floor, not a prediction for your own voice in your own room. Use
``python -m voice.evaluate_stt --live`` to measure accuracy on real speech.

Examples:
    python -m voice.benchmark
    python -m voice.benchmark --configs small:cuda:5:en large-v3-turbo:cuda:1:en
    python -m voice.benchmark --json D:/bakshi/data/runtime/voice-benchmark.json
"""

from __future__ import annotations

import argparse
import json
import statistics
import tempfile
import time
from pathlib import Path

from .evaluate_stt import word_error_count
from .local_conversation_audio import (
    MICHAEL_SPEAKER_ID,
    FasterWhisperSmallAdapter,
    KokoroMichaelAdapter,
    default_voice_model_root,
)
from .local_endpoint import load_project_env


SENTENCES = (
    "Bakshi, what's my current project status?",
    "Open VS Code and open the Bakshi repository.",
    "Run the tests and tell me what's failing.",
    "Search the web for the TypeScript compiler error.",
    "Remember what we changed in the voice pipeline today.",
    "What was I working on yesterday?",
    "Explain the trade-offs between Gemini and a local model.",
    "Set a reminder to review the pull request at five.",
)

DEFAULT_CONFIGS = (
    "small:cuda:5:auto",
    "small:cuda:5:en",
    "small:cuda:1:en",
    "large-v3-turbo:cuda:5:en",
    "large-v3-turbo:cuda:1:en",
    "small:cpu:5:en",
)


def synthesize(model_root: Path, directory: Path) -> tuple[list[Path], dict[str, object]]:
    """Generate every test sentence to a WAV file and time the synthesis."""

    import numpy as np
    import sherpa_onnx
    import soundfile as sf

    adapter = KokoroMichaelAdapter(model_directory=model_root / "sherpa-onnx" / "kokoro-en-v0_19")
    load_started = time.perf_counter()
    tts = adapter._load_tts(sherpa_onnx)
    load_ms = round((time.perf_counter() - load_started) * 1000)
    sample_rate = int(tts.sample_rate)

    paths: list[Path] = []
    first_chunk_ms: list[float] = []
    total_ms: list[float] = []
    audio_seconds: list[float] = []
    for index, sentence in enumerate(SENTENCES):
        generation = sherpa_onnx.GenerationConfig()
        generation.sid = MICHAEL_SPEAKER_ID
        generation.speed = 1.0
        generation.silence_scale = 0.2
        started = time.perf_counter()
        first: list[float] = []

        def on_chunk(samples: object, _progress: float) -> int:
            if not first:
                first.append((time.perf_counter() - started) * 1000)
            return 1

        audio = tts.generate(sentence, generation, on_chunk)
        elapsed = (time.perf_counter() - started) * 1000
        samples = np.asarray(audio.samples, dtype=np.float32)
        peak = float(np.max(np.abs(samples))) if len(samples) else 0.0
        if peak > 0:
            samples = samples * (0.6 / peak)
        path = directory / f"sentence-{index}.wav"
        sf.write(path, samples, sample_rate, subtype="PCM_16")
        paths.append(path)
        # The first sentence includes one-time graph warm-up; report it separately.
        if index > 0:
            first_chunk_ms.append(first[0] if first else elapsed)
            total_ms.append(elapsed)
            audio_seconds.append(len(samples) / sample_rate)

    report = {
        "voice": "kokoro-michael",
        "threads": adapter.threads,
        "loadMs": load_ms,
        "firstAudioMsMedian": round(statistics.median(first_chunk_ms)),
        "firstAudioMsMax": round(max(first_chunk_ms)),
        "synthesisMsMedian": round(statistics.median(total_ms)),
        "realTimeFactor": round(sum(total_ms) / 1000 / sum(audio_seconds), 3),
        "sentences": len(SENTENCES),
    }
    return paths, report


def benchmark_stt(model_root: Path, paths: list[Path], spec: str) -> dict[str, object]:
    try:
        model, device, beam, language = spec.split(":")
        beam_size = int(beam)
    except ValueError:
        return {"config": spec, "error": "expected model:device:beam:language"}
    result: dict[str, object] = {
        "config": spec, "model": model, "device": device, "beam": beam_size, "language": language,
    }
    try:
        stt = FasterWhisperSmallAdapter(
            model_root=model_root,
            model_size=model,
            device=device,
            beam_size=beam_size,
            language=None if language == "auto" else language,
        )
        started = time.perf_counter()
        stt.prewarm()
        result["loadAndWarmMs"] = round((time.perf_counter() - started) * 1000)
        result["activeDevice"] = stt.active_device
        durations: list[float] = []
        errors = total = 0
        misses: list[str] = []
        for sentence, path in zip(SENTENCES, paths):
            started = time.perf_counter()
            heard = stt.transcribe(path)
            durations.append((time.perf_counter() - started) * 1000)
            wrong, count = word_error_count(sentence, heard)
            errors += wrong
            total += count
            if wrong:
                misses.append(heard)
        result.update({
            "transcribeMsMedian": round(statistics.median(durations)),
            "transcribeMsMax": round(max(durations)),
            "wordErrorRate": round(errors / total, 4),
            "wordErrors": errors,
            "words": total,
            "misheard": misses,
        })
    except Exception as error:
        cause = error.__cause__
        result["error"] = type(cause).__name__ if cause is not None else type(error).__name__
    finally:
        # Free GPU memory before the next configuration loads.
        stt = None  # noqa: F841
        import gc

        gc.collect()
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--configs", nargs="+", default=list(DEFAULT_CONFIGS), help="model:device:beam:language")
    parser.add_argument("--json", type=Path, help="Also write the results to this file")
    args = parser.parse_args()
    load_project_env(Path(__file__).resolve().parents[1] / ".env.local")
    model_root = default_voice_model_root().expanduser().resolve()

    with tempfile.TemporaryDirectory(prefix="bakshi-voice-benchmark-") as temporary:
        paths, tts_report = synthesize(model_root, Path(temporary))
        print(
            f"TTS  kokoro-michael threads={tts_report['threads']} load={tts_report['loadMs']}ms "
            f"first-audio median={tts_report['firstAudioMsMedian']}ms max={tts_report['firstAudioMsMax']}ms "
            f"rtf={tts_report['realTimeFactor']}",
            flush=True,
        )
        stt_reports = []
        for spec in args.configs:
            report = benchmark_stt(model_root, paths, spec)
            stt_reports.append(report)
            if "error" in report:
                print(f"STT  {spec:<28} unavailable ({report['error']})", flush=True)
                continue
            print(
                f"STT  {spec:<28} device={report['activeDevice']:<4} warm={report['loadAndWarmMs']}ms "
                f"median={report['transcribeMsMedian']}ms max={report['transcribeMsMax']}ms "
                f"WER={report['wordErrorRate']:.1%} ({report['wordErrors']}/{report['words']})",
                flush=True,
            )

    document = {
        "measuredAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "note": "Synthetic clean speech; timings are real, accuracy is a floor rather than a prediction.",
        "tts": tts_report,
        "stt": stt_reports,
    }
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(document, indent=2), encoding="utf-8")
        print(f"Wrote {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
