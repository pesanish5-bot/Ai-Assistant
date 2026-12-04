import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createPatchTools } from "../core/integrations/patches.ts";
import type { ComputerAllowlist } from "../core/integrations/allowlist.ts";
import { loadConfig } from "../core/config.ts";
import { BakshiRuntime } from "../core/runtime.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService } from "../core/permissions.ts";
import { formatNativeWriteApproval } from "../core/nativeWritePrompt.ts";
import { ToolRegistry } from "../core/tools.ts";

const exec = promisify(execFile);
const context = { requestId: "patch-test", logger: new MemoryLogger() };
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const input = { project: "sample", file: "core/example.ts", edits: [{ before: "const value = 1;", after: "const value = 2;" }] };

async function fixture(eol = "\n", bom = false) {
  const temporary = await mkdtemp(path.join(tmpdir(), "bakshi-patches-"));
  const root = path.join(temporary, "project with spaces");
  const dataDir = path.join(temporary, "private-data");
  await mkdir(path.join(root, "core"), { recursive: true });
  await mkdir(dataDir);
  const original = Buffer.from((bom ? "\uFEFF" : "") + ["// line 1", "// line 2", "// line 3", "// line 4", "const value = 1;", "// line 6", "// line 7", "// line 8", "// line 9", ""].join(eol));
  await writeFile(path.join(root, input.file), original);
  const git = (...args: string[]) => exec("git", ["-c", "safe.directory=" + root.replaceAll("\\", "/"), "-c", "commit.gpgsign=false", "-C", root, ...args], { windowsHide: true, timeout: 60_000 }); // fixture setup only; AV can slow git init
  await git("init", "--quiet");
  await git("add", ".");
  await git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet", "-m", "fixture");
  const allowlist: ComputerAllowlist = { apps: [], mediaProviders: [], androidPackages: [], projects: [{ id: "sample", label: "Sample", path: root, commands: { test: ["node", "--test"] } }] };
  let now = 1_000;
  const tools = createPatchTools(dataDir, { loadAllowlist: async () => allowlist, clock: () => now });
  return { temporary, root, dataDir, original, git, tools, allowlist, advance: (ms: number) => { now += ms; }, cleanup: () => rm(temporary, { recursive: true, force: true }) };
}

for (const [label, eol, bom] of [["LF", "\n", false], ["CRLF+BOM", "\r\n", true]] as const) {
  test(`propose/apply/persistent undo preserves exact ${label} bytes`, async () => {
    const f = await fixture(eol, bom);
    try {
      const proposal = await f.tools.propose.execute(input, context);
      assert.equal(proposal.sha256, sha(f.original));
      assert.match(proposal.diff, /@@ -2,7 \+2,7 @@/);
      assert.match(proposal.diff, /-const value = 1;\n\+const value = 2;/);
      assert.equal(proposal.changedLineCount, 2);
      assert.deepEqual(await readFile(path.join(f.root, input.file)), f.original, "proposing is read-only");
      const applied = await f.tools.apply.execute({ proposalId: proposal.proposalId }, context);
      const changed = await readFile(path.join(f.root, input.file));
      assert.equal(applied.sha256, sha(changed));
      assert.deepEqual(changed, Buffer.from(f.original.toString().replace("const value = 1;", "const value = 2;")));
      assert.deepEqual(await readFile(path.join(f.dataDir, "patches", applied.undoId, "original.bin")), f.original);
      const restarted = createPatchTools(f.dataDir, { loadAllowlist: async () => f.allowlist });
      const undone = await restarted.undo.execute({ undoId: applied.undoId }, context);
      assert.equal(undone.undone, true);
      assert.deepEqual(await readFile(path.join(f.root, input.file)), f.original);
      await assert.rejects(restarted.undo.execute({ undoId: applied.undoId }, context), /already undone/i);
    } finally { await f.cleanup(); }
  });
}

test("zero/ambiguous matches, overlap, no-op and excessive edits are refused", async () => {
  const f = await fixture();
  try {
    for (const edits of [
      [{ before: "missing", after: "x" }],
      [{ before: "const value = 1;", after: "const value = 1;" }],
      Array.from({ length: 9 }, () => input.edits[0]),
      [{ before: "// line 4\nconst value = 1;", after: "x" }, input.edits[0]],
      [{ before: "", after: "x" }],
      [{ before: "const value = 1;", after: Array.from({ length: 41 }, () => "x").join("\n") }],
      [{ before: "const value = 1;", after: "x\u0000" }],
      [{ before: "const value = 1;", after: "one\u2028two\u2029three" }],
    ]) await assert.rejects(f.tools.propose.execute({ ...input, edits }, context));
    await writeFile(path.join(f.root, input.file), "const value = 1;\nconst value = 1;\n");
    await assert.rejects(f.tools.propose.execute(input, context), /exactly once/i);
  } finally { await f.cleanup(); }
});

test("ineligible, untracked, ignored, binary, large and noncanonical paths fail closed", async () => {
  const f = await fixture();
  try {
    await mkdir(path.join(f.root, "scripts"));
    const cases = ["core/untracked.ts", "core/ignored.ts", "package.json", ".env.local", "scripts/x.ps1", "core/binary.ts", "core/large.ts", "core/nonutf8.ts"];
    for (const file of cases) await writeFile(path.join(f.root, file), "const value = 1;\n");
    await writeFile(path.join(f.root, ".gitignore"), "core/ignored.ts\n");
    await f.git("add", "package.json", ".env.local", "scripts/x.ps1", "core/binary.ts", "core/large.ts", "core/nonutf8.ts");
    await f.git("add", "-f", "core/ignored.ts");
    await writeFile(path.join(f.root, "core/binary.ts"), Buffer.from([65, 0, 66]));
    await writeFile(path.join(f.root, "core/nonutf8.ts"), Buffer.from([0xff, 0xfe, 0xfd]));
    await writeFile(path.join(f.root, "core/large.ts"), "x".repeat(256 * 1024 + 1));
    for (const file of [...cases, "core/../core/example.ts", path.join(f.root, input.file), "core\\example.ts", "core/.hidden.ts", "core/example.ts:stream"]) {
      await assert.rejects(f.tools.propose.execute({ ...input, file }, context));
    }
    assert.deepEqual(await readFile(path.join(f.root, input.file)), f.original);
  } finally { await f.cleanup(); }
});

test("stale preview, expiration, allowlist revocation and proposal capacity are enforced", async () => {
  const f = await fixture();
  try {
    const stale = await f.tools.propose.execute(input, context);
    await writeFile(path.join(f.root, input.file), "manual edit\n");
    await assert.rejects(f.tools.apply.execute({ proposalId: stale.proposalId }, context), /stale/i);
    assert.equal(await readFile(path.join(f.root, input.file), "utf8"), "manual edit\n");
    await writeFile(path.join(f.root, input.file), f.original);
    const expired = await f.tools.propose.execute(input, context);
    f.advance(15 * 60_000);
    await assert.rejects(f.tools.apply.execute({ proposalId: expired.proposalId }, context), /expired|unknown/i);
    const revoked = await f.tools.propose.execute(input, context);
    f.allowlist.projects = [];
    await assert.rejects(f.tools.apply.execute({ proposalId: revoked.proposalId }, context));
    f.allowlist.projects = [{ id: "sample", label: "Sample", path: f.root, commands: {} }];
    const bounded = createPatchTools(f.dataDir, { loadAllowlist: async () => f.allowlist });
    for (let i = 0; i < 20; i++) await bounded.propose.execute(input, context);
    await assert.rejects(bounded.propose.execute(input, context), /20|capacity/i);
  } finally { await f.cleanup(); }
});

test("undo refuses later manual changes and apply cannot be replayed concurrently", async () => {
  const f = await fixture();
  try {
    const proposal = await f.tools.propose.execute(input, context);
    const attempts = await Promise.allSettled([f.tools.apply.execute({ proposalId: proposal.proposalId }, context), f.tools.apply.execute({ proposalId: proposal.proposalId }, context)]);
    assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 1);
    await writeFile(path.join(f.root, input.file), "later edit\n");
    await assert.rejects(f.tools.undo.execute({ undoId: proposal.proposalId }, context), /changed|digest/i);
    assert.equal(await readFile(path.join(f.root, input.file), "utf8"), "later edit\n");
  } finally { await f.cleanup(); }
});

test("symlink or junction paths are refused when Windows permits their creation", async (t) => {
  const f = await fixture();
  try {
    const outside = path.join(f.temporary, "outside");
    await mkdir(outside); await writeFile(path.join(outside, "example.ts"), f.original);
    try { await symlink(outside, path.join(f.root, "core", "linked"), process.platform === "win32" ? "junction" : "dir"); }
    catch (error) {
      if (["EPERM", "EACCES", "ENOTSUP", "ENOSYS", "EINVAL", ...(process.platform === "win32" ? ["EISDIR"] : [])].includes((error as NodeJS.ErrnoException).code ?? "")) {
        t.skip("OS/filesystem refused link creation (exFAT does not support junctions)"); return;
      }
      throw error;
    }
    await assert.rejects(f.tools.propose.execute({ ...input, file: "core/linked/example.ts" }, context), /link/i);
  } finally { await f.cleanup(); }
});

test("real permissions require trusted UI approval, bind the proposal, and never log source", async () => {
  const f = await fixture();
  try {
    assert.deepEqual([f.tools.propose.risk, f.tools.apply.risk, f.tools.undo.risk], ["read", "consequential_write", "consequential_write"]);
    const proposal = await f.tools.propose.execute(input, context);
    const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
    const logger = new MemoryLogger(); const registry = new ToolRegistry(permissions, logger);
    registry.register(f.tools.apply); registry.register(f.tools.undo);
    const invocation = { requestId: "apply-test", message: "Apply the reviewed change" };
    let challenge: PermissionRequiredError | undefined;
    try { await registry.invoke("dev.patch.apply", { proposalId: proposal.proposalId }, invocation); }
    catch (error) { assert.ok(error instanceof PermissionRequiredError); challenge = error; }
    assert.ok(challenge);
    assert.deepEqual(await readFile(path.join(f.root, input.file)), f.original);
    assert.deepEqual(await readdir(f.dataDir), []);
    assert.ok(formatNativeWriteApproval(challenge.challenge), "summary must fit the existing trusted prompt");
    await assert.rejects(permissions.decideWrite({ challengeId: challenge.challenge.id, approve: true, method: "voice", speakerVerified: true }), /Voice approval/);
    await permissions.decideWrite({ challengeId: challenge.challenge.id, approve: true, method: "authenticated_ui" });
    await registry.invoke("dev.patch.apply", { proposalId: proposal.proposalId }, { ...invocation, confirmationId: challenge.challenge.id });
    assert.ok(!JSON.stringify(logger.records).includes("const value"));
  } finally { await f.cleanup(); }
});

test("runtime registers patch tools only for the exact opt-in setting", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "bakshi-patch-config-"));
  try {
    for (const setting of [undefined, "0", "true", "1"]) {
      const config = loadConfig({ BAKSHI_DATA_DIR: directory, BAKSHI_LLM_PROVIDER: "disabled", BAKSHI_ENABLE_PATCH_TOOLS: setting, BAKSHI_MEMORY_JOURNAL: "0" }, directory);
      const runtime = new BakshiRuntime({ config, logger: new MemoryLogger(), permissions: new PermissionService(new MemoryPermissionGrantStore()) });
      assert.deepEqual(runtime.tools.list().filter((tool) => tool.name.startsWith("dev.patch.")).map((tool) => tool.name).sort(), setting === "1" ? ["dev.patch.apply", "dev.patch.propose", "dev.patch.undo"] : []);
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("multiple edits and deletions preserve final-newline policy without modifying Git's index", async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.root, input.file), "one\n\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten");
    const indexBefore = (await f.git("diff", "--cached", "--raw")).stdout;
    const proposal = await f.tools.propose.execute({ ...input, edits: [{ before: "\n", after: "" }, { before: "nine\nten", after: "NINE" }] }, context);
    await f.tools.apply.execute({ proposalId: proposal.proposalId }, context);
    assert.equal(await readFile(path.join(f.root, input.file), "utf8"), "one\nthree\nfour\nfive\nsix\nseven\neight\nNINE");
    assert.match(proposal.diff, /No newline at end of file/);
    assert.equal((await f.git("diff", "--cached", "--raw")).stdout, indexBefore);
    await f.tools.undo.execute({ undoId: proposal.proposalId }, context);
    assert.equal(await readFile(path.join(f.root, input.file), "utf8"), "one\n\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten");
  } finally { await f.cleanup(); }
});

test("backups cannot be written into the repository and corrupted backups cannot overwrite source", async () => {
  const f = await fixture();
  try {
    const unsafe = createPatchTools(path.join(f.root, ".bakshi"), { loadAllowlist: async () => f.allowlist });
    const proposal = await unsafe.propose.execute(input, context);
    await assert.rejects(unsafe.apply.execute({ proposalId: proposal.proposalId }, context), /outside.*repository/i);
    assert.deepEqual(await readFile(path.join(f.root, input.file)), f.original);
    const safe = await f.tools.propose.execute(input, context);
    const applied = await f.tools.apply.execute({ proposalId: safe.proposalId }, context);
    const changed = await readFile(path.join(f.root, input.file));
    await writeFile(path.join(f.dataDir, "patches", applied.undoId, "original.bin"), "corrupt");
    await assert.rejects(f.tools.undo.execute({ undoId: applied.undoId }, context), /backup digest mismatch/i);
    assert.deepEqual(await readFile(path.join(f.root, input.file)), changed);
  } finally { await f.cleanup(); }
});

test("diffs accurately represent the UTF-8 byte-order mark at the first line and an empty body", async () => {
  const f = await fixture("\n", true);
  try {
    await writeFile(path.join(f.root, input.file), "\uFEFFone\ntwo\n");
    const proposal = await f.tools.propose.execute({ ...input, edits: [{ before: "one", after: "ONE" }] }, context);
    assert.ok(proposal.diff.includes("-\uFEFFone\n+\uFEFFONE\n"), "A first-line diff must retain the actual BOM bytes on both sides");
    const empty = await f.tools.propose.execute({ ...input, edits: [{ before: "one\ntwo", after: "" }] }, context);
    assert.ok(empty.diff.includes("+\uFEFF\n\\ No newline at end of file"));
    await f.tools.apply.execute({ proposalId: empty.proposalId }, context);
    assert.deepEqual(await readFile(path.join(f.root, input.file)), Buffer.from("\uFEFF"));
    await f.tools.undo.execute({ undoId: empty.proposalId }, context);
    assert.deepEqual(await readFile(path.join(f.root, input.file)), Buffer.from("\uFEFFone\ntwo\n"));
  } finally { await f.cleanup(); }
});
