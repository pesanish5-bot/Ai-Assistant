# Building a dependable personal Bakshi

The goal is one assistant that remembers useful project context, communicates naturally, and finishes authorized work. A powerful model alone does not provide account access, operating-system authority, or reliable automation.

## Available foundation

The original face, local gestures, local speech pipeline, clap activation, focused skills, Markdown Vault, permissions, and conversation brain belong to one core. The brain can converse, draft messages, translate text, request approved saved context, inspect a shallow outline of this BAKSHI checkout, list visible app names, and report Android ADB connection counts after approval. Local dictation writes into the HUD. It cannot send messages, run tests, edit files, pair a phone, or operate arbitrary applications yet.

## Next increments

1. **Communication with review.** Connect the actual Outlook/Gmail account using OAuth and supported APIs. Preview recipient, account, subject, body, and attachments before a scoped sending approval. Use appropriate WhatsApp-supported integration; do not pretend a personal account is connected or bypass its platform restrictions.

   **Status:** Partly done. Bakshi drafts email and WhatsApp replies for review. Account connections and approved sending are pending.
2. **Multilingual voice.** Benchmark Hindi, Bengali, English, and mixed-language speech on the user's microphone. Add locally licensed TTS voices appropriate to each language; Michael is not a promise of multilingual speech quality.

   **Status:** Partly done. Local speech supports English and opt-in Hindi. Bengali replies appear on screen, and the four-way microphone benchmark is pending.
3. **Project continuity.** Maintain a small project record with next outcome, blocker, decision, and last verified state. Resume the correct repository rather than flooding every request with all notes.

   **Status:** Partly done. The Vault saves project goals and blockers, and Bakshi can inspect allowlisted repositories. Resuming from a verified project record is pending.
4. **Permission-controlled computer use.** Build a supported Windows UI Automation or isolated browser driver on top of the existing tool registry. First add a trusted action-time confirmation channel, exact target scopes, cancellation, and an audit trail; then allow one small approved test-workspace workflow. Current app-name observation is not desktop control. Keep shell access outside ordinary chat.

   **Status:** Mostly done. Windows UI Automation targets named controls in allowlisted apps with a native Yes/No prompt and an audit trail. Opt-in patch tools support reviewed edits in an allowlisted workspace. Not verified yet: cancellation, and a live run on a test workspace.
5. **Safe follow-through.** Add explicit scheduled jobs, progress checkpoints, cancellation, and meaningful notifications. Each job records permitted tools and write scope. Do not claim monitoring until a scheduler is running.

   **Status:** Partly done. Timers and repeating reminders support cancellation and local alerts. Scheduled tool jobs with progress checkpoints and write scopes are pending.
6. **Cable-free Android development.** Use Android's paired Wi-Fi debugging on an explicitly authorized test device, not Bluetooth as an ADB substitute. Add SDK/toolchain preflight, exact device selection, a constrained Gradle build, separately approved debug-APK install, smoke tests, and bounded log collection. A companion app and authenticated device gateway come only after the local development workflow is verified.

   **Status:** Partly done. ADB discovery, connection counts, and actions on one authorized device exist. The wireless build, install, and smoke-test workflow is pending.

## What should distinguish Bakshi

- Honest capability status: connected, configured, unavailable, or awaiting approval.
- Small, outcome-oriented updates grounded in real projects and verified tool results.
- User-readable memory with edit/forget controls and a separate protected authentication boundary.
- Preview, confirmation, and recovery/undo where an integration supports them.
- Local privacy for audio/camera and intentional cloud sharing for conversation/context.

## Deployment gate

Before distributing to others: per-user authentication, account isolation, packaging/install/uninstall, encrypted credential handling, integration-specific permission tests, network security review, recovery from service failures, and real hardware trials. The current loopback application is for one trusted local user, not a public multi-user service.

Windows unlock remains blocked at the native OS security boundary. Speaker/challenge tests are not sufficient anti-spoof certification, and no password injection or insecure unlock will be added.
