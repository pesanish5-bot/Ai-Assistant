# Versions and the daily copy

Ultron runs from two folders:

| Folder | What it is | Changes when |
| --- | --- | --- |
| `F:\ultron\Ai-Assistant` | Development checkout. Edited by Claude/Codex, runs `next dev`. | Every commit |
| `F:\ultron\Ultron-Release` | The stable daily copy, pinned to a version tag, runs a production build. | Only when you run `update-ultron` |

Both share the same data (`F:\ultron\data`: Vault, memory, reminders, voice
switch), models and Python, so switching between them loses nothing. Only one
can run at a time because they use the same microphone and port.

## Everyday use

Double-click **Ultron** on the desktop. It starts Ultron if needed and opens it
in its own window. Create the shortcut once with:

```powershell
npm run ultron:shortcut
```

## Moving to a new version

1. A version is a git tag like `v0.2.0`, made only after the tests pass.
2. From the development checkout:

```powershell
npm run ultron:update              # newest version
npm run ultron:update -- -Version v0.1.0
npm run ultron:update -- -Plan     # show the steps, change nothing
```

The update moves the release copy to that tag, copies dependencies from the
development checkout when they match (it never downloads), copies
`.env.local`, builds, and restarts Ultron from the release copy. Going back is
the same command with the older tag.

3. Once the updated release is running, run `npm run ultron:smoke`.
   Confirm the reported version and the seven **OK** lines. The command
   reads only loopback endpoints; it doesn't change settings, need a token,
   or print conversations. If you used a custom launcher port, pass
   `npm run ultron:smoke -- --port 3010` with that port. This does not
   replace a microphone or speaker test.

## Rules

- Never edit files inside `Ultron-Release`; the update refuses if it finds
  local edits there.
- If a version needs new npm packages, the update stops and asks for an
  approved `npm ci` in the release folder.
- Nothing is added to Windows startup. That is a separate, explicit choice.
