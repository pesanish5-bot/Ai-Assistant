import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { AppendOnlyActionLog } from "../core/actionLog.ts";
import { ConversationBrain } from "../core/brain.ts";
import type { AgentBrowserRunner } from "../core/integrations/browser.ts";
import { OwnBrowser } from "../core/integrations/ownBrowser.ts";
import { createYoutubeMusic, youtubeMusicQuery, youtubeMusicSearchUrl } from "../core/integrations/youtubeMusic.ts";
import type { LanguageModelProvider } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const host = "music.youtube.com";
const ok = (data: unknown = {}) => ({ success: true, data });

async function fixture(t: TestContext, options: {
  enabled?: boolean; allowed?: boolean; play?: boolean; noPlay?: boolean; noTitle?: boolean; paused?: boolean; advert?: boolean;
  forbidden?: boolean; leaves?: boolean; holdSnapshot?: () => Promise<void>;
} = {}) {
  const dataDir = await realpath(await mkdtemp(path.join(tmpdir(), "bakshi-youtube-music-")));
  await mkdir(path.join(dataDir, "config"));
  const answer = (play?: boolean) => writeFile(path.join(dataDir, "config", "browser-allowlist.json"), JSON.stringify({
    sites: [{ id: "any-site-id", label: "Music", domains: [options.allowed === false ? "music.youtube.com.example.org" : host], ...(play === undefined ? {} : { play }) }],
  }));
  await answer("play" in options ? options.play : true);
  const logger = new MemoryLogger();
  const commands: string[][] = [];
  let current = "";
  let clicked = false;
  const runner: AgentBrowserRunner = async args => {
    const command = args.slice(args.indexOf("--json") + 1);
    commands.push(command);
    if (command[0] === "open") { current = command[1]!; return ok({ url: current }); }
    if (command.join(" ") === "get url") return ok({ url: current });
    if (command[0] === "snapshot") {
      await options.holdSnapshot?.();
      const refs = options.noPlay ? { e1: { role: "heading", name: "Play Kesariya" } } : {
        e1: { role: "button", name: "Sign in" },
        e10: { role: "button", name: "Play Another song - Someone" }, // Further down the page, although its ref comes first.
        e2: { role: "button", name: options.forbidden ? "Play and subscribe" : "Play Kesariya - Arijit Singh" },
      };
      // A real search page is longer than what the model may read (15,000 characters, 2026-12-23).
      return ok({ snapshot: `${"- text ".repeat(3_000)}\n- button [ref=e1]\n- button [ref=e2]\n- button [ref=e10]`, refs });
    }
    if (command[0] === "get" && command[1] === "text") {
      return ok({ text: !clicked || options.noTitle ? "" : options.advert ? "Noodles at half price" : "Kesariya" });
    }
    if (command[0] === "get" && command[1] === "attr") return ok({ value: clicked && !options.paused ? "Pause" : "Play" });
    if (command[0] === "click") {
      clicked = command[1] === "@e2";
      if (options.leaves) current = "https://ads.example.net/";
      return ok();
    }
    if (command[0] === "close") return ok();
    assert.fail(`Unexpected command ${command.join(" ")}`);
  };
  const browser = new OwnBrowser({
    dataDir, logger, actionLog: new AppendOnlyActionLog(dataDir), runner, settleMs: 0,
    enabled: () => options.enabled !== false,
    edgePath: () => path.join(dataDir, "msedge.exe"),
    resolver: async () => ["93.184.216.34"],
  });
  t.after(async () => {
    await browser.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  return { browser, music: createYoutubeMusic(browser), logger, commands, answer, dataDir,
    clicks: () => commands.filter(command => command[0] === "click") };
}

test("search query is bounded and encoded as one parameter for English, Hindi and Bengali", () => {
  for (const query of ["Kesariya & more #1", "हमनवा मेरे", "আমার পরান যাহা চায়"]) {
    const url = new URL(youtubeMusicSearchUrl(query));
    assert.equal(url.hostname, host);
    assert.equal(url.pathname, "/search");
    assert.deepEqual([...url.searchParams], [["q", query]]);
  }
  for (const input of [{ query: "" }, { query: "a".repeat(201) }, { query: "x", url: "https://example.org" }, { query: 123 }]) {
    assert.throws(() => youtubeMusicQuery(input), /YouTube Music/);
  }
});

test("the first song asks once in the HUD and opens nothing; after the yes, songs start without asking", async t => {
  const f = await fixture(t, { play: undefined });
  assert.match(await f.music.play("Kesariya"), /Click Yes on my screen once/);
  assert.deepEqual(f.commands, []);
  assert.deepEqual(await f.browser.question(), { about: "play", id: "any-site-id", host });
  await assert.rejects(f.browser.playMusic("Kesariya"), /not allowed/);
  await f.answer(true);
  assert.equal(await f.browser.question(), null);
  assert.equal(f.browser.takeWaitingSong(), "Kesariya");
  assert.equal(f.browser.takeWaitingSong(), undefined);
  assert.equal(await f.music.play("Kesariya"), "Playing Kesariya - Arijit Singh.");
  assert.deepEqual(f.commands[0], ["open", "https://music.youtube.com/search?q=Kesariya"]);
  assert.deepEqual(f.clicks(), [["click", "@e2"]]);
  // The next song first pauses this one; a playing page refuses to be left.
  assert.equal(await f.music.play("Kesariya", "hi"), "Kesariya - Arijit Singh चला दिया।");
  assert.deepEqual(f.clicks(), [["click", "@e2"], ["click", "ytmusic-player-bar #play-pause-button"], ["click", "@e2"]]);
  assert.match(await readFile(path.join(f.dataDir, "state", "actions.log"), "utf8"), /browser\.own\.play/);
});

test("a no is final until the owner changes it in the Browser panel", async t => {
  const f = await fixture(t, { play: false });
  assert.equal(await f.music.available(), false);
  await assert.rejects(f.browser.playMusic("Kesariya"), /not allowed/);
  assert.equal(await f.browser.question(), null);
  assert.deepEqual(f.commands, []);
});

for (const [label, options] of [["no title", { noTitle: true }], ["it is paused", { paused: true }]] as const) {
  test(`does not say it is playing when the player shows ${label}`, async t => {
    const f = await fixture(t, options);
    assert.match(await f.music.play("Kesariya"), /can't tell whether it is playing/);
  });
}

test("an advert before the song is said, and left to run", async t => {
  const f = await fixture(t, { advert: true, paused: true });
  assert.equal(await f.music.play("Kesariya"), "Starting Kesariya - Arijit Singh. An advert plays first.");
  assert.equal(f.clicks().length, 1);
});

for (const [label, options] of [["no named Play button", { noPlay: true }], ["a label that asks to subscribe", { forbidden: true }]] as const) {
  test(`nothing is clicked with ${label}`, async t => {
    const f = await fixture(t, options);
    assert.match(await f.music.play("Kesariya"), /couldn't find that song/);
    assert.deepEqual(f.clicks(), []);
  });
}

test("Stop during the search prevents the click, and leaving YouTube Music closes the browser", async t => {
  let release!: () => void;
  let entered!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const inside = new Promise<void>(resolve => { entered = resolve; });
  const f = await fixture(t, { holdSnapshot: async () => { entered(); await hold; } });
  const result = assert.rejects(f.music.play("Kesariya"), /stopped/);
  await inside;
  assert.equal(f.browser.stop(), true);
  release();
  await result;
  assert.deepEqual(f.clicks(), []);

  const away = await fixture(t, { leaves: true });
  await assert.rejects(away.music.play("Kesariya"), /left the allowed sites/);
  assert.equal(away.browser.isOpen, false);
});

for (const [label, options, expected] of [
  ["allowed", {}, ["play_on_youtube_music"]],
  ["not asked yet", { play: undefined }, ["play_on_youtube_music"]],
  ["answered no", { play: false }, ["play_media_search"]],
  ["browser disabled", { enabled: false }, ["play_media_search"]],
  ["host absent", { allowed: false }, ["play_media_search"]],
] as const) {
  test(`brain offers the right media tool when ${label}`, async t => {
    const f = await fixture(t, options);
    const provider: LanguageModelProvider = { id: "mock", async generate(request) {
      assert.deepEqual(request.tools?.map(tool => tool.name).filter(name => name.startsWith("play_")), expected);
      return { text: "Test", model: "mock" };
    } };
    const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), f.logger), {
      catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: f.browser.enabled }),
      youtubeMusic: f.music,
    });
    assert.equal(await brain.reply("local", [{ role: "user", content: "Play Kesariya" }], { requestId: "test", message: "Play Kesariya" }), "Test");
    assert.deepEqual(f.commands, []);
  });
}

test("while a song waits for the click, a spoken yes is told about the button and plays nothing", async t => {
  const f = await fixture(t, { play: undefined });
  let system = "";
  const provider: LanguageModelProvider = { id: "mock", async generate(request) { system = request.system ?? ""; return { text: "ok", model: "mock" }; } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), f.logger), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true }), youtubeMusic: f.music,
  });
  const say = (message: string) => brain.reply("local", [{ role: "user", content: message }], { requestId: message, message });
  await say("Okay.");
  assert.doesNotMatch(system, /one click on Yes/);
  assert.match(await f.music.play("Kesariya"), /^May I play songs/);
  await say("Okay.");
  assert.match(system, /one click on Yes/);
  assert.match(await f.music.play("Kesariya"), /^The Yes button is on my screen/);
  assert.equal(f.browser.takeWaitingSong(), "Kesariya");
  await say("Okay.");
  assert.doesNotMatch(system, /one click on Yes/);
  assert.deepEqual(f.commands, []);
});

test("brain returns the verified result locally and does not give page text to the model", async t => {
  const f = await fixture(t);
  let calls = 0;
  const provider: LanguageModelProvider = { id: "mock", async generate() {
    calls++;
    return { text: "", model: "mock", output: [], toolCalls: [
      { name: "play_on_youtube_music", callId: "music", arguments: JSON.stringify({ query: "Kesariya" }) },
    ] };
  } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), f.logger), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true }),
    youtubeMusic: f.music,
  });
  assert.equal(await brain.reply("local", [{ role: "user", content: "Play Kesariya" }], { requestId: "test", message: "Play Kesariya" }), "Playing Kesariya - Arijit Singh.");
  assert.equal(calls, 1);
});
