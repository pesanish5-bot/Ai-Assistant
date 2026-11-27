import type { WindowTextPermissionPreview } from "../../core/permissions";

/** Display-only shape check for the window-text approval preview. Rendered as plain text, never HTML. */
export function isSafeWindowTextPreview(value: unknown): value is WindowTextPermissionPreview {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const preview = value as Record<string, unknown>;
  return preview.kind === "window_text"
    && typeof preview.app === "string" && preview.app.length > 0 && preview.app.length <= 80
    && typeof preview.text === "string" && preview.text.length > 0 && preview.text.length <= 14_000
    && typeof preview.capturedAt === "string" && Number.isFinite(Date.parse(preview.capturedAt));
}
