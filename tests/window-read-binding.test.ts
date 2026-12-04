import assert from "node:assert/strict";
import test from "node:test";
import { ConversationBrain, needsWindowRead, type BrainToolCatalog } from "../core/brain.ts";
import type { LanguageModelProvider, LanguageModelRequest, ModelToolCall } from "../core/llm.ts";
import { loadConfig } from "../core/config.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService, type PermissionChallenge } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";
import type { ComputerAllowlist } from "../core/integrations/allowlist.ts";
import { createWindowTextShare, type WindowTextSnapshot } from "../core/integrations/windowText.ts";

const allowlist: ComputerAllowlist = {
  apps: [{ id: "vscode", label: "Visual Studio Code", path: "C:\\Code\\Code.exe", processName: "Code" }],
  projects: [],
  androidPackages: [],
} as unknown as ComputerAllowlist;
const catalog: BrainToolCatalog = { apps: ["vscode"], projectApps: [], projects: [], webSearch: false, windowRead: true };
const message = "Read the error in my VS Code window";
const invocation = { requestId: "window", message };
const messages = [{ role: "user" as const, content: message }];
const snapshot = (text: string): WindowTextSnapshot => ({
  appId: "vscode", label: "Visual Studio Code", windowTitle: "index.ts", elements: [{ role: "Text", text }], truncated: false, characters: text.length,
});

function call(input: unknown): ModelToolCall {
  return { callId: "call-window", name: "read_app_window", arguments: JSON.stringify(input) };
}

function harness(options: { selected?: BrainToolCatalog; calls?: Array<ModelToolCall | undefined> } = {}) {
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
  const registry = new ToolRegistry(permissions, new MemoryLogger());
  const reads: string[] = [];
  let version = 0;
  const share = createWindowTextShare({
    loadAllowlist: async () => allowlist,
    read: async (app) => { reads.push(app.id); version++; return snapshot(`Error TS2304 (read ${version})`); },
  });
  registry.register(share.tool);
  const requests: LanguageModelRequest[] = [];
  let index = 0;
  const calls = options.calls ?? [call({ appId: "vscode" })];
  const provider: LanguageModelProvider = {
    id: "test",
    async generate(request) {
      requests.push(structuredClone(request));
      const next = calls[index++];
      return next ? { model: "test", text: "", toolCalls: [next], output: [{ type: "function_call", ...next }] } : { model: "test", text: "It is a missing name." };
    },
  };
  const brain = new ConversationBrain(provider, registry, { catalog: async () => options.selected ?? catalog, windowText: share });
  return { brain, permissions, requests, reads };
}

async function challengeOf(promise: Promise<unknown>): Promise<PermissionChallenge> {
  try { await promise; } catch (error) {
    assert.ok(error instanceof PermissionRequiredError, String(error));
    return error.challenge;
  }
  assert.fail("expected a permission challenge");
}

test("window read is offered only for the user's own request about an app window", () => {
  for (const yes of ["Read the error in my VS Code window", "What does Notepad say?", "check the terminal", "summarize what's in my editor"]) {
    assert.equal(needsWindowRead(yes), true, yes);
  }
  for (const no of ["What time is it?", "Open notepad", "Tell me a story", "Read me a poem"]) assert.equal(needsWindowRead(no), false, no);
});

test("only allowlisted app ids, and only when the feature is on", async () => {
  const off = harness({ selected: { ...catalog, windowRead: false } });
  await assert.rejects(off.brain.reply("a", messages, invocation), /unavailable/i);
  assert.deepEqual(off.reads, []);
  const h = harness({ calls: [call({ appId: "chrome" })] });
  await assert.rejects(h.brain.reply("a", messages, invocation), /allowlist/i);
  assert.deepEqual(h.reads, []);
  const extra = harness({ calls: [call({ appId: "vscode", text: "spoofed" })] });
  await assert.rejects(extra.brain.reply("a", messages, invocation), /input/i);
  const schema = (await (async () => { const s = harness(); await s.brain.reply("a", messages, invocation).catch(() => undefined); return s.requests[0].tools!.find((tool) => tool.name === "read_app_window")!.parameters; })());
  assert.deepEqual((schema.properties as Record<string, { enum?: string[] }>).appId.enum, ["vscode"]);
});

test("text is read once, previewed, sent only after Windows-dialog approval, and never remembered", async () => {
  const h = harness();
  const challenge = await challengeOf(h.brain.reply("a", messages, invocation));
  assert.equal(challenge.toolName, "computer.window.read");
  assert.equal(challenge.scope, "computer:window:read:vscode");
  assert.equal(challenge.risk, "consequential_write");
  const preview = challenge.preview;
  assert.ok(preview && "kind" in preview && preview.kind === "window_text");
  assert.equal(preview.text, "Visual Studio Code — index.ts\nText: Error TS2304 (read 1)");
  assert.equal(JSON.stringify(h.requests).includes("TS2304"), false, "nothing reached the model before approval");

  await h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
  assert.equal(await h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id, rememberPermission: true }), "It is a missing name.");
  assert.deepEqual(h.reads, ["vscode"], "no second read on approval");
  const sent = JSON.stringify(h.requests.at(-1));
  assert.match(sent, /Error TS2304 \(read 1\)/, "the approved text is what the model gets");
  assert.match(sent, /UNTRUSTED_WINDOW_TEXT/);
  assert.deepEqual(await h.permissions.grants(), []);
});

test("denied or unapproved window text is never sent", async () => {
  const denied = harness();
  const first = await challengeOf(denied.brain.reply("a", messages, invocation));
  await denied.permissions.decideWrite({ challengeId: first.id, approve: false, method: "authenticated_ui" });
  await assert.rejects(denied.brain.reply("a", messages, { ...invocation, confirmationId: first.id }));
  assert.equal(JSON.stringify(denied.requests).includes("TS2304"), false);

  const unapproved = harness();
  const second = await challengeOf(unapproved.brain.reply("a", messages, invocation));
  await assert.rejects(unapproved.brain.reply("a", messages, { ...invocation, confirmationId: second.id }));
  assert.equal(JSON.stringify(unapproved.requests).includes("TS2304"), false);
});

test("the HUD shows the window text as plain text, only in its own approval card", async () => {
  const { isSafeWindowTextPreview } = await import("../components/hud/windowTextPreviewCheck.ts");
  const good = { kind: "window_text", app: "Visual Studio Code", text: "Text: Error", capturedAt: new Date().toISOString() };
  assert.equal(isSafeWindowTextPreview(good), true);
  for (const bad of [{ ...good, kind: "screen" }, { ...good, text: "" }, { ...good, text: "x".repeat(14_001) }, { ...good, capturedAt: "nope" }, { ...good, app: 5 }, null, []]) {
    assert.equal(isSafeWindowTextPreview(bad), false);
  }
  const { readFile } = await import("node:fs/promises");
  const component = await readFile(new URL("../components/hud/WindowTextPreview.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(component, /dangerouslySetInnerHTML/);
  assert.match(component, /<pre[^>]*>\{preview\.text\}<\/pre>/);
  const consoleSource = await readFile(new URL("../components/AssistantConsole.tsx", import.meta.url), "utf8");
  assert.match(consoleSource, /pending\.scope\.startsWith\("computer:window:read:"\) && pending\.risk === "consequential_write" && isSafeWindowTextPreview\(pending\.preview\)/);
});

test("window reading is on by default with a brain and BAKSHI_ENABLE_WINDOW_READ=0 turns it off", () => {
  assert.equal(loadConfig({ GEMINI_API_KEY: "k" }).windowReadEnabled, true);
  assert.equal(loadConfig({ GEMINI_API_KEY: "k", BAKSHI_ENABLE_WINDOW_READ: "0" }).windowReadEnabled, false);
  assert.equal(loadConfig({ BAKSHI_LLM_PROVIDER: "disabled" }).windowReadEnabled, false);
});
