import assert from "node:assert/strict";
import test from "node:test";
import { ConversationBrain, needsScreenLook, type BrainToolCatalog } from "../core/brain.ts";
import type { LanguageModelProvider, LanguageModelRequest, ModelToolCall } from "../core/llm.ts";
import { loadConfig } from "../core/config.ts";
import { MemoryLogger } from "../core/observability.ts";
import {
  MemoryPermissionGrantStore,
  PermissionConfirmationError,
  PermissionRequiredError,
  PermissionService,
  type PermissionChallenge,
} from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";
import {
  captureScreenJpeg, createScreenShare, prewarmScreenCapture, SCREEN_HELPER_SOURCE, screenHelperArgs, type ScreenCapture,
} from "../core/integrations/vision.ts";

const JPEG = (label: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(label), Buffer.from([0xff, 0xd9])]);
const capture: ScreenCapture = { jpeg: JPEG("full-screen"), thumbnail: JPEG("thumb"), width: 1600, height: 900 };
const catalog: BrainToolCatalog = { apps: [], projectApps: [], projects: [], webSearch: false, screenShare: true };
const message = "What does the error on my screen mean?";
const invocation = { requestId: "screen", message };
const messages = [{ role: "user" as const, content: message }];

function call(input: unknown): ModelToolCall {
  return { callId: "call-screen", name: "look_at_screen", arguments: JSON.stringify(input) };
}

function provider(calls: Array<ModelToolCall | undefined>, requests: LanguageModelRequest[]): LanguageModelProvider {
  let index = 0;
  return {
    id: "test",
    async generate(request) {
      requests.push(structuredClone(request));
      const next = calls[index++];
      return next ? { model: "test", text: "", toolCalls: [next], output: [{ type: "function_call", ...next }] } : { model: "test", text: "It says the build failed." };
    },
  };
}

function screenShare(options: { now?: () => number; result?: ScreenCapture } = {}) {
  const captured: number[] = [];
  const described: Array<{ jpeg: Buffer; question: string }> = [];
  const share = createScreenShare({
    capture: async () => { captured.push(1); return options.result ?? capture; },
    describe: async (jpeg, question) => { described.push({ jpeg, question }); return "A terminal shows: Build failed (exit 1)."; },
    ...(options.now ? { now: options.now } : {}),
  });
  return { share, captured, described };
}

function harness(selected = catalog, calls: Array<ModelToolCall | undefined> = [call({ question: "What does the error mean?" })]) {
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
  const logger = new MemoryLogger();
  const registry = new ToolRegistry(permissions, logger);
  const screen = screenShare();
  registry.register(screen.share.tool);
  const requests: LanguageModelRequest[] = [];
  const brain = new ConversationBrain(provider(calls, requests), registry, {
    catalog: async () => selected,
    screen: screen.share,
  });
  return { ...screen, brain, permissions, logger, requests };
}

async function challengeOf(promise: Promise<unknown>): Promise<PermissionChallenge> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof PermissionRequiredError, String(error));
    return error.challenge;
  }
  assert.fail("expected a permission challenge");
}

test("screen look is offered only for the user's own request about their screen", () => {
  for (const yes of [
    "What's on my screen?",
    "What does the error on my screen mean?",
    "Look at my screen and tell me what this says",
    "can you see my screen",
    "read the message on my display",
    "take a screenshot and explain it",
    "can you see that Claude is working right now?",
    "Watch my screen and tell me when it is done",
    "क्या तुम मेरी स्क्रीन देख सकते हो?",
    "তুমি কি আমার স্ক্রিন দেখতে পারো?",
  ]) assert.equal(needsScreenLook(yes), true, yes);
  for (const no of [
    "Give me screen time tips",
    "What is a screen reader?",
    "Open notepad",
    "What time is it?",
    "Is a bigger monitor worth it?",
  ]) assert.equal(needsScreenLook(no), false, no);
});

test("a Hindi device question reaches the model with look_at_screen and the local date", async () => {
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
  const registry = new ToolRegistry(permissions, new MemoryLogger());
  const screen = screenShare();
  registry.register(screen.share.tool);
  const requests: LanguageModelRequest[] = [];
  const brain = new ConversationBrain(provider([undefined], requests), registry, {
    catalog: async () => catalog, screen: screen.share,
    timezone: "Asia/Kolkata", now: () => new Date("2026-12-05T06:04:07.000Z"),
  });
  const hindi = "मेरे DEVICE पे क्या चल रहा है?";
  await brain.reply("hi", [{ role: "user", content: hindi }], { requestId: "hindi", message: hindi });
  assert.deepEqual(requests[0]?.tools?.map((tool) => tool.name), ["look_at_screen"]);
  assert.match(String(requests[0]?.system), /Current local date and time: Saturday, 5 December 2026, 11:34/);
});

test("Hindi, Hinglish and Bengali screen questions offer the screen look", () => {
  for (const yes of [
    "मेरे DEVICE पे क्या चल रहा है?",
    "मेरी स्क्रीन पे क्या है?",
    "स्क्रीन में क्या दिख रहा है",
    "computer पर क्या खुला है?",
    "screen pe kya hai",
    "mere pc pe kya chal raha hai",
    "আমার স্ক্রিনে কী আছে?",
    "ল্যাপটপে কী চলছে?",
  ]) assert.equal(needsScreenLook(yes), true, yes);
  for (const no of [
    "अभी क्या टाइम है?",
    "मेरा फोन कहाँ है?",
    "screen protector kitne ka hai",
    "pc kharidna hai",
  ]) assert.equal(needsScreenLook(no), false, no);
});

test("screen look is not offered when it is switched off, and fails closed if called anyway", async () => {
  for (const selected of [{ ...catalog, screenShare: false }, { ...catalog, screenShare: undefined }]) {
    const h = harness(selected);
    await assert.rejects(h.brain.reply("a", messages, invocation), /unavailable/i);
    assert.equal((h.requests[0].tools ?? []).some((tool) => tool.name === "look_at_screen"), false);
    assert.deepEqual(h.captured, []);
  }
  const h = harness();
  await assert.rejects(h.brain.reply("a", messages, { ...invocation, message: "Open notepad" }), /unavailable/i);
  assert.deepEqual(h.captured, []);
});

test("the model can only pass a question; capture ids and image data come from the server", async () => {
  const h = harness();
  await h.brain.reply("a", messages, invocation).catch(() => undefined);
  const schema = h.requests[0].tools!.find((tool) => tool.name === "look_at_screen")!.parameters;
  assert.deepEqual(Object.keys(schema.properties as object), ["question"]);
  assert.equal(schema.additionalProperties, false);
  for (const input of [{ question: "x", captureId: "12345678-1234-4123-8123-123456789abc" }, { question: "" }, {}]) {
    const bad = harness(catalog, [call(input)]);
    await assert.rejects(bad.brain.reply("a", messages, invocation), /input/i);
    assert.deepEqual(bad.captured, []);
  }
});

test("asking captures once locally and asks for trusted approval with the exact preview", async () => {
  const h = harness();
  const challenge = await challengeOf(h.brain.reply("a", messages, invocation));
  assert.equal(challenge.toolName, "computer.screen.look");
  assert.equal(challenge.scope, "computer:screen:share");
  assert.equal(challenge.risk, "consequential_write");
  assert.match(challenge.approvalSummary ?? "", /Google Gemini/);
  assert.match(challenge.approvalSummary ?? "", /What does the error mean\?/);
  const preview = challenge.preview;
  assert.ok(preview && "kind" in preview && preview.kind === "screen");
  assert.equal(preview.imageDataUrl, "data:image/jpeg;base64," + capture.thumbnail.toString("base64"));
  assert.deepEqual([preview.width, preview.height], [1600, 900]);
  assert.ok(Number.isFinite(Date.parse(preview.capturedAt)));
  assert.equal(h.captured.length, 1);
  assert.deepEqual(h.described, [], "nothing leaves the PC before approval");
  assert.ok(!JSON.stringify(h.logger.records).includes(capture.thumbnail.toString("base64")));
});

test("after Windows-dialog approval the same image is sent once, and only text comes back", async () => {
  const h = harness();
  const challenge = await challengeOf(h.brain.reply("a", messages, invocation));
  await h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
  const reply = await h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id, rememberPermission: true });
  assert.equal(reply, "It says the build failed.");
  assert.equal(h.captured.length, 1, "no second capture on approval");
  assert.equal(h.described.length, 1);
  assert.ok(h.described[0].jpeg.equals(capture.jpeg), "the approved image is the one sent");
  assert.equal(h.described[0].question, "What does the error mean?");
  const sentToModel = JSON.stringify(h.requests.at(-1));
  assert.match(sentToModel, /Build failed \(exit 1\)/);
  assert.match(sentToModel, /UNTRUSTED_SCREEN/);
  assert.ok(!sentToModel.includes(capture.jpeg.toString("base64")) && !sentToModel.includes(capture.thumbnail.toString("base64")));
  assert.deepEqual(await h.permissions.grants(), [], "approval is never remembered");
  // The capture is single use: a replay of the same approval cannot resend it.
  await assert.rejects(h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id }));
  assert.equal(h.described.length, 1);
});

test("denied, voice-approved or unapproved screenshots are never sent", async () => {
  {
    const h = harness();
    const challenge = await challengeOf(h.brain.reply("a", messages, invocation));
    await h.permissions.decideWrite({ challengeId: challenge.id, approve: false, method: "authenticated_ui" });
    await assert.rejects(h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id }));
    assert.deepEqual(h.described, []);
  }
  {
    const h = harness();
    const challenge = await challengeOf(h.brain.reply("a", messages, invocation));
    await assert.rejects(h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "voice", speakerVerified: true }), PermissionConfirmationError);
    await assert.rejects(h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id }));
    assert.deepEqual(h.described, []);
  }
  {
    const h = harness();
    const challenge = await challengeOf(h.brain.reply("a", messages, invocation));
    await assert.rejects(h.brain.reply("a", messages, { ...invocation, confirmationId: challenge.id }));
    assert.deepEqual(h.described, []);
  }
});

test("captures expire, are single use, bounded and validated", async () => {
  let now = 1_000_000;
  const { share, described } = screenShare({ now: () => now });
  const first = await share.prepare("a");
  const context = { requestId: "r", message };
  const run = (captureId: string) => share.tool.execute({ captureId, question: "What is this?" }, context as never);
  now += 5 * 60_000 + 1;
  await assert.rejects(run(first.captureId), /expired or was already used/i);
  const second = await share.prepare("a");
  const result = await run(second.captureId);
  assert.equal(result.untrusted, true);
  assert.equal(result.description, "A terminal shows: Build failed (exit 1).");
  assert.ok(!JSON.stringify(result).includes(capture.jpeg.toString("base64")));
  await assert.rejects(run(second.captureId), /expired or was already used/i);
  const third = await share.prepare("a");
  share.discard(third.captureId);
  await assert.rejects(run(third.captureId), /expired or was already used/i);
  assert.equal(described.length, 1);
  // A newer capture for the same session replaces the older one.
  const older = await share.prepare("b");
  await share.prepare("b");
  await assert.rejects(run(older.captureId), /expired or was already used/i);

  for (const bad of [
    { ...capture, jpeg: Buffer.from("not a jpeg") },
    { ...capture, thumbnail: Buffer.from("<svg/>") },
    { ...capture, thumbnail: Buffer.concat([JPEG("x"), Buffer.alloc(150_001)]) },
    { ...capture, jpeg: Buffer.concat([JPEG("x"), Buffer.alloc(4 * 1024 * 1024)]) },
    { ...capture, width: 0 },
    { ...capture, height: 9000 },
  ]) {
    const h = screenShare({ result: bad });
    await assert.rejects(h.share.prepare("a"), /screenshot/i);
  }
});

test("the capture hides only Bakshi's own windows and always restores them", () => {
  // Live 2026-11-28: the approved screenshot showed Bakshi's HUD, which was in front.
  const source = SCREEN_HELPER_SOURCE;
  assert.match(source, /msedge/i, "only Edge-owned windows");
  assert.match(source, /ShowWindow\(hwnd, 6\)/, "minimizes them");
  assert.match(source, /finally\s*\{[\s\S]*ShowWindow\(hwnd, 9\)/, "restores them even when capture fails");
  assert.match(source, /Screen\.FromHandle\(GetForegroundWindow\(\)\)/, "captures the monitor the user is working on");
  assert.ok(source.indexOf("ShowWindow(hwnd, 6)") < source.indexOf("CopyFromScreen"), "hide before capture");
  assert.doesNotMatch(source, /SendKeys|SendInput|mouse_event|SetCursorPos|keybd_event|Process\.Start|WebClient|HttpClient|Socket/i,
    "no input is synthesised and nothing else is started or sent");
  const args = screenHelperArgs("C:\\t\\send.jpg", "C:\\t\\thumb.jpg");
  assert.deepEqual(args.slice(0, 4), ["C:\\t\\send.jpg", "C:\\t\\thumb.jpg", "1600", "480"]);
  assert.deepEqual(args.slice(4), ["Bakshi HUD [Local]", "Bakshi Island [Local]", "Bakshi Mini [Local]"], "titles of Bakshi's own windows only");
});

test("screenshots no longer use a PowerShell script (Defender blocks it as EmpireGetScreenshot)", () => {
  // Live 2026-12-09: Defender's AMSI scanner blocked the PowerShell capture as
  // HackTool:PowerShell/EmpireGetScreenshot.C, so "what's on my screen?" failed.
  assert.doesNotMatch(captureScreenJpeg.toString(), /runPowerShell|powershell/i);
  assert.doesNotMatch(prewarmScreenCapture.toString(), /CopyFromScreen|System\.Drawing/);
});

test("screen sharing is on by default and BAKSHI_ENABLE_SCREEN_SHARE=0 turns it off", () => {
  assert.deepEqual(loadConfig({ GEMINI_API_KEY: "k" }).screenShare, { apiKey: "k", model: "gemini-3.5-flash-lite" });
  assert.equal(loadConfig({ GEMINI_API_KEY: "k", BAKSHI_LLM_MODEL: "gemini-3.5-flash" }).screenShare?.model, "gemini-3.5-flash");
  assert.equal(loadConfig({ GEMINI_API_KEY: "k", BAKSHI_ENABLE_SCREEN_SHARE: "0" }).screenShare, undefined);
  assert.equal(loadConfig({ OPENAI_API_KEY: "o" }).screenShare, undefined, "needs a Gemini key");
});
