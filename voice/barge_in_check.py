"""Find out whether you can talk over Bakshi on this speaker and microphone.

Run it yourself, in the room and at the volume you normally use:

    python -m voice.barge_in_check

Unlike the doctor and the benchmark, this check uses the microphone and plays
speech through the speaker; that is why it asks before starting and is never
run automatically. It records nothing: only loudness levels are measured, and
only a small summary is saved.

Part 1 (stay silent): Bakshi speaks. Any interruption detected here is Bakshi
hearing itself, which is the failure that makes barge-in unusable.
Part 2 (talk over it): Bakshi speaks and you say "Bakshi, stop". The check
reports whether the speech stopped and how quickly.
"""

from __future__ import annotations

import argparse
import json
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Callable

from .conversation import VoicePipelineError
from .barge_in import BargeInDetector, BargeInMonitor
from .config import VoiceSettings
from .local_conversation_audio import KokoroMichaelAdapter, default_voice_model_root
from .local_endpoint import load_project_env
from .paths import bakshi_runtime_dir

SILENT_PASSAGES = (
    "This is a calibration passage. Please stay silent while I speak, so I can learn how loudly "
    "my own voice returns to the microphone.",
    "Here is a second passage with different words and a different rhythm. Nothing should "
    "interrupt me, because nobody in the room is talking.",
    "One more passage to finish the silent part. Quick, sharp sounds and long, steady vowels "
    "both come back through the speaker.",
)
INTERRUPT_PASSAGE = (
    "Now interrupt me. Say Bakshi stop in your normal voice at any moment. I will keep talking "
    "for a while so that you have time, reading out a few plain sentences about nothing in "
    "particular, one after another, until either you stop me or I reach the end of this passage "
    "on my own, which would mean I did not hear you over my own voice."
)


@dataclass(frozen=True, slots=True)
class PassageResult:
    triggered: bool
    seconds_to_trigger: float | None
    echo_gain: float | None
    microphone_failure: str | None


def play_passage(tts: object, monitor: BargeInMonitor, text: str, clock: Callable[[], float] = time.monotonic) -> PassageResult:
    """Speak one passage with the interruption monitor attached, stopping when it fires."""

    first_audio_at: list[float] = []
    triggered_at: list[float] = []

    def on_level(rms: float) -> None:
        if not first_audio_at:
            first_audio_at.append(clock())
        monitor.note_playback(rms)

    def allowed() -> bool:
        if monitor.triggered and not triggered_at:
            triggered_at.append(clock())
        return not monitor.triggered

    tts.on_playback_level = on_level  # type: ignore[attr-defined]
    tts.playback_allowed = allowed  # type: ignore[attr-defined]
    monitor.start()
    try:
        tts.speak(text)  # type: ignore[attr-defined]
    except VoicePipelineError:
        if not monitor.triggered:
            raise
    finally:
        tts.on_playback_level = None  # type: ignore[attr-defined]
        tts.playback_allowed = None  # type: ignore[attr-defined]
        monitor.close()
    seconds = None
    if monitor.triggered and first_audio_at:
        seconds = round((triggered_at[0] if triggered_at else clock()) - first_audio_at[0], 2)
    return PassageResult(
        triggered=monitor.triggered,
        seconds_to_trigger=seconds,
        echo_gain=monitor.detector.echo_gain,
        microphone_failure=monitor.failure,
    )


def verdict(silent: list[PassageResult], interrupted: list[PassageResult], margin: float) -> tuple[str, list[str]]:
    """Turn the measurements into one of: works, self_triggers, misses, no_microphone."""

    everything = silent + interrupted
    if any(result.microphone_failure for result in everything):
        return "no_microphone", [
            "The microphone could not be opened while Bakshi was speaking. Close other apps using it, "
            "or set BAKSHI_VOICE_MIC_DEVICE (see: python -m voice.doctor --devices).",
        ]
    false_triggers = sum(result.triggered for result in silent)
    heard = sum(result.triggered for result in interrupted)
    if false_triggers:
        raised = min(6.0, round(margin * 1.5, 1))
        advice = [
            f"Bakshi interrupted itself in {false_triggers} of {len(silent)} silent passages.",
            "Best fix: use headphones, or the laptop speakers instead of a wireless speaker.",
        ]
        if raised > margin:
            advice.append(f"Otherwise set BAKSHI_VOICE_BARGE_IN_MARGIN={raised} and run this check again.")
        advice.append("If it still self-triggers, set BAKSHI_VOICE_BARGE_IN=off; the Stop button and hotkey keep working.")
        return "self_triggers", advice
    if heard < len(interrupted):
        lowered = max(1.3, round(margin * 0.75, 1))
        advice = [f"Bakshi heard {heard} of {len(interrupted)} interruptions over its own voice."]
        if lowered < margin:
            advice.append(f"Try BAKSHI_VOICE_BARGE_IN_MARGIN={lowered}, then run this check again.")
        advice.append("Lowering the speaker volume, or sitting closer to the microphone, also helps.")
        return "misses", advice
    return "works", ["Talking over Bakshi works on this setup. Keep BAKSHI_VOICE_BARGE_IN=auto."]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--yes", action="store_true", help="Skip the confirmation prompt")
    parser.add_argument("--interruptions", type=int, default=2, choices=range(1, 6), help="How many times to practise interrupting")
    args = parser.parse_args()
    load_project_env(Path(__file__).resolve().parents[1] / ".env.local")
    settings = VoiceSettings.from_env()

    print(__doc__)
    if not args.yes:
        answer = input("This uses your microphone and speaker for about a minute. Continue? [y/N] ").strip().lower()
        if answer not in {"y", "yes"}:
            print("Cancelled. Nothing was played or recorded.")
            return 2

    model_root = default_voice_model_root().expanduser().resolve()
    tts = KokoroMichaelAdapter(
        model_directory=model_root / "sherpa-onnx" / "kokoro-en-v0_19",
        device=settings.speaker_device,
        speed=settings.tts_speed,
        gain=settings.tts_gain,
    )
    print("Loading the voice model...", flush=True)
    tts.prewarm()
    detector = BargeInDetector(margin=settings.barge_in_margin, hold_ms=settings.barge_in_hold_ms)

    def new_monitor() -> BargeInMonitor:
        return BargeInMonitor(detector, on_barge_in=lambda: None, device=settings.microphone_device)

    try:
        print("\nPart 1 of 2: stay silent.", flush=True)
        silent: list[PassageResult] = []
        for index, passage in enumerate(SILENT_PASSAGES, start=1):
            result = play_passage(tts, new_monitor(), passage)
            silent.append(result)
            outcome = "interrupted itself" if result.triggered else "no false interruption"
            gain = "n/a" if result.echo_gain is None else f"{result.echo_gain:.3f}"
            print(f"  passage {index}: {outcome} (echo gain {gain})", flush=True)
            time.sleep(0.6)

        print('\nPart 2 of 2: talk over Bakshi. Say "Bakshi, stop" while it is speaking.', flush=True)
        interrupted: list[PassageResult] = []
        for index in range(1, args.interruptions + 1):
            time.sleep(1.0)
            result = play_passage(tts, new_monitor(), INTERRUPT_PASSAGE)
            interrupted.append(result)
            if result.triggered:
                print(f"  attempt {index}: stopped {result.seconds_to_trigger}s after Bakshi started speaking", flush=True)
            else:
                print(f"  attempt {index}: Bakshi did not hear you", flush=True)
    finally:
        tts.release_output()

    outcome, advice = verdict(silent, interrupted, settings.barge_in_margin)
    print(f"\nResult: {outcome.replace('_', ' ')}")
    for line in advice:
        print(f"  {line}")

    report = {
        "measuredAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "result": outcome,
        "margin": settings.barge_in_margin,
        "holdMs": settings.barge_in_hold_ms,
        "silent": [asdict(result) for result in silent],
        "interrupted": [asdict(result) for result in interrupted],
    }
    try:
        path = bakshi_runtime_dir() / "barge-in-check.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"\nSaved the summary (levels only, no audio) to {path}")
    except OSError:
        pass
    return 0 if outcome == "works" else 1


if __name__ == "__main__":
    raise SystemExit(main())
