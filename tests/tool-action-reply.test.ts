import assert from "node:assert/strict";
import test from "node:test";
import { ConversationBrain, type BrainToolCatalog } from "../core/brain.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService, type PermissionRisk } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const catalog: BrainToolCatalog = {
  apps: ["notepad"], projectApps: ["notepad"], projects: [{ id: "example", commands: [] }], webSearch: false, uiAction: true,
};
const fixtureActions = [
  { tool: "computer.app.open", binding: "open_computer_app", message: "Open Notepad",
    input: { appId: "notepad" }, result: { label: "Notepad", appId: "notepad", launched: true, verified: true }, human: "Opened Notepad." },
  { tool: "computer.window.focus", binding: "focus_computer_window", message: "Focus Notepad",
    input: { appId: "notepad" }, result: { label: "Notepad", appId: "notepad", focused: true }, human: "Brought Notepad to the front." },
  { tool: "computer.media.play", binding: "play_media_search", message: "Play a song on YouTube",
    input: { provider: "youtube", query: "a song" }, result: { provider: "youtube", opened: true, query: "Untrusted payload", url: "https://example.invalid" }, human: "Sent the YouTube search to your browser." },
  { tool: "computer.ui.act", binding: "act_in_app", message: "Click Bold in Notepad",
    input: { appId: "notepad", action: "click", target: "Bold", text: "" },
    result: { appId: "notepad", action: "click", element: "text not used from the result", done: "toggled", verified: true }, human: "Clicked the approved control in Notepad." },
] as const;

async function exercise(fixture: {
  tool: string; binding: string; message: string; input: object; result: unknown; deny?: boolean;
}) {
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
  const registry = new ToolRegistry(permissions, new MemoryLogger());
  let executions = 0;
  const risk: PermissionRisk = fixture.tool === "computer.workspace.inspect" ? "read"
    : fixture.tool === "computer.ui.act" ? "consequential_write" : "reversible_write";
  registry.register({
    name: fixture.tool, risk, description: "Fixture only", permissionScope: "fixture",
    async execute() { executions++; if (fixture.result instanceof Error) throw fixture.result; return fixture.result; },
  });
  const requests: LanguageModelRequest[] = [];
  const provider: LanguageModelProvider = {
    id: "fixture",
    async generate(request) {
      requests.push(request);
      if (requests.length > 1) return { model: "fixture", text: "Model explains the result." };
      const call = { callId: "action", name: fixture.binding, arguments: JSON.stringify(fixture.input) };
      return { model: "fixture", text: "", toolCalls: [call], output: [{ type: "function_call", call_id: call.callId, name: call.name, arguments: call.arguments }] };
    },
  };
  const brain = new ConversationBrain(provider, registry, {
    catalog: async () => catalog,
    uiAction: {
      async prepare(_session, { action }) {
        return { actionId: "fixture", preview: { kind: "ui_action", app: "Notepad", action, name: "Bold", role: "Button", text: "", capturedAt: new Date().toISOString() } };
      },
      discard() {},
    },
  });
  const request = { message: fixture.message, requestId: "fixture" };
  const messages = [{ role: "user" as const, content: fixture.message }];
  let challengeId = "";
  await assert.rejects(brain.reply("voice", messages, request), (error) => {
    assert.ok(error instanceof PermissionRequiredError);
    challengeId = error.challenge.id;
    return true;
  });
  assert.equal(executions, 0);
  if (risk !== "read") {
    await permissions.decideWrite({ challengeId, method: "authenticated_ui", approve: !fixture.deny });
  }
  const continued = brain.reply("voice", messages, { ...request, confirmationId: challengeId });
  if (fixture.deny) {
    await assert.rejects(continued);
    assert.equal(executions, 0);
    return { requests, reply: "" };
  }
  const reply = await continued;
  assert.equal(executions, 1);
  return { requests, reply };
}

for (const fixture of fixtureActions) {
  test(fixture.tool + " returns a grounded local reply after trusted approval with one model call", async () => {
    const { requests, reply } = await exercise(fixture);
    assert.equal(requests.length, 1);
    assert.equal(reply, fixture.human);
  });
}

test("failed, contradictory or unverified action results still go to the model; denial never executes", async () => {
  const unverified = [
    { ...fixtureActions[0], result: { ...fixtureActions[0].result, verified: false } },
    { ...fixtureActions[1], result: { ...fixtureActions[1].result, succeeded: false } },
    { ...fixtureActions[2], result: new Error("Could not launch the browser.") },
    { ...fixtureActions[3], result: { ...fixtureActions[3].result, verified: false } },
    { ...fixtureActions[3], result: { ...fixtureActions[3].result, done: "invoked", verified: true } },
  ];
  for (const fixture of unverified) {
    const { requests, reply } = await exercise(fixture);
    assert.equal(requests.length, 2);
    assert.equal(reply, "Model explains the result.");
  }
  assert.equal((await exercise({ ...fixtureActions[0], deny: true })).requests.length, 1);
});

test("read results still get a synthesis call", async () => {
  const { requests, reply } = await exercise({
    tool: "computer.workspace.inspect", binding: "inspect_ultron_workspace", message: "Inspect the Ultron source tree",
    input: { workspace: "ultron" }, result: { verified: true, label: "Fixture", text: "first entry" },
  });
  assert.equal(requests.length, 2);
  assert.equal(reply, "Model explains the result.");
});

test("a verified app launch does not prove that its requested project folder opened", async () => {
  const { requests, reply } = await exercise({
    ...fixtureActions[0], binding: "open_project_in_app", message: "Open the example project in Notepad",
    input: { appId: "notepad", projectId: "example" }, result: { ...fixtureActions[0].result, projectId: "example" },
  });
  assert.equal(requests.length, 2);
  assert.equal(reply, "Model explains the result.");
});

test("a verified type receipt replies without repeating the typed content", async () => {
  const { requests, reply } = await exercise({
    ...fixtureActions[3], message: "Type example text into the search field in Notepad",
    input: { appId: "notepad", action: "type", target: "Search", text: "example text" },
    result: { ...fixtureActions[3].result, action: "type", done: "typed" },
  });
  assert.equal(requests.length, 1);
  assert.equal(reply, "Typed into the approved field in Notepad.");
});
