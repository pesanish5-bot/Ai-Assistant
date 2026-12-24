import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { isSafeScreenPreview } from "../components/hud/screenPreviewCheck.ts";

// A real 1x1 white JPEG, generated in memory with System.Drawing, not a screen capture.
const jpeg = "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD9U6KKKAP/2Q==";
const prefix = "data:image/jpeg;base64,";
const preview = { kind: "screen", imageDataUrl: prefix + jpeg, width: 1600, height: 900, capturedAt: "2026-11-28T00:30:00.000+05:30" };

test("accepts the real JPEG fixture with valid screen metadata and dimension boundaries", () => {
  assert.equal(Buffer.from(jpeg, "base64").readUInt16BE(0), 0xffd8);
  assert.equal(isSafeScreenPreview(preview), true);
  assert.equal(isSafeScreenPreview({ ...preview, width: 1, height: 1 }), true);
  assert.equal(isSafeScreenPreview({ ...preview, width: 8192, height: 8192 }), true);
  assert.equal(isSafeScreenPreview(Object.freeze({ ...preview })), true);
});

test("rejects every non-JPEG source, external scheme and injected or whitespace-bearing URL", () => {
  for (const imageDataUrl of [
    "https://example.invalid/screen.jpg", "http://localhost/screen.jpg", "//example.invalid/screen.jpg", "blob:https://example.invalid/id",
    "javascript:alert(1)", "data:image/svg+xml,<svg onload=alert(1) />", "data:image/png;base64," + jpeg,
    "data:image/jpeg;charset=utf-8;base64," + jpeg, prefix, prefix + jpeg + '" onerror="alert(1)',
    prefix + "AA AA", prefix + "AA\tAA", prefix + jpeg + "\n", prefix + jpeg + "\r\n", prefix + jpeg + " ",
    " " + prefix + jpeg, prefix + "AA===", prefix + "A_A-", prefix + "AA%2B",
  ]) assert.equal(isSafeScreenPreview({ ...preview, imageDataUrl }), false, imageDataUrl.slice(0, 70));
});

test("caps the entire data URL at 200000 characters before validating its contents", () => {
  const atLimit = prefix + "A".repeat(200_000 - prefix.length);
  assert.equal(isSafeScreenPreview({ ...preview, imageDataUrl: atLimit }), true, "the specified shape/length gate is inclusive; it is not an image decoder");
  assert.equal(isSafeScreenPreview({ ...preview, imageDataUrl: atLimit + "A" }), false);
  assert.equal(isSafeScreenPreview({ ...preview, imageDataUrl: "https://example.invalid/" + "x".repeat(200_000) }), false);
});

test("rejects missing or malformed kind, dimensions, date, source and non-object values", () => {
  for (const value of [null, undefined, false, 1, "screen", [], {}, { diff: "patch", project: "sample", file: "core/x.ts", changedLineCount: 2 }]) {
    assert.equal(isSafeScreenPreview(value), false);
  }
  for (const kind of [undefined, null, "patch", "SCREEN"]) assert.equal(isSafeScreenPreview({ ...preview, kind }), false);
  for (const key of ["width", "height"]) for (const invalid of [undefined, null, "480", 0, -1, 1.5, 8193, Infinity, NaN]) {
    assert.equal(isSafeScreenPreview({ ...preview, [key]: invalid }), false, key);
  }
  for (const capturedAt of [undefined, null, 0, "", "not-a-date", "<script>", new Date()]) assert.equal(isSafeScreenPreview({ ...preview, capturedAt }), false);
  for (const imageDataUrl of [undefined, null, 1, {}]) assert.equal(isSafeScreenPreview({ ...preview, imageDataUrl }), false);
});

test("screen component checks its input before rendering a non-draggable no-referrer image", async () => {
  const source = await readFile(new URL("../components/hud/ScreenPreview.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!isSafeScreenPreview\(preview\)\) return null/);
  assert.match(source, /src=\{preview.imageDataUrl\}/);
  assert.match(source, /alt=\{preview\.watch \? "The window Bakshi will watch" : "Screenshot that will be sent"\}/);
  assert.match(source, /draggable=\{false\}/);
  assert.match(source, /referrerPolicy="no-referrer"/);
  assert.match(source, /Google Gemini only/);
  assert.match(source, /approve in the Windows dialog/);
  assert.match(source, /Check it shows nothing private/);
  assert.doesNotMatch(source, /dangerouslySetInnerHTML|innerHTML|next\/image|<a\b|fetch\(|localStorage|sessionStorage/);
  const css = await readFile(new URL("../components/hud/ScreenPreview.module.css", import.meta.url), "utf8");
  assert.match(css, /max-height:/);
  assert.match(css, /object-fit: contain/);
  assert.match(css, /var\(--line\)/);
});

test("approval branches keep their own scope/risk/type gates and preserve the Windows approval path", async () => {
  const source = await readFile(new URL("../components/AssistantConsole.tsx", import.meta.url), "utf8");
  assert.match(source, /preview\?: Readonly<PermissionPreview>/);
  assert.match(source, /pending.scope === "computer:screen:share" \|\| pending.scope === "computer:screen:watch"[\s\S]{0,150}pending.risk === "consequential_write"[\s\S]{0,150}isSafeScreenPreview\(pending.preview\)/);
  assert.match(source, /<ScreenPreview preview=\{pending.preview\}/);
  assert.match(source, /"diff" in pending.preview[\s\S]{0,150}pending.scope === "dev:patch:apply"[\s\S]{0,150}pending.risk === "consequential_write"/);
  assert.match(source, /<DiffView preview=\{pending.preview\}/);
  assert.match(source, /A spoken yes can't approve this/);
  assert.match(source, /Continue after approving/);
  assert.match(source, /preview: body.confirmation.preview/);
  assert.doesNotMatch(source, /localStorage|sessionStorage|JSON.stringify\(\s*(?:preview|pending)/);
  const bodies = [...source.matchAll(/body:\s*JSON.stringify\(([\s\S]*?)\),/g)];
  assert.ok(bodies.length > 0);
  for (const body of bodies) assert.doesNotMatch(body[1], /preview|imageDataUrl|capturedAt/, "approval requests never send the image back");
});

test("resolved or cancelled approval discards the preview without waiting for another snapshot", async () => {
  const source = await readFile(new URL("../components/AssistantConsole.tsx", import.meta.url), "utf8");
  const final = source.slice(source.indexOf("const applyFinal ="), source.indexOf('const response = await fetch("/api/bakshi"'));
  assert.match(final, /setPending\(null\)/);
  const clear = source.slice(source.indexOf("async function clearConversation"), source.indexOf("async function loadVault"));
  assert.ok(clear.indexOf("setPending(null)") > clear.indexOf("if (!response?.ok)"), "clear only after the server accepts cancellation");
  assert.ok(clear.indexOf("setPending(null)") < clear.indexOf("await refresh"), "a failed refresh cannot retain the resolved thumbnail");
});
