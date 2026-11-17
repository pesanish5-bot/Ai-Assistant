import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { reviewPatch } from "../scripts/review-patch.mjs";

test("operator patch preview cannot write, rejects stale or escaping targets, and can reverse the exact change", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "ultron-reviewed-source-"));
  const file = "src/demo.ts", target = path.join(root, file);
  const before = "export const value = 1;", after = "export const value = 2;";
  const proposal = { root, file, before, after, confirm: async () => true };
  try {
    await mkdir(path.join(root, "src"));
    await writeFile(target, before + "\n");
    const git = (...args: string[]) => execFileSync("git", ["-c", "safe.directory=" + root.replaceAll("\\", "/"), "-C", root, ...args], { stdio: "pipe" });
    git("init", "-q"); git("add", "--", file);
    await assert.rejects(reviewPatch({ ...proposal, file: "../demo.ts" }));
    await assert.rejects(reviewPatch({ ...proposal, file: ".env.local" }));
    assert.deepEqual(await reviewPatch({ ...proposal, confirm: async (diff: string) => {
      assert.ok(diff.includes("-" + before + "\n+" + after)); return false;
    }}), { applied: false });
    assert.equal(await readFile(target, "utf8"), before + "\n");
    await assert.rejects(reviewPatch({ ...proposal, confirm: async () => { await writeFile(target, "// Concurrent edit\n" + before + "\n"); return true; } }), /changed since preview/);
    assert.equal(await readFile(target, "utf8"), "// Concurrent edit\n" + before + "\n");
    await reviewPatch(proposal);
    assert.equal(await readFile(target, "utf8"), "// Concurrent edit\n" + after + "\n");
    await reviewPatch({ ...proposal, reverse: true });
    assert.equal(await readFile(target, "utf8"), "// Concurrent edit\n" + before + "\n");
  } finally { await rm(root, { recursive: true, force: true }); }
});
