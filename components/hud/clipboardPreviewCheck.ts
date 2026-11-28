import type { ClipboardPermissionPreview } from "../../core/permissions";

/** Display-only validation. Approval is still enforced by the server. */
export function isSafeClipboardPreview(value: unknown): value is ClipboardPermissionPreview {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const preview = value as Record<string, unknown>;
  return preview.kind === "clipboard_text"
    && typeof preview.text === "string" && preview.text.length <= 8_000 && !!preview.text.trim()
    && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(preview.text)
    && typeof preview.truncated === "boolean"
    && typeof preview.capturedAt === "string" && Number.isFinite(Date.parse(preview.capturedAt));
}
