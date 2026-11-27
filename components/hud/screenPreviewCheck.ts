import type { ScreenPermissionPreview } from "../../core/permissions";

const JPEG_DATA_URL = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

/** Display-only shape check. Never fetch a URL or treat preview data as authority. */
export function isSafeScreenPreview(value: unknown): value is ScreenPermissionPreview {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const preview = value as Record<string, unknown>;
  if (preview.kind !== "screen"
    || typeof preview.width !== "number" || !Number.isInteger(preview.width) || preview.width < 1 || preview.width > 8192
    || typeof preview.height !== "number" || !Number.isInteger(preview.height) || preview.height < 1 || preview.height > 8192
    || typeof preview.capturedAt !== "string" || !Number.isFinite(Date.parse(preview.capturedAt))
    || typeof preview.imageDataUrl !== "string" || preview.imageDataUrl.length > 200_000) return false;
  // JS `$` can match before a final newline; require the match to consume every character.
  return JPEG_DATA_URL.exec(preview.imageDataUrl)?.[0] === preview.imageDataUrl;
}
