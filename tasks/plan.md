# Bakshi Windows v1 release plan

Planning date: 2026-11-21. User wants a concrete software release before Android
expansion and holographic hardware. This is a forecast and scope proposal, not a
claim of implementation, uninterrupted agent availability or guaranteed dates.

## Immediate release decision

Target a small private Windows preview by November 30, subject to passing tests.
Stabilize existing voice/text, controls, memory, reminders and selected app actions.
New browser/coding automation, Android/iOS distribution and holographic hardware
are subsequent releases, not requirements for this preview. The broader v1 roadmap
below remains a forecast, not the November feature checklist. Call the preview an
early preview; publication and demonstration claims need separate review.

## Daily continuation

Use the existing checkout and latest saved handoff. Reconcile actual Git/runtime
state before selecting the next unfinished checklist item. Implement one verified
increment, preserve a recoverable local checkpoint, record exact test results and
pending live checks, then update the handoff before ending the session. Use short
updates. Ask the user only for required hardware interaction, secrets setup,
material scope decisions or consequential authorization. Do not publish by default.

User preparation: Expansion attached, PC available, microphone/speaker connected,
and 15-30 minutes for requested live checks. Keys stay in local configuration.
Sessions require an active request; work does not automatically resume after a
usage reset or continue indefinitely when the chat ends. Save progress after each
increment because the exact moment a usage cap interrupts work is not guaranteed.

## Release scope and finish line

Retain current core, face, gesture system, local audio pipeline, providers,
permissions and memory. First Windows release: dependable voice/text conversation,
clear On/Off/Quiet/cancel behavior, durable memory/reminders, allowlisted app/project
actions, one limited browser workflow and one approved patch/test workflow.
No silent account writes, arbitrary shell, unattended self-modification or default
screen surveillance. No requirement to reproduce every competing integration.

## Forecast assumptions

Assume 3-5 focused development hours per working day, five days per week, daily
access to the Windows machine, short user hardware tests and sufficient API quota.
Time is active development, not a promise to work autonomously between chats.

| Target | Cumulative working-day forecast | Evidence required |
| --- | --- | --- |
| Tested personal-use checkpoint | 1-3 sessions | Repeatable core live tests and written failures; not public production. |
| Narrow private Windows beta | 15-25 days, about 3-5 working weeks | Core voice and selected actions work repeatedly, recovery is tested, limitations visible. |
| Windows production candidate | 30-50 days, about 6-10 working weeks | Fresh-machine setup, review of privileged paths, failure/cancel/recovery tests and extended real usage. |
| Limited public release | After candidate evidence; allow 8-12+ calendar weeks overall | At least a week of daily soak use, second-machine/user feedback, no unresolved critical/high risks, supported configuration documented. |

These are planning ranges, not measurements. Re-estimate after two focused
sessions and the first live acceptance results. Voice hardware, provider failures,
packaging, security findings or less work time can extend them. Android/mobile
parity and holographic hardware are not included; estimate those after Windows
and device-specific requirements are verified.

## Day one: produce evidence and one tested increment

1. Review current differences and preserve unrelated work. Run current checks;
   do not treat historical pass counts as a fresh baseline.
2. User runs a fixed ten-turn sequence with wake-only and shortcut-only cases,
   follow-up, local time, reminder, STOP/Esc and Quiet Mode. Record failure stages
   and actual speech-end-to-first-audio timings without private raw audio.
3. Reproduce and fix the highest-impact observed failure; add regression tests.
4. If the core gate is green, start ONE thin read-only browser/context slice.
   Do not promise screenshot privacy hardening plus a full browser agent in a day.
5. End with a working local checkpoint, test evidence, exact remaining issues and
   a Cursor handoff. Do not push unreviewed or sensitive changes.

## Ordered release increments

- Reliability: repeated activation, turn recovery, cancellation, quiet controls,
  device handling, measured latency and accent checks.
- Context: explicit per-use screenshot/clipboard preview and cloud-sharing consent,
  input limits, cleanup and no background capture by default.
- Browser: one approved read workflow in a dedicated profile, destination controls,
  untrusted-content boundaries, cancellation and observed completion.
- Coding: approved workspace, inspect/propose diff, trusted approval, recoverable
  application, approved tests and exit-code reporting. No silent self-patching.
- Release engineering: setup/device selection, health checks, logs without secrets,
  backup/restore, stop/uninstall and testing on a fresh Windows machine.
- Private beta/soak: daily usage, recorded defects, regression fixes and release review.

Each broad increment must be decomposed into small checked tasks before its
implementation; the task list currently details only the first day.

## Proposed acceptance targets (not achieved measurements)

- Initial gate: ten scripted turns complete without a stuck session; all missed,
  misheard or silent turns are recorded rather than hidden.
- Beta gate: at least 30 varied live turns across three sessions, at least 95%
  correct intentional activation, and all accepted turns produce speech or a clear
  recoverable error. Evaluate transcription separately on representative phrases.
- Quiet Mode: no wake/clap activation in a controlled 30-minute test; text works.
  Separately measure false wakes with activation enabled under environmental audio.
- Cancellation: ten STOP/Esc trials stop new speech and recover; measure real
  playback-stop delay. Do not promise Bluetooth barge-in without evidence.
- Latency: record real median/p95 speech-end-to-first-audio, separating cold/warm
  and local/cloud actions. Proposed warm simple-turn goal: median <=3 s, p95 <=6 s;
  revise honestly if hardware/provider tests show this target is impractical.
- Actions: denial/cancellation must prevent unapproved writes; completed actions
  require evidence. Failed tests, mock backends or unavailable services must never
  be presented as successful completed work.
- Release: automated tests/build clean, credential review, scoped permissions,
  fresh-machine installation and recoverable update/rollback workflow.

## Differentiation and later hardware

Aim to match selected useful browser/coding/mobile tasks and outperform on measured
reliability, permission clarity and privacy for a developer/student workflow.
No superiority claim until comparable acceptance tests support it. Do not copy
restricted competitor code. Better orchestration does not itself create a stronger
underlying language model.

Keep rendering isolated from core state so a later external display can subscribe
to existing interaction events. Do not redesign working modules now. A projection
or transparent display is not automatically a free-space hologram; hardware scope,
optics, cost and safety need a separate prototype and estimate.

## Risks and checkpoints

Highest uncertainties: intermittent voice failures, low free memory/drive health,
cloud variability, speaker echo, fresh-machine setup and generated-code authority.
Keep existing work recoverable and release scope fixed. Checkpoint after each
verified fix, then after the browser/coding demonstrations, then before private
beta. User reviews this scope before significant feature implementation.
