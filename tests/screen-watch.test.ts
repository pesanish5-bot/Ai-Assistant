import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { needsScreenWatch, needsWatchStop, ConversationBrain, type BrainToolCatalog } from "../core/brain.ts";
import { windowWords, type WatchNews, type WatchTarget } from "../core/integrations/windowEyes.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService } from "../core/permissions.ts";
import { MAX_WATCH_MS, MAX_WATCH_PICTURES, ScreenWatch } from "../core/screenWatch.ts";
import { ToolRegistry } from "../core/tools.ts";
import { isSafeScreenPreview } from "../components/hud/screenPreviewCheck.ts";

const target: WatchTarget = { hwnd: "42", pid: 7, app: "Claude", title: "Sample build", width: 1200, height: 800, thumbnail: Buffer.from("thumb") };
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function setup(answers: (object | string)[] = []) {
  const h = {
    news: (_: WatchNews) => {}, closed: 0, sent: [] as string[], told: [] as [string, string][], picks: [] as string[],
    picture: Buffer.from("now") as Buffer | null, enabled: true,
    watch: undefined as unknown as ScreenWatch,
    /** The helper reports every 2 s. */
    async run(news: WatchNews, seconds: number) { for (let s = 0; s < seconds; s += 2) { mock.timers.tick(2_000); h.news(news); await settle(); } },
    async start(goal = "the build is done") {
      const { id } = await h.watch.prepare("Claude");
      await h.watch.tool.execute({ watchId: id, goal }, {} as never);
    },
  };
  h.watch = new ScreenWatch({
    eyes: {
      pick: async (words) => { h.picks.push(words); return target; },
      open: (_target, onNews) => { h.news = onNews; return { picture: async () => h.picture, close: () => { h.closed++; } }; },
    },
    judge: async (_jpeg, about) => {
      h.sent.push(about);
      const answer = answers.length > 1 ? answers.shift()! : answers[0] ?? { state: "busy" };
      return typeof answer === "string" ? answer : JSON.stringify(answer);
    },
    enabled: () => h.enabled,
    tell: async (text, details) => { h.told.push([text, details]); },
  });
  return h;
}
const timed = (name: string, run: () => Promise<void>) => test(name, async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });
  try { await run(); } finally { mock.timers.reset(); }
});

timed("busy, then finished: he tells it once with a summary and stops looking", async () => {
  const h = setup([{ state: "busy", say: "Still building", notes: "3 files changed" }, { state: "finished", say: "Claude is done.", summary: "It changed 3 files. All tests pass." }]);
  await h.start();
  await h.run("changed", 60);
  assert.equal(h.sent.length, 0, "nothing is sent while the window keeps moving");
  await h.run("same", 22);
  assert.equal(h.sent.length, 1);
  await h.run("same", 600);
  assert.equal(h.sent.length, 1, "the same picture is never sent twice");
  assert.deepEqual(h.told, []);
  await h.run("changed", 4);
  await h.run("same", 22);
  assert.match(h.sent[1], /3 files changed/, "his notes come along for the summary");
  assert.deepEqual(h.told, [["Claude is done.", "It changed 3 files. All tests pass."]]);
  assert.equal(h.closed, 1);
  await h.run("changed", 600);
  assert.equal(h.sent.length, 2);
});

timed("a window that waits for the owner is told once, and he keeps watching", async () => {
  const h = setup([{ state: "waiting", say: "Claude asks for a permission.", summary: "It wants to run a command." }]);
  await h.start();
  await h.run("same", 30);
  for (let i = 0; i < 3; i++) { await h.run("changed", 4); await h.run("same", 80); }
  assert.ok(h.sent.length > 2);
  assert.equal(h.told.length, 1);
  assert.equal(h.closed, 0);
});

timed("never more than the allowed pictures, and never longer than 2 hours", async () => {
  const many = setup();
  await many.start();
  for (let i = 0; i < 40 && !many.closed; i++) { await many.run("changed", 2); await many.run("same", 180); }
  assert.ok(many.sent.length <= MAX_WATCH_PICTURES);
  const long = setup();
  await long.start();
  mock.timers.tick(MAX_WATCH_MS);
  assert.equal(long.closed, 1);
  assert.match(long.told[0]![0], /2 hours/);
});

timed("30 pictures is the end", async () => {
  const h = setup();
  await h.start();
  // Every look allowed at once: the gaps between looks are tested above.
  for (let i = 0; i < 60 && !h.closed; i++) { mock.timers.setTime(Date.now() + 100_000); h.news("changed"); await settle(); mock.timers.setTime(Date.now() + 260_000); h.news("same"); await settle(); }
  assert.ok(h.sent.length <= MAX_WATCH_PICTURES);
  assert.equal(h.closed, 1);
});

timed("Stop, a closed window, a locked PC and the switch all end it; nothing is sent after that", async () => {
  for (const [news, told] of [["stopped", 0], ["gone", 1], ["locked", 1], ["broken", 1]] as const) {
    const h = setup();
    await h.start();
    h.news(news);
    await h.run("changed", 400);
    assert.deepEqual([h.closed, h.told.length, h.sent.length], [1, told, 0], news);
  }
  const off = setup();
  await off.start();
  off.enabled = false;
  await off.run("same", 30);
  assert.deepEqual([off.closed, off.sent.length], [1, 0]);
  const said = setup();
  await said.start();
  assert.deepEqual(said.watch.stop(), { stopped: true });
  assert.deepEqual([said.closed, said.watch.note()], [1, ""]);
});

timed("a hidden window is told once; a password box or an unseen window sends nothing", async () => {
  const h = setup();
  await h.start();
  await h.run("hidden", 200);
  assert.equal(h.told.length, 1);
  assert.match(h.told[0]![0], /minimised or covered/);
  h.picture = null;
  await h.run("same", 200);
  assert.equal(h.sent.length, 0);
  h.picture = Buffer.from("again");
  await h.run("same", 4);
  assert.equal(h.sent.length, 1);
});

timed("answers that are no answer end the watch after three tries", async () => {
  const h = setup(["what?"]);
  await h.start();
  await h.run("same", 400);
  assert.equal(h.sent.length, 3);
  assert.match(h.told[0]![0], /could not check/);
});

const catalog: BrainToolCatalog = { apps: [], projectApps: [], projects: [], webSearch: false, screenShare: true };
const message = "Watch this and tell me when it's done";

function brainWith(selected = catalog) {
  const h = setup();
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
  const registry = new ToolRegistry(permissions, new MemoryLogger());
  registry.register(h.watch.tool);
  const requests: LanguageModelRequest[] = [];
  const calls = [{ callId: "c1", name: "watch_window", arguments: JSON.stringify({ window: "Claude", goal: "the build is done" }) }];
  const provider: LanguageModelProvider = {
    id: "fake",
    async generate(request) {
      requests.push(structuredClone(request));
      const next = calls.shift();
      return next ? { model: "fake", text: "", toolCalls: [next], output: [{ type: "function_call", ...next }] } : { model: "fake", text: "I'm watching." };
    },
  };
  return { h, permissions, requests, brain: new ConversationBrain(provider, registry, { catalog: async () => selected, watch: h.watch }) };
}

test("one yes in the Windows box starts it; before that, and by voice, nothing is watched", async () => {
  const { h, permissions, requests, brain } = brainWith();
  const invocation = { requestId: "r", message };
  const error = await brain.reply("a", [{ role: "user", content: message }], invocation).then(() => null, (e: unknown) => e);
  assert.ok(error instanceof PermissionRequiredError);
  const { challenge } = error;
  assert.equal(challenge.risk, "consequential_write");
  assert.match(challenge.approvalSummary!, /Claude window: "Sample build".*30 pictures.*Google Gemini.*2 hours/s);
  assert.ok(challenge.approvalSummary!.length <= 700, "the Windows box refuses longer texts");
  assert.ok(isSafeScreenPreview(challenge.preview) && challenge.preview.watch === true);
  assert.equal(h.watch.note(), "");
  await assert.rejects(permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "voice", speakerVerified: true }));
  await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
  assert.equal(await brain.reply("a", [{ role: "user", content: message }], { ...invocation, confirmationId: challenge.id }), "I'm watching.");
  assert.match(h.watch.note(), /watching one window now: Claude/);
  await assert.rejects(h.watch.prepare("Word"), /Already watching/);
  await brain.reply("a", [{ role: "user", content: "stop watching" }], { requestId: "s", message: "stop watching" });
  assert.deepEqual(requests.at(-1)!.tools?.map(({ name }) => name), ["stop_watching"]);
  h.watch.stop();
});

test("with Screen sharing off it is not offered", async () => {
  const { requests, brain } = brainWith({ ...catalog, screenShare: false });
  await assert.rejects(brain.reply("a", [{ role: "user", content: message }], { requestId: "r", message }), /unavailable/i);
  assert.equal(requests[0]!.tools?.some(({ name }) => name === "watch_window") ?? false, false);
});

test("the ways to ask, in three languages", () => {
  for (const yes of [
    message, "watch my screen and tell me when Claude is finished", "Keep an eye on the download", "let me know when it's done", "tell me once the render has finished",
    "when the export is complete, tell me", "I'm going to make breakfast, can you watch this for me?",
    "इस पर नज़र रखो", "जब ये हो जाए तो बता देना", "डाउनलोड खत्म हो जाए तो बताना", "jab ye khatam ho jaye to bata dena",
    "এটার উপর নজর রাখো", "এটা শেষ হলে আমাকে জানাও", "কাজটা শেষ হলে বলো",
  ]) assert.equal(needsScreenWatch(yes), true, yes);
  for (const no of ["watch a movie", "buy me a watch", "what time is it?", "open YouTube", "আমার ঘড়ি কোথায়?"]) assert.equal(needsScreenWatch(no), false, no);
  for (const yes of ["stop watching", "you can stop watching now", "don't watch it any more", "देखना बंद करो", "নজর রাখা বন্ধ করো"]) assert.equal(needsWatchStop(yes), true, yes);
  assert.deepEqual(windowWords("the Claude window"), ["Claude"]);
  assert.deepEqual(windowWords("this window"), []);
  assert.ok(windowWords("my browser").includes("brave"));
});
