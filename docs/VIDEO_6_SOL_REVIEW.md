# Video 6 — Brahma SOL source review

Reviewed 2026-11-21, research only. No competitor application, installer, APK,
dependency or model was installed or executed. No Bakshi runtime changes.

## Identity and access limits

YouTube's official [oEmbed metadata](https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=Mzb5fW5wBNQ&format=json)
confirms **This AI lives on my screen like a human (fully local)** by Buildonaut.
The normal video page/transcript was unavailable; this is a source-based review,
not a claim of watching every demonstration. The linked project website is
[brahma-sol.online](https://brahma-sol.online/). Public repository:
[titechprabhasolutions/Brahma-sol](https://github.com/titechprabhasolutions/Brahma-sol).

Inspected source revision: `aa849abf643e02239e64bb6532b980c4a8b14ad9`, obtained
from GitHub's current commits API. Current code may differ from the video.

## What is genuinely implemented

| Capability | Source evidence | Evidence boundary |
| --- | --- | --- |
| Local model inference | [local_brain.py](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/core/local_brain.py) calls an OpenAI-compatible local endpoint, discovers Ollama models and prefers Qwen2.5 7B/3B. | A real local execution path, not a measured quality/latency advantage on the user's RTX 3050. |
| Local speech output | [kokoro_tts_engine.py](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/core/kokoro_tts_engine.py) initializes Kokoro ONNX on CPU, queues speech and includes Windows SAPI fallback. | Similar underlying TTS family to Bakshi; not evidence of superior naturalness or sub-50-ms synthesis on this machine. |
| Desktop presence and action breadth | [README](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/README.md) describes a Three.js desktop overlay; [main.py](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/main.py) contains real desktop, device, system and document action dispatch. | Broader code surface, not an independently run acceptance suite. Bakshi should retain its original face. |
| Generated skills | [skill_forge.py](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/core/skill_forge.py) generates code/manifests/tests, resolves dependencies, tests and registers a feature. | Generated code is a consequential capability requiring review and isolation; see below. |

## The important qualification to “fully local”

The repository contains local LLM and TTS implementations, but not every inspected
path stays on device:

- [main.py](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/main.py)
  has a microphone transcription worker calling SpeechRecognition's
  `recognize_google`, an online recognition path. It also retains Gemini Live
  audio configuration.
- [live_voice_engine.py](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/core/live_voice_engine.py)
  requires a Gemini key for its live session and streams microphone audio to that
  service. Its comments' interruption timings are claims, not reproduced tests.
- Skill Forge's synthesis/repair paths call Gemini; local text chat does not make
  this workflow automatically offline.

Therefore **local-capable/hybrid** is supported; a blanket guarantee that all voice,
tools and skill creation work offline or send no data out is not established.
An offline network-blocked acceptance test would be needed. No such test was run.

## Safety and licensing

The [Crucible implementation](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/core/skill_crucible.py)
uses an AST/string denylist, automatically invokes pip for missing packages and
executes generated test code in a normal child Python process with a timeout.
No OS-level filesystem/network/credential confinement is supplied in that call.
This is a test harness, not a security boundary for untrusted generated code.
Do not copy that autonomous installation/execution pattern into Bakshi.

Its [security policy](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/SECURITY.md)
acknowledges missing gateway TLS and unauthenticated administration endpoints.
The policy also describes Gemini-primary behavior that conflicts with the newer
offline README emphasis, so runtime/code selection must be checked rather than
treating all documentation as current.

The actual [LICENSE](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/LICENSE)
contains **GNU GPL version 3**, and GitHub detects GPL-3.0. The README still has a
source-available/personal-use badge: the texts are inconsistent. Do not generalize
Echo/Evo's restrictive license to SOL, or assume unrestricted relicensing. Any
reuse requires checking applicable file/dependency notices and GPL obligations.

## Difference that matters for Bakshi

The useful ideas are a genuinely enabled local fallback, queued local speech,
clear per-feature offline/cloud status, and broader scoped desktop workflows.
Bakshi already has Kokoro, provider abstractions, a face and persistent memory;
replacing those would not close its main gaps. SOL's avatar, broad action count
and self-patching terminology do not establish measured reliability. Prioritize
live voice acceptance and one auditable computer/browser workflow; defer
unreviewed self-installing skills. No winner can be ranked without comparable
hardware/task/security tests.
