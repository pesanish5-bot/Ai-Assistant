import type { UiActionPermissionPreview } from "../../core/permissions";

/** Display-only shape check for the click/type approval preview. Rendered as plain text, never HTML. */
export function isSafeUiActionPreview(value: unknown): value is UiActionPermissionPreview {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const preview = value as Record<string, unknown>;
  return preview.kind === "ui_action"
    && (preview.action === "click" || preview.action === "type")
    && typeof preview.app === "string" && preview.app.length > 0 && preview.app.length <= 80
    && typeof preview.role === "string" && /^[A-Za-z]{1,24}$/.test(preview.role)
    && typeof preview.name === "string" && preview.name.length <= 120
    && typeof preview.text === "string" && preview.text.length <= 500
    && (preview.action === "click" ? preview.text === "" : preview.text.length > 0)
    && typeof preview.capturedAt === "string" && Number.isFinite(Date.parse(preview.capturedAt));
}
