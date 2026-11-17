"""Check everything the voice host needs, without recording or playing anything.

The doctor reads settings, looks for packages and model files, asks the GPU
runtime and Windows which devices exist, and checks whether Ultron's local
server answers. It never opens a microphone or speaker stream.

    python -m voice.doctor            # health report; exit code 1 if something is broken
    python -m voice.doctor --devices  # also list every audio device with its index
"""

from __future__ import annotations

import argparse
import importlib
import importlib.metadata
import json
import os
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from .config import VoiceConfigError, VoiceSettings
from .local_conversation_audio import SUPPORTED_STT_MODELS, default_voice_model_root
from .local_endpoint import load_project_env, local_base_url
from .paths import ultron_data_dir, ultron_runtime_dir

OK, WARN, FAIL = "ok", "warn", "fail"
_LABEL = {OK: "[ OK ]", WARN: "[WARN]", FAIL: "[FAIL]"}

#: Import name, distribution name, and whether the voice host cannot run without it.
PACKAGES = (
    ("numpy", "numpy", True),
    ("sounddevice", "sounddevice", True),
    ("soundfile", "soundfile", True),
    ("sherpa_onnx", "sherpa-onnx", True),
    ("faster_whisper", "faster-whisper", True),
    ("ctranslate2", "ctranslate2", True),
)
KOKORO_ASSETS = ("model.onnx", "voices.bin", "tokens.txt", "espeak-ng-data")
_MINIMUM_MODEL_BYTES = 1_000_000


@dataclass(frozen=True, slots=True)
class Check:
    level: str
    name: str
    detail: str

    def line(self) -> str:
        return f"{_LABEL[self.level]} {self.name}: {self.detail}"


def check_settings(environ: dict[str, str] | os._Environ[str] | None = None) -> tuple[VoiceSettings | None, Check]:
    try:
        settings = VoiceSettings.from_env(environ)
    except VoiceConfigError as error:
        return None, Check(FAIL, "settings", str(error))
    described = settings.describe()
    summary = ", ".join(f"{key}={described[key]}" for key in ("sttModel", "sttDevice", "sttLanguage", "bargeIn"))
    return settings, Check(OK, "settings", summary)


def check_packages() -> list[Check]:
    checks: list[Check] = []
    for module, distribution, required in PACKAGES:
        try:
            importlib.import_module(module)
        except Exception as error:
            checks.append(Check(
                FAIL if required else WARN, f"package {distribution}",
                f"cannot be imported ({type(error).__name__}); install voice/requirements-stage3.txt",
            ))
            continue
        try:
            version = importlib.metadata.version(distribution)
        except importlib.metadata.PackageNotFoundError:
            version = "unknown version"
        checks.append(Check(OK, f"package {distribution}", version))
    return checks


def stt_model_weights(model_root: Path, model: str) -> tuple[Path | None, int]:
    """Largest ``model.bin`` cached for a Whisper size, and its size in bytes."""

    best: tuple[Path | None, int] = (None, 0)
    if not model_root.is_dir():
        return best
    for directory in model_root.glob(f"models--*--faster-whisper-{model}"):
        for weights in directory.rglob("model.bin"):
            try:
                size = weights.stat().st_size
            except OSError:
                continue
            if best[0] is None or size > best[1]:
                best = (weights, size)
    return best


def check_models(model_root: Path, settings: VoiceSettings, *, all_models: bool = False) -> list[Check]:
    checks: list[Check] = []
    if not model_root.is_dir():
        return [Check(FAIL, "model folder", f"{model_root} does not exist (is the Expansion drive attached?)")]

    weights, size = stt_model_weights(model_root, settings.stt_model)
    if weights is None:
        checks.append(Check(
            FAIL, f"speech recognition model '{settings.stt_model}'",
            f"not downloaded; run: python -m voice.download_stt_model {settings.stt_model}",
        ))
    elif size < _MINIMUM_MODEL_BYTES:
        checks.append(Check(
            FAIL, f"speech recognition model '{settings.stt_model}'",
            f"{weights} is {size} bytes (an interrupted download); delete its folder and download again",
        ))
    else:
        checks.append(Check(OK, f"speech recognition model '{settings.stt_model}'", f"{size / 1_048_576:.0f} MB"))

    for other in (SUPPORTED_STT_MODELS if all_models else ()):
        if other == settings.stt_model:
            continue
        other_weights, other_size = stt_model_weights(model_root, other)
        if other_weights is not None and other_size < _MINIMUM_MODEL_BYTES:
            checks.append(Check(
                WARN, f"speech recognition model '{other}'",
                "cached files are empty (an interrupted download); it cannot be selected until downloaded again",
            ))

    kokoro = model_root / "sherpa-onnx" / "kokoro-en-v0_19"
    missing = [name for name in KOKORO_ASSETS if not (kokoro / name).exists()]
    if missing:
        checks.append(Check(FAIL, "voice model (Kokoro)", f"missing in {kokoro}: {', '.join(missing)}"))
    else:
        checks.append(Check(OK, "voice model (Kokoro)", str(kokoro)))

    vad = model_root / "sherpa-onnx" / "silero_vad.onnx"
    if vad.is_file() and vad.stat().st_size > 100_000:
        checks.append(Check(OK, "speech detector (Silero VAD)", str(vad)))
    else:
        checks.append(Check(FAIL, "speech detector (Silero VAD)", f"{vad} is missing; run: python -m voice.download_stage3_models"))
    return checks


def check_gpu(settings: VoiceSettings) -> Check:
    wanted = settings.stt_device
    if wanted == "cpu":
        return Check(OK, "GPU", "not used (ULTRON_VOICE_STT_DEVICE=cpu)")
    problem: str | None = None
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() < 1:
            problem = "no CUDA device is visible to ctranslate2"
    except Exception as error:
        problem = f"ctranslate2 could not query CUDA ({type(error).__name__})"
    if problem is None and sys.platform == "win32":
        root = Path(sys.prefix) / "Lib" / "site-packages" / "nvidia"
        absent = [name for name in ("cublas", "cudnn", "cuda_nvrtc") if not (root / name / "bin").is_dir()]
        if absent:
            problem = "NVIDIA runtime wheels are missing: " + ", ".join(absent)
    if problem is None:
        return Check(OK, "GPU", "CUDA is available for speech recognition")
    if wanted == "cuda":
        return Check(FAIL, "GPU", f"{problem}, and ULTRON_VOICE_STT_DEVICE=cuda forbids the CPU fallback")
    return Check(WARN, "GPU", f"{problem}; speech recognition will run on the CPU, which is several times slower")


def _device_name(devices: object, index: int) -> str:
    # Some Windows drivers report names containing line breaks.
    return " ".join(str(devices[index]["name"]).split())  # type: ignore[index]


def check_audio_devices(settings: VoiceSettings, sounddevice: object | None = None) -> list[Check]:
    """Query Windows for devices and formats. No stream is opened."""

    checks: list[Check] = []
    try:
        if sounddevice is None:
            import sounddevice  # type: ignore[no-redef]
        from .audio_devices import preferred_input_device, selected_output_device

        devices = sounddevice.query_devices()  # type: ignore[union-attr]
    except Exception as error:
        return [Check(FAIL, "audio devices", f"could not be listed ({type(error).__name__})")]

    try:
        microphone = settings.microphone_device
        if microphone is None:
            microphone = preferred_input_device(sounddevice)
        if microphone is None or not 0 <= microphone < len(devices) or int(devices[microphone]["max_input_channels"]) < 1:
            raise ValueError("no usable input device")
        sounddevice.check_input_settings(device=microphone, channels=1, samplerate=16_000, dtype="float32")  # type: ignore[union-attr]
        source = "ULTRON_VOICE_MIC_DEVICE" if settings.microphone_device is not None else "Windows default"
        checks.append(Check(OK, "microphone", f"[{microphone}] {_device_name(devices, microphone)} ({source})"))
    except Exception as error:
        checks.append(Check(FAIL, "microphone", f"no microphone accepts 16 kHz mono capture ({type(error).__name__}: {error})"))

    try:
        speaker = selected_output_device(sounddevice, settings.speaker_device)
        name = _device_name(devices, speaker)
        source = "ULTRON_VOICE_SPEAKER_DEVICE" if settings.speaker_device is not None else "Windows default"
        checks.append(Check(OK, "speaker", f"[{speaker}] {name} ({source})"))
        lowered = name.casefold()
        if settings.barge_in != "off" and any(word in lowered for word in ("bluetooth", "echo dot", "hands-free", "soundbar")):
            checks.append(Check(
                WARN, "interruption",
                "the speaker looks wireless; its delay makes talking over Ultron less reliable. "
                "Run: python -m voice.barge_in_check",
            ))
    except Exception as error:
        checks.append(Check(FAIL, "speaker", f"no usable output device ({type(error).__name__}: {error})"))
    return checks


def list_audio_devices(sounddevice: object | None = None) -> list[str]:
    if sounddevice is None:
        import sounddevice  # type: ignore[no-redef]
    lines = []
    for index, device in enumerate(sounddevice.query_devices()):  # type: ignore[union-attr]
        kinds = []
        if int(device["max_input_channels"]) > 0:
            kinds.append("mic")
        if int(device["max_output_channels"]) > 0:
            kinds.append("speaker")
        lines.append(f"  [{index:>2}] {'+'.join(kinds) or 'unused':<11} {' '.join(str(device['name']).split())}")
    return lines


def check_data_dir() -> list[Check]:
    data = ultron_data_dir()
    if not data.is_dir():
        return [Check(FAIL, "data folder", f"{data} does not exist (is the Expansion drive attached?)")]
    checks = [Check(OK, "data folder", str(data))]
    status_path = ultron_runtime_dir() / "voice-status.json"
    try:
        status = json.loads(status_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        checks.append(Check(OK, "voice host", "not running (no status file yet)"))
        return checks
    except (OSError, ValueError):
        checks.append(Check(WARN, "voice host", f"{status_path} could not be read"))
        return checks
    pid = status.get("pid")
    alive = isinstance(pid, int) and _process_alive(pid)
    state = status.get("state", "unknown")
    if alive:
        checks.append(Check(OK, "voice host", f"running (pid {pid}), state={state}, modelsReady={status.get('modelsReady', False)}"))
    else:
        checks.append(Check(OK, "voice host", f"not running (last state: {state})"))
    return checks


def _process_alive(pid: int) -> bool:
    if sys.platform == "win32":
        import ctypes

        handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return False
        try:
            code = ctypes.c_ulong()
            if not ctypes.windll.kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                return False
            return code.value == 259  # STILL_ACTIVE
        finally:
            ctypes.windll.kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def check_core(timeout_seconds: float = 2.0) -> Check:
    try:
        base = local_base_url()
    except ValueError as error:
        return Check(FAIL, "Ultron server", str(error))
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(f"{base}/api/ultron", timeout=timeout_seconds) as response:  # noqa: S310 - loopback only
            status = response.status
    except urllib.error.HTTPError as error:
        status = error.code
    except Exception:
        return Check(WARN, "Ultron server", f"nothing answers at {base}; start it with scripts\\start-ultron.ps1")
    elapsed = round((time.perf_counter() - started) * 1000)
    # 401 is the expected answer here: the doctor does not hold the launcher's token.
    if status in {200, 401, 403}:
        return Check(OK, "Ultron server", f"answering at {base} ({elapsed} ms)")
    return Check(WARN, "Ultron server", f"{base} answered HTTP {status}")


def run_checks(*, all_models: bool = False) -> list[Check]:
    settings, settings_check = check_settings()
    checks = [settings_check]
    checks.extend(check_packages())
    if settings is not None:
        checks.extend(check_models(default_voice_model_root().expanduser().resolve(), settings, all_models=all_models))
        checks.append(check_gpu(settings))
        checks.extend(check_audio_devices(settings))
    checks.extend(check_data_dir())
    checks.append(check_core())
    return checks


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--devices", action="store_true", help="List every audio device with its index")
    parser.add_argument("--json", action="store_true", help="Print the report as JSON")
    parser.add_argument("--all-models", action="store_true", help="Also diagnose unselected cached STT models")
    args = parser.parse_args()
    load_project_env(Path(__file__).resolve().parents[1] / ".env.local")

    checks = run_checks(all_models=args.all_models)
    failed = sum(check.level == FAIL for check in checks)
    warned = sum(check.level == WARN for check in checks)
    if args.json:
        print(json.dumps({
            "ok": failed == 0,
            "checks": [{"level": check.level, "name": check.name, "detail": check.detail} for check in checks],
        }, indent=2))
    else:
        for check in checks:
            print(check.line())
        if args.devices:
            print("\nAudio devices (use the index for ULTRON_VOICE_MIC_DEVICE / ULTRON_VOICE_SPEAKER_DEVICE):")
            try:
                print("\n".join(list_audio_devices()))
            except Exception as error:
                print(f"  could not be listed ({type(error).__name__})")
        print(f"\n{failed} problem(s), {warned} warning(s).")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
