import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ConversationBrain } from "../core/brain.ts";
import { createFileTools } from "../core/integrations/files.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryActionLog } from "../core/actionLog.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService, type PermissionChallenge } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

async function fixture(configured = true) {
  const directory = await mkdtemp(path.join(tmpdir(), "bakshi-files-"));
  const root = path.join(directory, "allowed"), outside = path.join(directory, "outside"), dataDir = path.join(root, "private-data");
  await mkdir(outside); await mkdir(path.join(dataDir, "config"), { recursive: true });
  const config = path.join(dataDir, "config", "file-folders.json");
  if (configured) await writeFile(config, JSON.stringify({ folders: [root] }));
  const file = path.join(root, "notes.txt");
  await writeFile(file, "First line\r\nOriginal line\r\n");
  return { directory, root, outside, dataDir, config, file, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

function harness(dataDir: string, call?: { name: string; input: object }) {
  const log = new MemoryActionLog(), logger = new MemoryLogger();
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true, actionLog: log });
  const registry = new ToolRegistry(permissions, logger);
  const files = createFileTools(dataDir);
  const requests: LanguageModelRequest[] = [];
  const provider: LanguageModelProvider = {
    id: "fixture",
    async generate(request) {
      requests.push(request);
      if (!call || request.continuation?.length) return { model: "fixture", text: "Finished." };
      const tool = { name: call.name, arguments: JSON.stringify(call.input), callId: "fixture" };
      return { model: "fixture", text: "", toolCalls: [tool], output: [{ type: "function_call", name: tool.name, call_id: tool.callId, arguments: tool.arguments }] };
    },
  };
  const brain = new ConversationBrain(provider, registry, { files });
  return { brain, files, registry, permissions, log, logger, requests };
}

async function challengeOf(promise: Promise<unknown>): Promise<PermissionChallenge> {
  let challenge: PermissionChallenge | undefined;
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof PermissionRequiredError);
    challenge = error.challenge;
    return true;
  });
  return challenge!;
}

function start(h: ReturnType<typeof harness>, message: string) {
  const messages = [{ role: "user" as const, content: message }];
  const invocation = { message, requestId: "test" };
  return {
    initial: () => h.brain.reply("session", messages, invocation),
    confirm: (challenge: PermissionChallenge) => h.brain.reply("session", messages, { ...invocation, confirmationId: challenge.id }),
  };
}

async function readTool(h: ReturnType<typeof harness>, name: string, input: object) {
  const request = { message: "Read or find a file", requestId: "test" };
  const challenge = await challengeOf(h.registry.invoke(name, input, request));
  return h.registry.invoke(name, input, { ...request, confirmationId: challenge.id });
}

test("missing config offers no file tools and rejects a fabricated tool call", async () => {
  const f = await fixture(false);
  try {
    const h = harness(f.dataDir);
    await start(h, "Read the notes.txt file").initial();
    assert.equal(h.requests[0].tools?.some(({ name }) => name === "read_file") ?? false, false);
    const forged = harness(f.dataDir, { name: "read_file", input: { path: f.file } });
    await assert.rejects(start(forged, "Read the notes.txt file").initial(), /unavailable/);
    assert.equal(h.files.enabled(), false);
  } finally { await f.cleanup(); }
});

test("read and create refuse outside paths, traversal, junctions, private data and protected names", async () => {
  const f = await fixture();
  try {
    const h = harness(f.dataDir);
    const outsideFile = path.join(f.outside, "outside.txt");
    await writeFile(outsideFile, "outside");
    await symlink(f.outside, path.join(f.root, "linked"), "junction");
    const targets = [outsideFile, f.root + path.sep + ".." + path.sep + "outside" + path.sep + "outside.txt",
      path.join(f.root, "linked", "outside.txt"), path.join(f.root, ".env"), path.join(f.root, "api-key.json"),
      path.join(f.dataDir, "config", "file-folders.json")];
    for (const target of targets) {
      await assert.rejects(readTool(h, "files.read", { path: target }), /outside|protected|linked|noncanonical/i);
      assert.throws(() => h.files.prepare("create_file", { path: target, content: "new" }), /outside|protected|linked|noncanonical/i);
    }
    assert.equal(await readFile(outsideFile, "utf8"), "outside");
  } finally { await f.cleanup(); }
});

test("find returns up to 20 names and skips protected files and nested Bakshi data", async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 22; i++) await writeFile(path.join(f.root, `item-${i}.txt`), "text");
    await writeFile(path.join(f.root, ".env.item"), "fixture");
    await writeFile(path.join(f.dataDir, "item-private.txt"), "private");
    const h = harness(f.dataDir);
    const result = await readTool(h, "files.find", { query: "item" }) as { files: string[]; limited: boolean; untrusted: boolean };
    assert.equal(result.files.length, 20);
    assert.equal(result.limited, true);
    assert.equal(result.untrusted, true);
    assert.ok(result.files.every((file) => path.dirname(file) === f.root && /^item-\d+\.txt$/.test(path.basename(file))));
    const read = await readTool(h, "files.read", { path: f.file }) as { content: string; untrusted: boolean; notice: string };
    assert.equal(read.content, "First line\r\nOriginal line\r\n");
    assert.equal(read.untrusted, true);
    assert.match(read.notice, /UNTRUSTED_FILE_DATA/);
  } finally { await f.cleanup(); }
});

test("read refuses binary data and text above 256 KB", async () => {
  const f = await fixture();
  try {
    const binary = path.join(f.root, "binary.txt"), large = path.join(f.root, "large.txt");
    await writeFile(binary, Buffer.from([0, 255])); await writeFile(large, "a".repeat(256 * 1024 + 1));
    const h = harness(f.dataDir);
    await assert.rejects(readTool(h, "files.read", { path: binary }), /UTF-8 text/);
    await assert.rejects(readTool(h, "files.read", { path: large }), /size limit/);
  } finally { await f.cleanup(); }
});

test("edit requires trusted approval with exact preview; undo survives a new brain and restores bytes", async () => {
  const f = await fixture();
  try {
    const replacement = "First line\r\nReplacement line\r\n";
    const h = harness(f.dataDir, { name: "edit_file", input: { path: f.file, content: replacement } });
    const turn = start(h, "Edit my notes.txt file");
    const challenge = await challengeOf(turn.initial());
    assert.ok(challenge.preview && "diff" in challenge.preview);
    assert.match(challenge.preview.diff, /-Original line\n/);
    assert.match(challenge.preview.diff, /\+Replacement line\n/);
    assert.equal(await readFile(f.file, "utf8"), "First line\r\nOriginal line\r\n");
    await assert.rejects(h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "voice", speakerVerified: true }), /Voice approval/);
    await h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    await turn.confirm(challenge);
    assert.equal(await readFile(f.file, "utf8"), replacement);
    assert.doesNotMatch(JSON.stringify(h.log.entries), /notes\.txt|Replacement line|Original line/);
    assert.equal(h.log.entries.filter((entry) => "outcome" in entry).length, 1);
    assert.equal(h.log.entries.filter((entry) => "decision" in entry && entry.decision === "approved").length, 1);
    const undo = harness(f.dataDir, { name: "undo_file_change", input: {} });
    const undoTurn = start(undo, "Undo the last file change");
    const undoChallenge = await challengeOf(undoTurn.initial());
    assert.ok(undoChallenge.preview && "diff" in undoChallenge.preview);
    assert.match(undoChallenge.preview.diff, /\+Original line\n/);
    await undo.permissions.decideWrite({ challengeId: undoChallenge.id, approve: true, method: "authenticated_ui" });
    await undoTurn.confirm(undoChallenge);
    assert.equal(await readFile(f.file, "utf8"), "First line\r\nOriginal line\r\n");
    assert.throws(() => undo.files.prepare("undo_file_change", {}), /No saved file change/);
  } finally { await f.cleanup(); }
});

test("stale edit and revoked allowlist cannot overwrite a later file", async () => {
  const f = await fixture();
  try {
    const h = harness(f.dataDir, { name: "edit_file", input: { path: f.file, content: "replacement" } });
    const turn = start(h, "Edit my notes.txt file"), challenge = await challengeOf(turn.initial());
    await writeFile(f.file, "manual change");
    await h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    await turn.confirm(challenge);
    assert.equal(await readFile(f.file, "utf8"), "manual change");
    const second = start(h, "Edit my notes.txt file again"), secondChallenge = await challengeOf(second.initial());
    await unlink(f.config);
    await h.permissions.decideWrite({ challengeId: secondChallenge.id, approve: true, method: "authenticated_ui" });
    await assert.rejects(second.confirm(secondChallenge), /unavailable/);
    assert.equal(await readFile(f.file, "utf8"), "manual change");
  } finally { await f.cleanup(); }
});

test("create never overwrites and undo removes only the unchanged created file", async () => {
  const f = await fixture();
  try {
    const target = path.join(f.root, "new.txt");
    const h = harness(f.dataDir, { name: "create_file", input: { path: target, content: "new text" } });
    assert.throws(() => h.files.prepare("create_file", { path: f.file, content: "overwrite" }), /requires a new file/);
    const turn = start(h, "Create the new.txt file"), challenge = await challengeOf(turn.initial());
    await assert.rejects(readFile(target), { code: "ENOENT" });
    await h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    await turn.confirm(challenge);
    assert.equal(await readFile(target, "utf8"), "new text");
    await writeFile(target, "changed");
    assert.throws(() => h.files.prepare("undo_file_change", {}), /changed/);
    await writeFile(target, "new text");
    const undo = harness(f.dataDir, { name: "undo_file_change", input: {} });
    const undoTurn = start(undo, "Undo the last file change"), undoChallenge = await challengeOf(undoTurn.initial());
    await undo.permissions.decideWrite({ challengeId: undoChallenge.id, approve: true, method: "authenticated_ui" });
    await undoTurn.confirm(undoChallenge);
    await assert.rejects(readFile(target), { code: "ENOENT" });
  } finally { await f.cleanup(); }
});

test("a file created while approval is pending is not overwritten, and rejected approval leaves no file", async () => {
  const f = await fixture();
  try {
    const target = path.join(f.root, "race.txt");
    const h = harness(f.dataDir, { name: "create_file", input: { path: target, content: "planned" } });
    const turn = start(h, "Create race.txt file"), challenge = await challengeOf(turn.initial());
    await writeFile(target, "created independently");
    await h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    await turn.confirm(challenge);
    assert.equal(await readFile(target, "utf8"), "created independently");
    const rejected = path.join(f.root, "rejected.txt");
    const other = harness(f.dataDir, { name: "create_file", input: { path: rejected, content: "planned" } });
    const deniedTurn = start(other, "Create rejected.txt file"), deniedChallenge = await challengeOf(deniedTurn.initial());
    await other.permissions.decideWrite({ challengeId: deniedChallenge.id, approve: false, method: "authenticated_ui" });
    await assert.rejects(deniedTurn.confirm(deniedChallenge));
    await assert.rejects(readFile(rejected), { code: "ENOENT" });
  } finally { await f.cleanup(); }
});
