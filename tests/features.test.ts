import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { GET, POST } from "../app/api/features/route.ts";
import { loadConfig } from "../core/config.ts";
import { getDeviceTokenStore } from "../core/deviceAuth.ts";
import { writeFeatures } from "../core/features.ts";
import type { LanguageModelProvider } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { BakshiRuntime } from "../core/runtime.ts";

test("features API applies the existing trust rule, only lets trusted requests enable, and never overrides env = 0", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bakshi-features-api-"));
  const env: Record<string, string> = {
    BAKSHI_DATA_DIR: dir, BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "fixture",
    BAKSHI_ENABLE_SCREEN_SHARE: "0", BAKSHI_ENABLE_WINDOW_READ: "1",
    BAKSHI_ENABLE_UI_ACTIONS: "1", BAKSHI_ENABLE_CLIPBOARD_READ: "1", BAKSHI_LOCAL_EVENT_TOKEN: "test-local-event-token-only".repeat(2),
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const url = "http://localhost:3000/api/features";
  const hud = { Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-origin" };
  const post = (patch: unknown, headers: Record<string, string> = hud, target = url) =>
    POST(new Request(target, { method: "POST", headers, body: JSON.stringify(patch) }));
  try {
    const initial = await GET(new Request(url));
    assert.equal(initial.headers.get("Cache-Control"), "no-store");
    const { features } = await initial.json();
    assert.deepEqual(features.screenShare, { available: false, enabled: false });
    assert.deepEqual(features.webSearch, { available: true, enabled: false }, "it can cost money, so it starts off");
    assert.equal((await post({ webSearch: true }, {})).status, 401);
    assert.equal((await post({ screenShare: false })).status, 200);
    assert.equal((await post({ screenShare: true })).status, 409);
    assert.equal((await post({ clipboardRead: false }, {})).status, 200);
    assert.equal((await post({ clipboardRead: true }, {})).status, 401);
    assert.equal((await post({ clipboardRead: false }, { Origin: "https://example.invalid" })).status, 403);
    assert.equal((await post({ clipboardRead: true }, { Authorization: "Bearer " + env.BAKSHI_LOCAL_EVENT_TOKEN })).status, 200);
    assert.equal((await post({ clipboardRead: false }, hud)).status, 200);
    assert.equal((await post({ clipboardRead: true }, hud)).status, 200);
    assert.equal((await post({ clipboardRead: false, screenShare: true })).status, 409, "no part of an invalid patch is saved");
    const remote = "http://100.64.0.5:3000/api/features";
    assert.equal((await post({ uiAction: false }, {}, remote)).status, 401);
    const { token } = await getDeviceTokenStore(dir).register("Fixture");
    assert.equal((await post({ uiAction: true }, { "x-bakshi-device-token": token }, remote)).status, 200);
    for (const bad of [{}, [], { clipboardRead: 1 }, { unknown: false }, JSON.parse('{"__proto__":false}'), { x: "a".repeat(2000) }]) {
      assert.equal((await post(bad)).status, 400);
    }
    assert.deepEqual(JSON.parse(await readFile(join(dir, "state", "features.json"), "utf8")), {
      clipboardRead: true, screenShare: false, uiAction: true,
    });
    await writeFile(join(dir, "state", "features.json"), "{damaged");
    const damaged = (await (await GET(new Request(url))).json()).features;
    assert.equal(damaged.webSearch.enabled, false);
    assert.equal(damaged.clipboardRead.enabled, false, "corruption cannot silently enable tools");
    assert.equal((await post({ clipboardRead: false })).status, 200);
    assert.equal((await (await GET(new Request(url))).json()).features.windowRead.enabled, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  }
});

test("the same runtime offers tools only when enabled for this turn, without rebuilding the runtime", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bakshi-features-runtime-"));
  const offered: string[][] = [];
  const provider: LanguageModelProvider = {
    id: "test",
    async generate(request) {
      offered.push((request.tools ?? []).map(tool => tool.name));
      return { model: "test", text: "Fixture response." };
    },
  };
  const runtime = new BakshiRuntime({
    config: loadConfig({ BAKSHI_DATA_DIR: dir, BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "fixture", BAKSHI_MEMORY_JOURNAL: "0" }),
    provider, logger: new MemoryLogger(),
  });
  try {
    writeFeatures(dir, { clipboardRead: false });
    const message = "What's on my clipboard?";
    await runtime.execute({ message });
    writeFeatures(dir, { clipboardRead: true });
    await runtime.execute({ message });
    writeFeatures(dir, { clipboardRead: false });
    await runtime.execute({ message });
    assert.deepEqual(offered.map(tools => tools.includes("read_clipboard")), [false, true, false]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the Google search switch works for the very next question, and its saved choice beats the launch setting", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bakshi-features-search-"));
  const searched: boolean[] = [];
  const provider: LanguageModelProvider = {
    id: "test",
    async generate(request) { searched.push(request.geminiSearch === true); return { model: "test", text: "Fixture response." }; },
  };
  const runtime = new BakshiRuntime({
    config: loadConfig({ BAKSHI_DATA_DIR: dir, BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "fixture", BAKSHI_MEMORY_JOURNAL: "0", BAKSHI_GEMINI_SEARCH: "on" }),
    provider, logger: new MemoryLogger(),
  });
  try {
    for (const webSearch of [undefined, false, true]) {
      if (webSearch !== undefined) writeFeatures(dir, { webSearch });
      await runtime.execute({ message: "Who won the match?" });
    }
    assert.deepEqual(searched, [true, false, true]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the full HUD renders the feature settings and explains per-use approval", async () => {
  const hud = await readFile(new URL("../components/HudStatusPanels.tsx", import.meta.url), "utf8");
  const panel = await readFile(new URL("../components/hud/FeaturesPanel.tsx", import.meta.url), "utf8");
  assert.match(hud, /<FeaturesPanel\s*\/>/);
  for (const key of ["screenShare", "windowRead", "uiAction", "clipboardRead", "webSearch"]) assert.match(panel, new RegExp(key));
  assert.match(panel, /Windows approval.*every time/);
  assert.match(panel, /deviceAuthHeaders/);
  assert.match(panel, /aria-pressed=\{setting\.enabled\}/);
});
