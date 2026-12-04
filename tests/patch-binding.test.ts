import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ConversationBrain, type BrainToolCatalog } from "../core/brain.ts";
import type { LanguageModelProvider, LanguageModelRequest, ModelToolCall } from "../core/llm.ts";
import { ConversationMemory } from "../core/conversationMemory.ts";
import type { PermissionPreview } from "../core/permissions.ts";
import { loadConfig } from "../core/config.ts";
import { BakshiRuntime } from "../core/runtime.ts";
import { MarkdownVault } from "../core/vault.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

/** Patch previews carry a diff; screenshot previews do not. */
const diffOf = (preview?: PermissionPreview): string | undefined => preview && "diff" in preview ? preview.diff : undefined;

const proposalId = "12345678-1234-4123-8123-123456789abc";
const otherId = "12345678-1234-4123-8123-123456789abd";
const change = { project: "sample", file: "core/example.ts", edits: [{ before: "const value = 1;", after: "const value = 2;" }] };
const diff = "--- a/core/example.ts\n+++ b/core/example.ts\n@@ -1 +1 @@\n-const value = 1;\n+const value = 2;\n";
const catalog: BrainToolCatalog = { apps: [], projectApps: [], projects: [{ id: "sample", commands: ["test"] }], webSearch: false, patchToolsEnabled: true };
const patchNames = ["propose_code_change", "apply_code_change", "undo_code_change"];
const invocation = { requestId: "patch-binding", message: "Fix the bug in my code file." };
const messages = [{ role: "user" as const, content: invocation.message }];

function call(name: string, input: unknown): ModelToolCall {
  return { callId: "call-" + name, name, arguments: JSON.stringify(input) };
}

function providerWith(calls: Array<ModelToolCall | undefined>, requests: LanguageModelRequest[] = []): LanguageModelProvider {
  let index = 0;
  return {
    id: "test",
    async generate(request) {
      requests.push(request);
      const next = calls[index++];
      return next ? { model: "test", text: "", toolCalls: [next], output: [{ type: "function_call", ...next }] } : { model: "test", text: "Reviewed." };
    },
  };
}

async function harness(calls: Array<ModelToolCall | undefined> = [], selected = catalog, preview = diff) {
  const store = new MemoryPermissionGrantStore();
  await store.save({ scope: "patch-read", grantedAt: new Date().toISOString() });
  const permissions = new PermissionService(store, undefined, { enableTrustedWrites: true });
  const logger = new MemoryLogger();
  const registry = new ToolRegistry(permissions, logger);
  const executed: string[] = [];
  registry.register({ name: "dev.patch.propose", description: "Propose", risk: "read", permissionScope: "patch-read", async execute() {
    executed.push("propose"); return { proposalId, diff: preview, changedLineCount: 2, sha256: "a".repeat(64), untrusted: true, notice: "UNTRUSTED_PATCH_DATA" };
  } });
  for (const operation of ["apply", "undo"] as const) registry.register({
    name: "dev.patch." + operation, description: operation, risk: "consequential_write", permissionScope: "patch-write",
    async execute() { executed.push(operation); return { applied: true, undoId: proposalId, untrusted: true }; },
  });
  const requests: LanguageModelRequest[] = [];
  const brain = new ConversationBrain(providerWith(calls, requests), registry, { catalog: async () => selected, maxToolSteps: 8 });
  return { brain, requests, executed, permissions, logger, store };
}

test("patch tools are opt-in, intent-gated, and project ids are enums", async () => {
  for (const enabled of [false, undefined, true]) for (const message of ["What time is it?", "Fix the bug in my code file.", "Refactor the function.", `Apply proposal ${proposalId}`, `Undo patch ${proposalId}`]) {
    const h = await harness([], { ...catalog, patchToolsEnabled: enabled });
    await h.brain.reply("a", messages, { ...invocation, message });
    const tools = h.requests[0].tools ?? [];
    assert.deepEqual(tools.filter((tool) => patchNames.includes(tool.name)).map((tool) => tool.name), enabled && message !== "What time is it?" ? patchNames : []);
    const propose = tools.find((tool) => tool.name === "propose_code_change");
    if (propose) {
      assert.deepEqual((propose.parameters.properties as Record<string, { enum?: string[] }>).project.enum, ["sample"]);
      for (const [name, key] of [["apply_code_change", "proposalId"], ["undo_code_change", "undoId"]]) {
        const schema = tools.find((tool) => tool.name === name)!.parameters;
        assert.deepEqual(Object.keys(schema.properties as object), [key]);
        assert.deepEqual(schema.required, [key]);
        assert.equal(schema.additionalProperties, false);
      }
    }
  }
});

test("unoffered calls fail closed even if a provider ignores its declarations", async () => {
  const cases: Array<[BrainToolCatalog, string]> = [[{ ...catalog, patchToolsEnabled: false }, invocation.message], [catalog, "How are you?"], [{ ...catalog, projects: [] }, invocation.message]];
  for (const [selected, message] of cases) {
    const h = await harness([call("propose_code_change", change)], selected);
    await assert.rejects(h.brain.reply("a", messages, { ...invocation, message }), /unavailable/i);
    assert.deepEqual(h.executed, []);
  }
  const h = await harness([call("propose_code_change", { ...change, project: "not-approved" })]);
  await assert.rejects(h.brain.reply("a", messages, invocation), /allowlist|unavailable/i);
  assert.deepEqual(h.executed, []);
});

test("opt-in revocation is checked again between offering and executing a tool", async () => {
  const selected = { ...catalog };
  const h = await harness();
  const registry = new ToolRegistry(h.permissions, h.logger);
  registry.register({ name: "dev.patch.propose", description: "Propose", risk: "read", permissionScope: "patch-read", async execute() { assert.fail("revoked feature executed"); } });
  const brain = new ConversationBrain({ id: "test", async generate() {
    selected.patchToolsEnabled = false;
    const next = call("propose_code_change", change);
    return { model: "test", text: "", toolCalls: [next], output: [{ type: "function_call", ...next }] };
  } }, registry, { catalog: async () => selected });
  await assert.rejects(brain.reply("a", messages, invocation), /unavailable/i);
});

test("undo rejects arbitrary ids and extra source/diff fields before permission", async () => {
  for (const input of [{ undoId: proposalId }, { undoId: proposalId, diff: "spoof" }, { undoId: "../escape" }]) {
    const h = await harness([call("undo_code_change", input)]);
    await assert.rejects(h.brain.reply("a", messages, invocation), /input|id/i);
    assert.deepEqual(h.executed, []);
  }
  const h = await harness([call("undo_code_change", { undoId: proposalId })]);
  await assert.rejects(h.brain.reply("a", messages, { ...invocation, message: `Undo patch ${proposalId}` }), PermissionRequiredError);
  assert.deepEqual(h.executed, []);
});

test("read approval resumes proposing before apply can request its separate write approval", async () => {
  const h = await harness([call("propose_code_change", change), call("apply_code_change", { proposalId })]);
  await h.store.remove("patch-read");
  let readChallenge;
  try { await h.brain.reply("a", messages, invocation); }
  catch (error) { assert.ok(error instanceof PermissionRequiredError); readChallenge = error.challenge; }
  assert.ok(readChallenge);
  assert.equal(readChallenge.risk, "read");
  assert.equal(readChallenge.preview, undefined);
  assert.deepEqual(h.executed, []);
  await assert.rejects(h.brain.reply("a", messages, { ...invocation, confirmationId: readChallenge.id }), (error: unknown) => {
    assert.ok(error instanceof PermissionRequiredError);
    assert.equal(error.challenge.risk, "consequential_write");
    assert.equal(diffOf(error.challenge.preview), diff);
    assert.notEqual(error.challenge.id, readChallenge.id);
    return true;
  });
  assert.deepEqual(h.executed, ["propose"]);
});

test("apply accepts only an id returned by the server in this session", async () => {
  for (const input of [{ proposalId }, { proposalId, diff: "spoofed" }, { proposalId, contents: "spoofed" }, { proposalId: "../escape" }]) {
    const h = await harness([call("apply_code_change", input)]);
    await assert.rejects(h.brain.reply("a", messages, invocation), /proposal|input|id/i);
    assert.deepEqual(h.executed, []);
  }
  const h = await harness([call("propose_code_change", change), undefined, call("apply_code_change", { proposalId })]);
  await h.brain.reply("a", messages, invocation);
  // Another session cannot reuse the server-owned proposal, even knowing its id.
  await assert.rejects(h.brain.reply("b", messages, invocation), /proposal/i);
  assert.deepEqual(h.executed, ["propose"]);
});

test("a saved exact preview is immutable, bounded, and survives conversation snapshots", async () => {
  const h = await harness([call("propose_code_change", change), call("apply_code_change", { proposalId })]);
  let challenge;
  try { await h.brain.reply("a", messages, invocation); }
  catch (error) { assert.ok(error instanceof PermissionRequiredError); challenge = error.challenge; }
  assert.ok(challenge);
  assert.deepEqual(challenge.preview, { project: change.project, file: change.file, changedLineCount: 2, diff });
  assert.ok(Object.isFrozen(challenge.preview));
  assert.throws(() => Object.assign(challenge.preview!, { diff: "spoofed" }), TypeError);
  assert.throws(() => Object.assign(challenge, { preview: { diff: "spoofed" } }), TypeError);
  assert.equal(diffOf(h.permissions.peekChallenge(challenge.id)?.preview), diff);
  const memory = new ConversationMemory();
  memory.pending("a", { message: invocation.message, challenge });
  assert.equal(diffOf(memory.snapshot("a").pending?.preview), diff);
  assert.ok(!JSON.stringify(h.logger.records).includes("const value"));
  await assert.rejects(h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "voice", speakerVerified: true }), /Voice approval/);
  await assert.rejects(h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id }), /trusted|approval/i);
  assert.deepEqual(h.executed, ["propose"], "resubmitting from the HUD cannot approve a write");
});

test("oversized diffs, cleared sessions and forged extra fields cannot reach apply", async () => {
  const oversized = await harness([call("propose_code_change", change), call("apply_code_change", { proposalId })], catalog, diff + " ".repeat(12_001));
  await assert.rejects(oversized.brain.reply("a", messages, invocation), /preview|diff|proposal/i);
  assert.deepEqual(oversized.executed, ["propose"]);
  for (const input of [{ proposalId, diff: "spoofed" }, { proposalId, file: "core/other.ts" }, { proposalId: otherId }]) {
    const h = await harness([call("propose_code_change", change), call("apply_code_change", input)]);
    await assert.rejects(h.brain.reply("a", messages, invocation), /input|proposal/i);
    assert.deepEqual(h.executed, ["propose"]);
  }
  const h = await harness([call("propose_code_change", change), undefined, call("apply_code_change", { proposalId })]);
  await h.brain.reply("a", messages, invocation);
  h.brain.clear("a");
  await assert.rejects(h.brain.reply("a", messages, invocation), /proposal/i);
});

test("real runtime + Git proposal -> confirmation_required preview -> trusted apply -> trusted undo", async () => {
  const temporary = await mkdtemp(path.join(tmpdir(), "bakshi-patch-binding-"));
  const root = path.join(temporary, "project");
  const data = path.join(temporary, "private");
  const exec = promisify(execFile);
  try {
    await mkdir(path.join(root, "core"), { recursive: true });
    await mkdir(data);
    const file = path.join(root, change.file);
    await writeFile(file, "const value = 1;\n");
    const git = (...args: string[]) => exec("git", ["-c", "safe.directory=" + root.replaceAll("\\", "/"), "-c", "commit.gpgsign=false", "-C", root, ...args], { windowsHide: true, timeout: 60_000 }); // fixture setup only; AV can slow git init
    await git("init", "--quiet"); await git("add", ".");
    await git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet", "-m", "fixture");
    await mkdir(path.join(data, "config"));
    await writeFile(path.join(data, "config", "computer-allowlist.json"), JSON.stringify({ projects: [{ id: "sample", label: "Sample", path: root, commands: {} }] }));
    const store = new MemoryPermissionGrantStore();
    await store.save({ scope: "dev:patch:propose:sample", grantedAt: new Date().toISOString() });
    const permissions = new PermissionService(store, undefined, { enableTrustedWrites: true });
    let savedDiff = "", savedId = "";
    let stage = 0;
    const provider: LanguageModelProvider = { id: "test", async generate(request) {
      const outputs = request.continuation?.filter((item) => item.type === "function_call_output") ?? [];
      let next: ModelToolCall;
      if (stage++ === 0) next = call("propose_code_change", change);
      else if (stage === 2) {
        const result = JSON.parse(String(outputs.at(-1)?.output));
        assert.equal(result.untrusted, true);
        savedDiff = result.diff; savedId = result.proposalId;
        next = call("apply_code_change", { proposalId: savedId });
      } else if (stage === 3) return { model: "test", text: "Applied the reviewed change. Tests have not run." };
      else if (stage === 4) next = call("undo_code_change", { undoId: savedId });
      else return { model: "test", text: "Undone." };
      return { model: "test", text: "", toolCalls: [next], output: [{ type: "function_call", ...next }] };
    } };
    const config = loadConfig({ BAKSHI_DATA_DIR: data, BAKSHI_ENABLE_PATCH_TOOLS: "1", BAKSHI_LLM_PROVIDER: "disabled", BAKSHI_MEMORY_JOURNAL: "0" }, root);
    const vault = new MarkdownVault(config.vaultDir); await vault.initialize();
    const runtime = new BakshiRuntime({ config, vault, permissions, provider, logger: new MemoryLogger() });
    const pending = await runtime.execute({ message: invocation.message, sessionId: "a" });
    assert.equal(pending.status, "confirmation_required");
    if (pending.status !== "confirmation_required") assert.fail("missing write approval");
    const challenge = pending.confirmation;
    assert.equal(diffOf(challenge.preview), savedDiff);
    assert.equal(JSON.parse(JSON.stringify(pending)).confirmation.preview.diff, savedDiff, "JSON response includes the real preview");
    assert.equal(diffOf(runtime.conversation.snapshot("a").pending?.preview), savedDiff, "polling/SSE snapshot retains the preview");
    assert.ok(savedDiff.length > 0 && savedDiff.length <= 12_000);
    assert.equal(await readFile(file, "utf8"), "const value = 1;\n");
    await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    const applied = await runtime.execute({ message: invocation.message, sessionId: "a", confirmationId: challenge.id });
    assert.equal(applied.status, "ok");
    assert.equal(await readFile(file, "utf8"), "const value = 2;\n");
    const undo = { message: `Undo patch ${savedId}`, sessionId: "a" };
    const undoPending = await runtime.execute(undo);
    assert.equal(undoPending.status, "confirmation_required");
    if (undoPending.status !== "confirmation_required") assert.fail("missing undo approval");
    const undoChallenge = undoPending.confirmation;
    await permissions.decideWrite({ challengeId: undoChallenge.id, approve: true, method: "authenticated_ui" });
    assert.equal((await runtime.execute({ ...undo, confirmationId: undoChallenge.id })).status, "ok");
    assert.equal(await readFile(file, "utf8"), "const value = 1;\n");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
