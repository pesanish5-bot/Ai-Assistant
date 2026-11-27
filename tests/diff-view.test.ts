import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { parseDiffLines } from "../components/hud/diffLines.ts";

test("diff lines distinguish file headers, hunks, additions, removals and context", () => {
  const lines = ["--- a/core/test.ts", "+++ b/core/test.ts", "@@ -1,2 +1,2 @@", " unchanged", "-old", "+new", "\\ No newline at end of file"];
  const parsed = parseDiffLines(lines.join("\n") + "\n");
  assert.deepEqual(parsed.map((line) => line.kind), ["header", "header", "hunk", "context", "remove", "add", "context"]);
  assert.deepEqual(parsed.map((line) => line.text), lines, "all prefixes and source characters remain exact");
  assert.deepEqual(parseDiffLines(""), []);
});

test("classification does not interpret source text as markup or lose empty/no-newline lines", () => {
  const source = '+<script>alert("x")</script>\n-<img src=x onerror=alert(1)>\n \n+--- not a file header';
  const result = parseDiffLines(source);
  assert.deepEqual(result.map((line) => line.kind), ["add", "remove", "context", "add"]);
  assert.equal(result.map((line) => line.text).join("\n"), source);
  assert.deepEqual(parseDiffLines("\n"), [{ kind: "context", text: "" }]);
  assert.deepEqual(parseDiffLines("+++not a header"), [{ kind: "add", text: "+++not a header" }]);
  assert.deepEqual(parseDiffLines("@@ -1 +1 @@\n--- removed source\n+++ added source").map((line) => line.kind), ["hunk", "remove", "add"], "header-looking source inside a hunk is still an edit");
});

test("diff viewer is text-only, keyboard scrollable, labelled, and locally styled", async () => {
  const view = await readFile(new URL("../components/hud/DiffView.tsx", import.meta.url), "utf8");
  assert.ok(!/dangerouslySetInnerHTML|innerHTML|eval\(/.test(view));
  assert.match(view, /\{line.text\}/);
  assert.match(view, /role="region"/);
  assert.match(view, /aria-label=/);
  assert.match(view, /tabIndex=\{0\}/);
  const css = await readFile(new URL("../components/hud/DiffView.module.css", import.meta.url), "utf8");
  assert.match(css, /max-height:/);
  assert.match(css, /overflow: auto/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /var\(--gold\)/);
  const console = await readFile(new URL("../components/AssistantConsole.tsx", import.meta.url), "utf8");
  assert.match(console, /Approve in the Windows dialog after checking this diff/);
  assert.match(console, /preview: body.confirmation.preview/);
  assert.match(console, /<DiffView/);
});
