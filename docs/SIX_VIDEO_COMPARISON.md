# Six Buildonaut videos compared with Ultron

Reviewed 2026-11-21. Research only; no competitor application, installer, APK,
generated skill, dependency or model was executed. Existing Ultron implementation
and private configuration were not changed. No push was performed.

## Evidence and limitations

All six titles and their creator, Buildonaut, were confirmed with official YouTube
oEmbed metadata. Descriptions were recovered where available; full audiovisual
playback/transcripts were not available for this review. Conclusions use linked
first-party sites and inspected implementation, not a claim of watching every demo.
Current source can be newer than the videos. No comparative hardware benchmarks,
competitor test suite, installation verification or production certification was run.

Inspected source snapshots:

- Echo: `33d758bdf976f2bc65abe2d45d3cc65a350d1567`.
- Evo: `3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6`.
- SOL: `aa849abf643e02239e64bb6532b980c4a8b14ad9`.

These videos cover one creator's related project family, not six independent
assistants that have each demonstrated production reliability.

## Each supplied link

| Video | Project / implementation evidence | Difference from current Ultron | Qualification |
| --- | --- | --- | --- |
| [1: Your Own ULTRON AI in 5 Minutes](https://youtu.be/vk-nU1CVvZg) | Echo: native Gemini cloud audio, Playwright, file and document actions, device gateway. | More integrations and distribution work; Ultron keeps local STT/TTS and narrower approved actions. | Installation speed is not a development-time or reliability benchmark. |
| [2: Your own Ultron AI V3](https://youtu.be/_IdhuFd6TZ8) | Echo V3: desktop/clipboard context, memory, richer actions and email code. | Ultron has memory, profiles, quiet controls, reminders and traces, but not equivalent proactive desktop awareness or full browser control. | Inspected Calendar/Drive wrappers operate locally; they do not establish cloud synchronization. Gmail draft dispatch is not safely separated from send. |
| [3: This AI Can Edit Its Own Code and Evolve](https://youtu.be/x80JzhHeV0w) | Evo: model-generated Python skills, tests, persistence and dynamic registration. | Ultron's patch reviewer is restricted and operator-only, not a model-accessible skill author. | This changes application code, not model weights; ordinary child-process tests are not an OS security sandbox. |
| [4: I Let My AI Reverse Engineer an entire site](https://youtu.be/Yo_m9PHF3nw) | Evo: browser observations feed generation of a new frontend and mock backend. | Ultron lacks this registered browser-to-project generation workflow. | Does not recover private backend code; inspected completion reporting does not prove generated output passes builds/tests. |
| [5: An AI That Rewrites Its Code and Runs Your Phone](https://youtu.be/r4T_3yZia5s) | Video advertises Android AI; linked public source includes a Kotlin gateway companion with device/UI actions. | Broader phone control than Ultron's limited ADB status/battery/app/media tools. | Exact advertised standalone APK/source match is unverified. Companion Wi-Fi control is not wireless ADB build/install/test automation. |
| [6: This AI lives on my screen like a human](https://youtu.be/Mzb5fW5wBNQ) | SOL: local Ollama model path, Kokoro TTS, desktop overlay, broad actions and generated skills. | Actual local inference and broader actions are useful references; Ultron already has Kokoro, a face, memory and configurable providers. | Some speech paths and skill synthesis use cloud services, so blanket fully-offline operation was not established. |

## What was inspected in Ultron

- `core/runtime.ts`: actual registered skills/tools; screen/clipboard drafts are
  intentionally not registered. No general browser interaction tool is connected.
- `core/providers.ts`: existing provider/fallback abstraction; no replacement
  abstraction is needed solely to match Gemini/OpenRouter marketing.
- `core/integrations/developer.ts`: allowlisted project status/commands, bounded
  output and environment filtering. This is not a complete coding agent.
- `core/integrations/android.ts`: limited actions on an authorized device, not a
  standalone Android companion or general mobile agent.
- `scripts/review-patch.mjs`: operator-only constrained line replacement with
  preview/safety checks, not autonomous project repair.
- `voice/run_background.py`: existing local voice host, Alt+Space and reminders.
- `core/companionProfile.ts`, Vault/journal and coach/teacher skills: existing
  personalized context, not continuous screen surveillance.

Recent user evidence confirms individual spoken replies and timer completion.
Repeated wake reliability, shortcut-only activation, Quiet Mode recovery,
interruption, accent accuracy and conversational latency still need structured
live acceptance. Previous passing automated runs are not a substitute. This
comparison did not rerun the application's suites or modify its code.

## Safety and reuse disposition

Echo/Evo gateway security documentation acknowledges missing TLS and admin API
authentication. Their broad action surfaces are not proof of safe operation.
Generated Python syntax checks, timeouts and deny lists do not enforce OS
filesystem/network/credential isolation. Never auto-install arbitrary generated
dependencies or activate generated skills merely to match a demo.

Echo and Evo have restrictive source-available licenses. SOL's LICENSE contains
GPLv3, while its README badge makes conflicting personal-use claims. Do not
generalize one license to all three or import code into a public Ultron release
without checking applicable permissions, dependency notices and obligations.
Use underlying independently licensed tools and independently implement useful
general approaches. No source code was transplanted here.

## Recommended release sequence

1. **Close the current live reliability gate.** Run a fixed ten-turn voice test,
   isolate Alt+Space without a wake word, exercise Quiet Mode and STOP/Esc, and
   record actual timings/failures. Fix reproducible failures before new scope.
2. **On-demand context.** Finish screen/clipboard with per-use preview/consent,
   explicit cloud disclosure, bounded input and reliable cleanup. No continuous
   background collection by default.
3. **One browser task.** Use a dedicated browser profile and approved destinations;
   inspect/read/navigate first, require exact confirmation for external writes,
   support cancellation and verify completion. Keep page text untrusted.
4. **One coding task.** Inspect an approved project, propose a diff, authorize it,
   apply with a recoverable checkpoint, run approved tests and report exit codes.
   Do not let the assistant silently patch itself.
5. **Android development, then companion.** Official paired wireless ADB for the
   sample build/install/smoke-test workflow; separately implement a small encrypted,
   revocable companion connection before expanding everyday phone control.
6. **Release engineering before public beta.** Setup/device selection, health
   checks, least-privilege permissions, stop/uninstall/recovery and a fresh-PC
   installation test. Avoid promising a universal assistant release first.

The defensible differentiation is measured reliability, understandable permissions,
privacy controls and evidence-backed actions for a developer/student workflow.
Neither a longer tool list nor a 3D character establishes better reasoning or
production readiness. Retain Ultron's face and stack; do not restart the project.

## Primary evidence and detailed notes

- [Echo official site](https://brahma-echo.netlify.app/),
  [source](https://github.com/titechprabhasolutions/Brahma-Echo),
  [security](https://github.com/titechprabhasolutions/Brahma-Echo/blob/33d758bdf976f2bc65abe2d45d3cc65a350d1567/SECURITY.md).
- [Evo official site](https://brahma-evo.netlify.app/),
  [source](https://github.com/titechprabhasolutions/Brahma-Ai-Evo),
  [license](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/LICENSE).
- [SOL source](https://github.com/titechprabhasolutions/Brahma-sol),
  [voice host](https://github.com/titechprabhasolutions/Brahma-sol/blob/aa849abf643e02239e64bb6532b980c4a8b14ad9/main.py).
- [First video detail](FIRST_VIDEO_SOURCE_REVIEW.md).
- [Videos 2 and 3 detail](VIDEOS_2_3_REVIEW.md).
- [Videos 4 and 5 detail](VIDEOS_4_5_REVIEW.md).
- [Video 6 detail](VIDEO_6_SOL_REVIEW.md).
