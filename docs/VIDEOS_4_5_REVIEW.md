# Videos 4 and 5: website recreation and Android

Reviewed 2026-11-21 through official YouTube metadata/descriptions, the linked
first-party website and public source. No installer, APK, competitor application
or dependency was executed. This is static review, not hardware acceptance.

## Identity and source versions

- Video 4: [I Let My AI Reverse Engineer an entire site (open source and free)](https://www.youtube.com/watch?v=Yo_m9PHF3nw), Buildonaut.
- Video 5: [An AI That Rewrites Its Code and Runs Your Phone (Free)](https://www.youtube.com/watch?v=r4T_3yZia5s), Buildonaut.

Titles/creator were verified with YouTube oEmbed. The embedded official
`shortDescription` text was accessible through the watch-page HTML for both;
complete audiovisual playback and transcripts were not reviewed.

Both descriptions link [Brahma Evo](https://brahma-evo.netlify.app/), whose setup
instructions identify [Brahma-Ai-Evo](https://github.com/titechprabhasolutions/Brahma-Ai-Evo).
Inspected source commit: `3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6`, November 17,
2026. Current source may differ from the video build.

## Video 4: real website inspection, not recovered private source

The actual [reverse-engineering action](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/actions/reverse_engineer.py)
uses Playwright snapshots/network information, with HTTP-fetch fallback. It
saves an observed API-endpoint list and a bounded DOM snapshot, then asks Gemini
for an HTML/Tailwind frontend and a **mock FastAPI backend**. This can assist
recreating accessible appearance and interactions; it does not recover private
backend implementation, databases, credentials or complete original behavior.
The official description itself acknowledges those limits.

Important limits found in code:

- The fallback writes a baseline page when synthesis yields no usable file
  delimiters; the caller still presents a remake-complete message.
- This action does not demonstrate building, testing and validating the output
  before claiming it can run.
- The inspected writer joins model-provided filenames with the output folder
  without an explicit containment check in that function. Do not reuse that
  pattern for Ultron's code-writing boundary.
- DOM/network-derived data goes into the model prompt. Redaction, untrusted-data
  handling and authorized-site restrictions would be necessary for our version.

**Ultron gap:** no registered browser-inspection/site-generation workflow.
Its existing allowlisted project runner and operator-only patch reviewer should
be extended incrementally, rather than adding unrestricted code generation.
For authorized projects, require a diff preview, confined output directory,
build/test evidence and honest mock-backend labeling.

## Video 5: distinguish the advertised Android app from public companion code

The official video description advertises a native phone AI with its own API
key/model selection, memory, generated skills, camera analysis and documents.
The current linked website instead describes Android 8+ **requiring the desktop**.
The public [Android README](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/brahma-connect-android/README.md)
explicitly describes a native gateway agent, not a standalone AI assistant.
Consequently the public companion source does **not** verify all features of
the advertised APK or prove an exact source-to-binary match. No APK was installed.

What the public source actually implements:

- Kotlin/Compose Android companion, minimum SDK 26 (Android 8), compile/target
  SDK 35 and Java 17: [build configuration](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/brahma-connect-android/app/build.gradle.kts).
- Local-network gateway discovery, pairing and reconnecting WebSocket client.
  The [client](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/brahma-connect-android/app/src/main/java/com/brahma/connect/network/BrahmaWebSocketClient.kt)
  constructs a plaintext `ws://` connection, not Bluetooth.
- Credentials stored with Android Keystore-backed EncryptedSharedPreferences:
  [pairing storage](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/brahma-connect-android/app/src/main/java/com/brahma/connect/pairing/PairingStorage.kt).
- Device information, battery, flashlight, app/URL launch, volume, file actions,
  and UI dump/tap/swipe/type dispatch:
  [command handler](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/brahma-connect-android/app/src/main/java/com/brahma/connect/commands/DeviceCommandHandler.kt).
- UI control uses a user-enabled AccessibilityService with window-content and
  gesture capability; the manifest includes network, foreground service,
  notification, camera, audio-settings and wake-lock permissions:
  [manifest](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/brahma-connect-android/app/src/main/AndroidManifest.xml).

The presence of an unlock-related command is not proof of reliable or secure OS
authentication; Ultron must not copy password/PIN-driven unlock automation.
Likewise, an Android companion does not itself provide a Gradle build, wireless
ADB installation and instrumentation-test workflow. Those are separate concerns.
No wireless-development acceptance test was performed here.

## Security, permissions, cost and reuse

The project's [security policy](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/SECURITY.md)
discloses broad gateway binding, no built-in TLS and unauthenticated admin REST
endpoints. The Android manifest allows cleartext traffic. Encrypting stored
credentials does not encrypt their network transport. Pairing/revocation are
useful components, but do not by themselves make this a secure cross-device agent.
Network reachability still depends on configuration and firewall rules.

The current [license](https://github.com/titechprabhasolutions/Brahma-Ai-Evo/blob/3d04d907a54233e18d70e7aa0d904fe3fbcbc6f6/LICENSE)
is personal/private non-commercial source-available, with redistribution and
commercial-use restrictions. Do not transplant its implementation into a public
Ultron release without appropriate permission. The public title's “free” does
not establish free cloud inference: the official description explicitly notes
API/provider costs may apply.

## Practical distinction and next step

Compared with Ultron's limited approved ADB status/battery/app/media actions,
the public companion is broader in UI and device integration. That is a genuine
gap, not demonstrated superior safety or everyday reliability. Independently
implement a minimal paired companion later with encrypted transport, revocable
device permissions, explicit app scope and cancellation. Keep official wireless
ADB for development builds/tests separate from everyday companion control.
Do not introduce an all-powerful phone controller to match a video checklist.
