# Codex task: show the screenshot preview in the HUD approval card

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-screen-preview`, not in the main folder.

---

You are working on ULTRON (Next.js 16 + TypeScript on Node 24). This is step 1
of computer use: when the owner asks "what's on my screen?", Ultron takes ONE
scaled screenshot locally, shows it in the approval card, and sends that exact
image to Gemini only after the owner approves in the trusted Windows dialog.
Claude builds the core part in the main checkout at the same time (capture,
in-memory store, tool, brain binding). You build only the HUD part.

## What the core will send (already in your branch)

`core/permissions.ts` now has:

```ts
export interface ScreenPermissionPreview {
  readonly kind: "screen";
  readonly imageDataUrl: string;   // always data:image/jpeg;base64,... (<= 480 px wide)
  readonly width: number;          // size of the image that would be SENT
  readonly height: number;
  readonly capturedAt: string;     // ISO time
}
export type PermissionPreview = PatchPermissionPreview | ScreenPermissionPreview;
```

`PermissionChallenge.preview` is now `PermissionPreview`. The screen challenge
has `toolName: "computer.screen.look"`, `scope: "computer:screen:share"`,
`risk: "consequential_write"` (so it is approved only in the Windows dialog or
the authenticated UI, never by voice, never remembered). It reaches the HUD
the same way the patch preview does (`body.confirmation.preview` in
`components/AssistantConsole.tsx`, and the conversation snapshot).

## Where you work

- ONLY `F:\ultron\codex-screen-preview`, branch `codex/screen-preview` (already
  created). Never touch `F:\ultron\Ai-Assistant`, `F:\ultron\Ultron-Release`,
  other worktrees, or `F:\ultron\data`. git: `git -c
  safe.directory=F:/ultron/codex-screen-preview ...`; no branch switching,
  rebase, stash, reset, merge or push; never delete the worktree.
- No installs or downloads. No node_modules here (exFAT): run
  `node --test tests/*.test.ts`; Claude runs `tsc`.

## Files you may change

- new `components/hud/screenPreview.ts` — pure validation (no React).
- new `components/hud/ScreenPreview.tsx` and `components/hud/ScreenPreview.module.css`.
- `components/AssistantConsole.tsx` — widen its local `preview` types to
  `PermissionPreview`, keep the DiffView branch working only for patch
  previews (`"diff" in preview`), and add the screen branch. Keep every other
  behaviour.
- new `tests/screen-preview.test.ts`.
- `docs/COMPANION_CAPABILITY.md` — one short row/paragraph.

Do NOT edit `core/**`, `app/api/**`, `voice/**`, `components/hud/Hud.module.css`
or `components/HudStatusPanels.tsx`.

## 1. Validation (`components/hud/screenPreview.ts`)

`isSafeScreenPreview(value: unknown): value is ScreenPermissionPreview` —
true only when: `kind === "screen"`; `imageDataUrl` matches
`/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/` and is at most 200 000
characters; `width` and `height` are integers 1..8192; `capturedAt` parses as
a date. Anything else (http/https/blob/svg/png URLs, extra schemes, huge
strings) → false. The HUD must never render an image from any other source.

## 2. Component (`ScreenPreview.tsx`)

Renders the thumbnail (`<img>` with `alt="Screenshot that will be sent"`,
fixed max height, `object-fit: contain`, no link, `draggable={false}`,
`referrerPolicy="no-referrer"`) and the caption:
"This exact image ({width}×{height}, taken {time}) goes to Google Gemini only
if you approve in the Windows dialog. Check it shows nothing private."
Render nothing when `isSafeScreenPreview` is false. Use `next/image`? No —
plain `<img>` (data URL, no optimisation); add an eslint-disable comment for
`@next/next/no-img-element` if the repo's lint config has that rule. Match the
existing card styling (look at `DiffView.module.css`).

## 3. AssistantConsole

Show `<ScreenPreview>` when `pending.preview` is safe, `pending.scope ===
"computer:screen:share"` and `pending.risk === "consequential_write"`; the
patch DiffView branch must still require `scope === "dev:patch:apply"` and a
patch preview. Never send the preview back to the server, never store it in
localStorage/sessionStorage, and drop it when the approval is resolved or the
card closes (follow how the patch preview is cleared).

## Tests (write first, see them fail, then implement)

- validation: accepts a tiny real JPEG data URL; rejects png/svg/http/blob/
  javascript URLs, whitespace or quotes in the base64, > 200 000 chars,
  non-integer / zero / huge sizes, bad dates, missing kind, patch previews.
- AssistantConsole source checks (follow `tests/diff-view.test.ts` style):
  screen branch gated on the scope and risk; DiffView branch still gated on
  `dev:patch:apply`; no `localStorage`/`sessionStorage` use for the preview.
- component: renders nothing for an unsafe preview (if the repo has a way to
  render server-side in tests, e.g. `react-dom/server` `renderToStaticMarkup`;
  otherwise test the pure helpers only and say so).
Run `node --test tests/*.test.ts` and report counts honestly.

## When you finish

Commit on `codex/screen-preview` with clear messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: commits, files,
test results, and what you were unsure about. If the instructions conflict
with the code, stop and explain. Never weaken an existing safeguard or test.
