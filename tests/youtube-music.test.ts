import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { AppendOnlyActionLog } from "../core/actionLog.ts";
import { ConversationBrain } from "../core/brain.ts";
import { loadConfig } from "../core/config.ts";
import type { AgentBrowserRunner } from "../core/integrations/browser.ts";
import { OwnBrowser } from "../core/integrations/ownBrowser.ts";
import { createYoutubeMusic, youtubeMusicSearchSteps, youtubeMusicQuery } from "../core/integrations/youtubeMusic.ts";
import type { LanguageModelProvider } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { PcPlanApproval } from "../core/pcPlanApproval.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const host = "music.youtube.com";
const ok = (data: unknown = {}) => ({ success: true, data });

async function fixture(t: TestContext, options: {
  enabled?: boolean; allowed?: boolean; noPlay?: boolean; noTitle?: boolean; noPause?: boolean;
  noArtist?: boolean; stale?: boolean; holdSnapshot?: () => Promise<void>; forbidden?: boolean;
} = {}) {
  const dataDir = await realpath(await mkdtemp(path.join(tmpdir(), "bakshi-youtube-music-")));
  await mkdir(path.join(dataDir, "config"));
  await writeFile(path.join(dataDir, "config", "browser-allowlist.json"), JSON.stringify({
    sites: [{ id: "any-site-id", label: "Music", domains: [options.allowed === false ? "music.youtube.com.example.org" : host] }],
  }));
  const logger = new MemoryLogger();
  const log = new AppendOnlyActionLog(dataDir);
  const commands: string[][] = [];
  let current = "";
  let clicked = false;
  const runner: AgentBrowserRunner = async args => {
    const command = args.slice(args.indexOf("--json") + 1);
    commands.push(command);
    if (command[0] === "open") {
      current = command[1]!;
      return ok({ url: current });
    }
    if (command.join(" ") === "get url") return ok({ url: current });
    if (command[0] === "snapshot") {
      await options.holdSnapshot?.();
      const label = options.forbidden ? "Play and subscribe" : "Play Kesariya";
      const refs: Record<string, { role: string; name: string }> = options.noPlay ? { e1: { role: "heading", name: "Play Kesariya" } } : {
        e1: { role: "button", name: "Sign in" },
        e2: { role: "button", name: clicked ? "Pause Kesariya" : label },
        e3: { role: "button", name: "Play Another song" },
      };
      const snapshot = Object.entries(refs).map(([ref, { role, name }]) => `- ${role} "${name}" [ref=${ref}]`).join("\n");
      return ok({ snapshot, refs });
    }
    if (command[0] === "get" && command[1] === "text") {
      const visible = clicked || options.stale;
      return ok({ text: visible ? (command[2]?.endsWith(".title")
        ? options.noTitle ? "" : "Kesariya"
        : options.noArtist ? "" : "Arijit Singh • Album") : "" });
    }
    if (command[0] === "get" && command[1] === "attr") {
      if (command[2] === "ytmusic-player-bar #play-pause-button") {
        return ok({ value: (clicked || options.stale) && !options.noPause ? "Pause" : "Play" });
      }
      return ok({ value: command[3] === "type" ? "button" : null });
    }
    if (command[0] === "click") { clicked = true; return ok(); }
    if (command[0] === "close") return ok();
    assert.fail(`Unexpected command ${command.join(" ")}`);
  };
  const browser = new OwnBrowser({
    dataDir, logger, actionLog: log, runner,
    enabled: () => options.enabled !== false,
    edgePath: () => path.join(dataDir, "msedge.exe"),
    resolver: async () => ["93.184.216.34"],
  });
  const config = loadConfig({ BAKSHI_DATA_DIR: dataDir, BAKSHI_PC_PLANS: "on" });
  const plans = new PcPlanApproval(config, logger, log, undefined, browser);
  const music = createYoutubeMusic({ plans, browser, plansEnabled: () => true });
  t.after(async () => {
    plans.stop();
    await browser.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  return { browser, plans, music, logger, commands };
}

async function waitForPlan(plans: PcPlanApproval, previousId?: string) {
  const end = Date.now() + 3_000;
  while (Date.now() < end) {
    const plan = plans.view();
    if (plan?.phase === "pending" && plan.id !== previousId) return plan;
    await delay(10);
  }
  throw new Error("No pending plan appeared");
}

async function approveSearch(f: Awaited<ReturnType<typeof fixture>>) {
  const plan = await waitForPlan(f.plans);
  assert.deepEqual(f.commands, []);
  assert.equal(plan.steps[0]?.[1], "https://music.youtube.com/search?q=Kesariya");
  assert.match(plan.steps[1]?.[0] ?? "", /Snapshot browser/);
  f.plans.approve(plan.id, "whole");
  return plan.id;
}

async function approveClick(f: Awaited<ReturnType<typeof fixture>>, searchId: string) {
  const plan = await waitForPlan(f.plans, searchId);
  assert.ok(!f.commands.some(command => command[0] === "click"));
  assert.deepEqual(plan.steps[0], ["1. Click browser (music.youtube.com)", "Label: Play Kesariya", "Ref: @e2"]);
  assert.match(plan.steps[1]?.[0] ?? "", /Snapshot browser/);
  f.plans.approve(plan.id, "whole");
}

test("search query is bounded and encoded as one parameter for English, Hindi and Bengali", () => {
  for (const query of ["Kesariya & more #1", "हमनवा मेरे", "আমার পরান যাহা চায়"]) {
    const steps = youtubeMusicSearchSteps(query);
    const open = steps[0];
    if (open?.kind !== "browser_open") throw new Error("Expected browser_open");
    const url = new URL(open.url);
    assert.equal(url.hostname, host);
    assert.equal(url.pathname, "/search");
    assert.deepEqual([...url.searchParams], [["q", query]]);
    assert.deepEqual(steps[1], { kind: "browser_snapshot", host });
  }
  for (const input of [{ query: "" }, { query: "a".repeat(201) }, { query: "x", url: "https://example.org" }, { query: 123 }]) {
    assert.throws(() => youtubeMusicQuery(input), /YouTube Music/);
  }
});

test("search and exact click run only after the respective HUD approvals; playback uses player title and artist", async (t: TestContext) => {
  const f = await fixture(t);
  const result = f.music.play("Kesariya");
  await approveClick(f, await approveSearch(f));
  assert.equal(await result, "Playing Kesariya by Arijit Singh.");
  assert.deepEqual(f.commands.filter(command => command[0] === "click"), [["click", "@e2"]]);
  assert.ok(f.commands.some(command => command.join(" ") === "get text ytmusic-player-bar .title"));
});

for (const [label, options] of [
  ["no title", { noTitle: true }],
  ["no artist", { noArtist: true }],
  ["pause not confirmed", { noPause: true }],
  ["stale player", { stale: true }],
] as const) {
  test(`does not report Playing when ${label}`, async (t: TestContext) => {
    const f = await fixture(t, options);
    const result = f.music.play("Kesariya");
    await approveClick(f, await approveSearch(f));
    assert.match(await result, /Playback could not be confirmed/);
  });
}

test("no play control stops after search", async (t: TestContext) => {
  const f = await fixture(t, { noPlay: true });
  const result = f.music.play("Kesariya");
  const id = await approveSearch(f);
  assert.match(await result, /No named Play control/);
  assert.equal(f.plans.view()?.id, id);
  assert.equal(f.commands.filter(command => command[0] === "click").length, 0);
});

test("Stop during the search snapshot prevents playback", async (t: TestContext) => {
  let entered = false;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const f = await fixture(t, { holdSnapshot: async () => { entered = true; await hold; } });
  const result = f.music.play("Kesariya");
  const id = await approveSearch(f);
  try {
    const deadline = Date.now() + 3_000;
    while (!entered && Date.now() < deadline) await delay(10);
    assert.equal(entered, true);
    assert.equal(f.plans.stop(id), true);
  } finally {
    release();
  }
  assert.match(await result, /did not complete/);
  assert.equal(f.commands.filter(command => command[0] === "click").length, 0);
});

for (const [label, options, expected] of [
  ["enabled and allowlisted", {}, ["play_on_youtube_music"]],
  ["browser disabled", { enabled: false }, ["play_media_search"]],
  ["host absent", { allowed: false }, ["play_media_search"]],
] as const) {
  test(`brain offers the right media tool when ${label}`, async (t: TestContext) => {
    const f = await fixture(t, options);
    const provider: LanguageModelProvider = { id: "mock", async generate(request) {
      const offered = request.tools?.map(tool => tool.name).filter(name => name.startsWith("play_"));
      assert.deepEqual(offered, expected);
      return { text: "Test", model: "mock" };
    } };
    const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), f.logger), {
      catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: f.browser.enabled }),
      youtubeMusic: f.music,
    });
    assert.equal(await brain.reply("local", [{ role: "user", content: "Play Kesariya" }], {
      requestId: "test", message: "Play Kesariya",
    }), "Test");
    assert.deepEqual(f.commands, []);
  });
}

test("a denied or stopped second plan cannot click", async (t: TestContext) => {
  const f = await fixture(t);
  const result = f.music.play("Kesariya");
  const id = await approveSearch(f);
  const plan = await waitForPlan(f.plans, id);
  assert.equal(f.plans.stop(plan.id), true);
  assert.match(await result, /did not complete/);
  assert.equal(f.commands.filter(command => command[0] === "click").length, 0);
});

test("a play label that asks to subscribe is refused without choosing another result", async (t: TestContext) => {
  const f = await fixture(t, { forbidden: true });
  const result = f.music.play("Kesariya");
  await approveSearch(f);
  assert.match(await result, /No named Play control/);
  assert.equal(f.commands.filter(command => command[0] === "click").length, 0);
});

test("brain returns the verified result locally and does not give page text to the model", async (t: TestContext) => {
  const f = await fixture(t);
  let calls = 0;
  const provider: LanguageModelProvider = { id: "mock", async generate(request) {
    calls++;
    assert.ok(request.tools?.some(tool => tool.name === "play_on_youtube_music"));
    return { text: "", model: "mock", output: [], toolCalls: [
      { name: "play_on_youtube_music", callId: "music", arguments: JSON.stringify({ query: "Kesariya" }) },
    ] };
  } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), f.logger), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true }),
    youtubeMusic: f.music,
  });
  const result = brain.reply("local", [{ role: "user", content: "Play Kesariya" }], { requestId: "test", message: "Play Kesariya" });
  await approveClick(f, await approveSearch(f));
  assert.equal(await result, "Playing Kesariya by Arijit Singh.");
  assert.equal(calls, 1);
});
