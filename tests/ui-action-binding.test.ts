import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { ConversationBrain, needsUiAction, type BrainToolCatalog } from "../core/brain.ts";
import type { LanguageModelProvider, LanguageModelRequest, ModelToolCall } from "../core/llm.ts";
import { loadConfig } from "../core/config.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService, type PermissionChallenge } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";
import type { ComputerAllowlist } from "../core/integrations/allowlist.ts";
import { createUiActionShare, type UiTarget } from "../core/integrations/uiAction.ts";
import { isSafeUiActionPreview } from "../components/hud/uiActionPreviewCheck.ts";

const allowlist = {
  apps: [{ id: "vscode", label: "Visual Studio Code", path: "C:\\Code\\Code.exe", processName: "Code" }],
  projects: [], androidPackages: [],
} as unknown as ComputerAllowlist;
const catalog: BrainToolCatalog = { apps: ["vscode"], projectApps: [], projects: [], webSearch: false, uiAction: true };
const message = "Click the Run button in VS Code";
const invocation = { requestId: "ui", message };
const messages = [{ role: "user" as const, content: message }];
const click = { appId: "vscode", action: "click", target: "Run", text: "" };

function call(input: unknown): ModelToolCall {
  return { callId: "call-ui", name: "act_in_app", arguments: JSON.stringify(input) };
}

function harness(options: { selected?: BrainToolCatalog; calls?: Array<ModelToolCall | undefined> } = {}) {
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
  const registry = new ToolRegistry(permissions, new MemoryLogger());
  const found: string[] = [];
  const acted: Array<{ target: UiTarget; action: string; text: string }> = [];
  const share = createUiActionShare({
    loadAllowlist: async () => allowlist,
    find: async (_app, name) => { found.push(name); return { runtimeId: "42.1", role: "Button", name, hwnd: "77" }; },
    act: async (_app, target, action, text) => { acted.push({ target, action, text }); return { done: "invoked", verified: false }; },
  });
  registry.register(share.tool);
  const requests: LanguageModelRequest[] = [];
  let index = 0;
  const calls = options.calls ?? [call(click)];
  const provider: LanguageModelProvider = {
    id: "test",
    async generate(request) {
      requests.push(structuredClone(request));
      const next = calls[index++];
      return next ? { model: "test", text: "", toolCalls: [next], output: [{ type: "function_call", ...next }] } : { model: "test", text: "I pressed Run." };
    },
  };
  const brain = new ConversationBrain(provider, registry, { catalog: async () => options.selected ?? catalog, uiAction: share });
  return { brain, permissions, requests, found, acted };
}

async function challengeOf(promise: Promise<unknown>): Promise<PermissionChallenge> {
  try { await promise; } catch (error) {
    assert.ok(error instanceof PermissionRequiredError, String(error));
    return error.challenge;
  }
  assert.fail("expected a permission challenge");
}

test("actions are offered only when the user asks to click or type", () => {
  for (const yes of ["Click the Run button in VS Code", "press Save", "type hello into the search box", "toggle word wrap"]) assert.equal(needsUiAction(yes), true, yes);
  for (const no of ["What's on my screen?", "Read my VS Code window", "Open notepad", "Tell me about typing speed"]) assert.equal(needsUiAction(no), false, no);
});

test("strict input: allowlisted app, click or type, empty text for a click", async () => {
  for (const input of [
    { ...click, appId: "chrome" },
    { ...click, action: "drag" },
    { ...click, text: "sneaky" },
    { ...click, action: "type", text: " " },
    { ...click, extra: 1 },
    { appId: "vscode", action: "click", target: "" , text: "" },
  ]) {
    const h = harness({ calls: [call(input)] });
    await assert.rejects(h.brain.reply("a", messages, invocation), /input|allowlist/i, JSON.stringify(input));
    assert.deepEqual(h.found, []);
  }
  const off = harness({ selected: { ...catalog, uiAction: false } });
  await assert.rejects(off.brain.reply("a", messages, invocation), /unavailable/i);
});

test("the control is found first, shown, and clicked once only after Windows-dialog approval", async () => {
  const h = harness();
  const challenge = await challengeOf(h.brain.reply("a", messages, invocation));
  assert.equal(challenge.toolName, "computer.ui.act");
  assert.equal(challenge.scope, "computer:ui:click:vscode");
  assert.equal(challenge.risk, "consequential_write");
  assert.equal(challenge.approvalSummary, 'Click the button "Run" in Visual Studio Code, once.');
  assert.ok(isSafeUiActionPreview(challenge.preview));
  assert.deepEqual(h.found, ["Run"]);
  assert.deepEqual(h.acted, [], "nothing is clicked before approval");

  await h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
  assert.equal(await h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id, rememberPermission: true }), "I pressed Run.");
  assert.equal(h.acted.length, 1);
  assert.deepEqual(h.found, ["Run"], "the approved click uses the control found before approval");
  assert.match(JSON.stringify(h.requests.at(-1)), /done\\":\\"invoked/, "the model learns what really happened");
  assert.deepEqual(await h.permissions.grants(), [], "never remembered");
  await assert.rejects(h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id }));
  assert.equal(h.acted.length, 1, "a replay cannot click again");
});

test("denied, voice-approved or unapproved actions never happen", async () => {
  for (const decide of ["deny", "voice", "none"] as const) {
    const h = harness();
    const challenge = await challengeOf(h.brain.reply("a", messages, invocation));
    if (decide === "deny") await h.permissions.decideWrite({ challengeId: challenge.id, approve: false, method: "authenticated_ui" });
    if (decide === "voice") await assert.rejects(h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "voice", speakerVerified: true }));
    await assert.rejects(h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id }));
    assert.deepEqual(h.acted, [], decide);
  }
});

test("the HUD shows the action as plain text in its own card; config can turn it off", async () => {
  const component = await readFile(new URL("../components/hud/UiActionPreview.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(component, /dangerouslySetInnerHTML/);
  const consoleSource = await readFile(new URL("../components/AssistantConsole.tsx", import.meta.url), "utf8");
  assert.match(consoleSource, /pending\.scope\.startsWith\("computer:ui:"\) && pending\.risk === "consequential_write" && isSafeUiActionPreview\(pending\.preview\)/);
  const base = { kind: "ui_action", app: "VS Code", action: "click", role: "Button", name: "Run", text: "", capturedAt: new Date().toISOString() };
  assert.equal(isSafeUiActionPreview(base), true);
  for (const bad of [{ ...base, text: "x" }, { ...base, action: "type" }, { ...base, role: "<b>" }, { ...base, kind: "screen" }]) assert.equal(isSafeUiActionPreview(bad), false);
  assert.equal(loadConfig({ GEMINI_API_KEY: "k" }).uiActionEnabled, true);
  assert.equal(loadConfig({ GEMINI_API_KEY: "k", BAKSHI_ENABLE_UI_ACTIONS: "0" }).uiActionEnabled, false);
});
