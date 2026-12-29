import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  brainChoicePath, configWithBrainChoice, listOpenRouterModels, parseOpenRouterModels,
  readBrainChoice, resetOpenRouterModelCache, writeBrainChoice,
} from "../core/brainChoice.ts";
import { loadConfig } from "../core/config.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { BakshiRuntime } from "../core/runtime.ts";
import { MarkdownVault } from "../core/vault.ts";

const LIST = [
  { id: "z-lab/paid-model", name: "Zeta Paid", pricing: { prompt: "0.000001", completion: "0.000002" }, architecture: { output_modalities: ["text"] } },
  { id: "a-lab/free-model:free", name: "Alpha Free", pricing: { prompt: "0", completion: "0" }, architecture: { output_modalities: ["text"] } },
  { id: "img/maker", name: "Image only", pricing: { prompt: "0", completion: "0" }, architecture: { output_modalities: ["image"] } },
  { id: "bad id with spaces", name: "Bad", pricing: { prompt: "0", completion: "0" }, architecture: { output_modalities: ["text"] } },
  "not an object",
];
// Audio and music models also write text, but can't hold a voice conversation.
const NON_CHAT = [
  { id: "google/lyria-4", name: "Music", pricing: { prompt: "0", completion: "0" }, architecture: { output_modalities: ["text", "audio"] } },
  { id: "openai/gpt-audio-mini", name: "Audio", pricing: { prompt: "0", completion: "0" }, architecture: { output_modalities: ["text", "audio"] } },
  { id: "nvidia/omni:free", name: "Omni", pricing: { prompt: "0", completion: "0" }, architecture: { output_modalities: ["text"] } },
  { id: "test/no-architecture", pricing: { prompt: 0, completion: 0 } },
  { id: "test/no-outputs", pricing: { prompt: 0, completion: 0 }, architecture: {} },
  { id: "test/null-outputs", architecture: { output_modalities: null } },
  { id: "test/empty-outputs", architecture: { output_modalities: [] } },
  { id: "test/string-outputs", architecture: { output_modalities: "text" } },
];

test("OpenRouter's list: free models first, bad ids and models without text-only outputs skipped", () => {
  assert.deepEqual(parseOpenRouterModels([...LIST, ...NON_CHAT]), [
    { id: "a-lab/free-model:free", name: "Alpha Free", free: true, priceUnknown: false },
    { id: "nvidia/omni:free", name: "Omni", free: true, priceUnknown: false },
    { id: "z-lab/paid-model", name: "Zeta Paid", free: false, priceUnknown: false },
  ]);
  assert.deepEqual(parseOpenRouterModels({ data: [] }), []);
});

test("both prices must be valid zeros to be free; unknown prices sort after free and paid", () => {
  const architecture = { output_modalities: ["text"] };
  assert.deepEqual(parseOpenRouterModels([
    { id: "test/unknown", name: "A Unknown", architecture },
    { id: "test/paid-prompt", name: "B Paid", pricing: { prompt: "1e-6", completion: 0 }, architecture },
    { id: "test/paid-completion", name: "C Paid", pricing: { prompt: "0", completion: 0.01 }, architecture },
    { id: "test/free-numbers", name: "D Free", pricing: { prompt: 0, completion: 0 }, architecture },
    { id: "test/free-strings", name: "E Free", pricing: { prompt: "0", completion: "0.00e-6" }, architecture },
  ]), [
    { id: "test/free-numbers", name: "D Free", free: true, priceUnknown: false },
    { id: "test/free-strings", name: "E Free", free: true, priceUnknown: false },
    { id: "test/paid-prompt", name: "B Paid", free: false, priceUnknown: false },
    { id: "test/paid-completion", name: "C Paid", free: false, priceUnknown: false },
    { id: "test/unknown", name: "A Unknown", free: false, priceUnknown: true },
  ]);
});

test("missing, null, empty or malformed prices in either field are unknown", () => {
  const model = { id: "test/unknown:free", architecture: { output_modalities: ["text"] } };
  const expected = [{ id: model.id, name: model.id, free: false, priceUnknown: true }];
  for (const pricing of [undefined, null, {}]) {
    assert.deepEqual(parseOpenRouterModels([{ ...model, pricing }]), expected);
  }
  for (const invalid of [undefined, null, "", "  ", "not a price", "0oops", "0x0", false, [], {}, -1, "-0.01", NaN, Infinity, "1e999", "1e-999"]) {
    assert.deepEqual(parseOpenRouterModels([{ ...model, pricing: { prompt: invalid, completion: 0 } }]), expected);
    assert.deepEqual(parseOpenRouterModels([{ ...model, pricing: { prompt: "0", completion: invalid } }]), expected);
    assert.deepEqual(parseOpenRouterModels([{ ...model, pricing: { prompt: 0.01, completion: invalid } }]), expected);
  }
});

test("the list is fetched without a key, cached, and an old list is kept when OpenRouter is down", async () => {
  resetOpenRouterModelCache();
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  let up = true;
  const fetcher = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (!up) throw new Error("offline");
    return new Response(JSON.stringify({ data: LIST }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.equal((await listOpenRouterModels(fetcher, 0)).length, 2);
  assert.equal((await listOpenRouterModels(fetcher, 60_000)).length, 2);
  assert.equal(calls.length, 1, "cached for 10 minutes");
  assert.equal(calls[0].url, "https://openrouter.ai/api/v1/models");
  assert.equal(new Headers(calls[0].init?.headers).get("authorization"), null, "no key is sent");
  up = false;
  assert.equal((await listOpenRouterModels(fetcher, 11 * 60_000)).length, 2, "old list kept");
  resetOpenRouterModelCache();
  await assert.rejects(listOpenRouterModels(fetcher, 0));
});

test("the saved choice survives a restart; a missing or broken file means Default", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "bakshi-brain-choice-"));
  try {
    const file = brainChoicePath(directory);
    assert.equal(readBrainChoice(file), null);
    writeBrainChoice(file, "a-lab/free-model:free");
    assert.equal(readBrainChoice(file), "a-lab/free-model:free");
    writeBrainChoice(file, null);
    assert.equal(readBrainChoice(file), null);
    await writeFile(file, "{not json", "utf8");
    assert.equal(readBrainChoice(file), null);
    await writeFile(file, JSON.stringify({ model: "../../etc passwd" }), "utf8");
    assert.equal(readBrainChoice(file), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a choice makes OpenRouter the main brain and keeps the limits; without a key nothing changes", () => {
  const base = loadConfig({ BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "g-test", BAKSHI_LLM_TIMEOUT_MS: "9000" });
  assert.equal(configWithBrainChoice(base, "a-lab/free-model:free"), base, "no OpenRouter key");
  const withKey = loadConfig({ BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "g-test", OPENROUTER_API_KEY: "or-test", BAKSHI_LLM_TIMEOUT_MS: "9000" });
  assert.equal(configWithBrainChoice(withKey, null), withKey);
  const chosen = configWithBrainChoice(withKey, "a-lab/free-model:free");
  assert.equal(chosen.brain?.provider, "openrouter");
  assert.equal(chosen.brain?.model, "a-lab/free-model:free");
  assert.equal(chosen.brain?.apiKey, "or-test");
  assert.equal(chosen.brain?.timeoutMs, 9000);
  assert.equal(chosen.brain?.baseUrl, undefined);
});

async function runtimeFixture(directory: string, requests: Array<{ url: string; body: unknown }>) {
  const config = loadConfig({
    BAKSHI_DATA_DIR: directory, BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "g-test", OPENROUTER_API_KEY: "or-test",
  });
  const vault = new MarkdownVault(config.vaultDir);
  await vault.initialize();
  const fetcher = (async (url: string, init?: RequestInit) => {
    requests.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ error: "test stops here" }), { status: 500 });
  }) as unknown as typeof fetch;
  return new BakshiRuntime({
    config, vault, logger: new MemoryLogger(), fetcher,
    permissions: new PermissionService(new MemoryPermissionGrantStore()),
  });
}

test("switching the brain is used from the next message, remembered, and Default switches back", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "bakshi-brain-switch-"));
  try {
    await mkdir(path.join(directory, "state"), { recursive: true });
    const requests: Array<{ url: string; body: unknown }> = [];
    const runtime = await runtimeFixture(directory, requests);
    assert.equal(runtime.brainStatus().provider, "gemini");
    assert.equal(runtime.brainChoice(), null);

    runtime.setBrainChoice("a-lab/free-model:free");
    assert.equal(runtime.brainStatus().provider, "openrouter");
    assert.equal(runtime.brainStatus().model, "a-lab/free-model:free");
    await runtime.execute({ message: "Tell me a short fact about the moon." });
    const openRouterCall = requests.find(request => request.url.startsWith("https://openrouter.ai/"));
    assert.ok(openRouterCall, "the next message went to OpenRouter");
    assert.equal((openRouterCall.body as { model?: string }).model, "a-lab/free-model:free");

    const restarted = await runtimeFixture(directory, []);
    assert.equal(restarted.brainChoice(), "a-lab/free-model:free", "remembered after a restart");

    runtime.setBrainChoice(null);
    assert.equal(runtime.brainStatus().provider, "gemini");
    assert.equal((await runtimeFixture(directory, [])).brainChoice(), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

for (const scenario of [
  { name: "same brain", initial: null, next: null, cancelled: false },
  { name: "different provider", initial: null, next: "a-lab/free-model:free", cancelled: true },
  { name: "different model at the same provider", initial: "a-lab/free-model:free", next: "z-lab/paid-model", cancelled: true },
  { name: "brain switched while the tool request was arriving", initial: null, next: "a-lab/free-model:free", cancelled: true, switchDuringRequest: true },
  { name: "brain switched during the already approved tool", initial: null, next: "a-lab/free-model:free", cancelled: false, switchDuringTool: true },
]) {
  test(`pending approval stays with its brain: ${scenario.name}`, async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), "bakshi-brain-approval-"));
    try {
      const config = loadConfig({
        BAKSHI_DATA_DIR: directory, BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "g-test", OPENROUTER_API_KEY: "or-test",
      });
      const vault = new MarkdownVault(config.vaultDir);
      await vault.initialize();
      await vault.save({ namespace: "knowledge", kind: "project", title: "Sample project", data: { status: "active" } });
      const requests: Array<{ url: string; body: string }> = [];
      const permissions = new PermissionService(new MemoryPermissionGrantStore());
      // Google sends an answer with tools piece by piece.
      const google = (part: object) => new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [part] }, finishReason: "STOP" }] })}\n\n`);
      const fetcher = (async (url: string, init?: RequestInit) => {
        requests.push({ url: String(url), body: String(init?.body) });
        if (requests.length === 1) {
          if (scenario.switchDuringRequest) runtime.setBrainChoice(scenario.next);
          if (scenario.initial === null) {
            return google({ functionCall: { name: "search_vault", args: { query: "sample" } } });
          }
          return Response.json({ choices: [{ message: { tool_calls: [{ id: "vault-call", function: { name: "search_vault", arguments: '{"query":"sample"}' } }] } }] });
        }
        return google({ text: "Your sample project is active." });
      }) as unknown as typeof fetch;
      const runtime = new BakshiRuntime({ config, vault, fetcher, permissions, logger: new MemoryLogger() });
      const invoke = t.mock.method(runtime.tools, "invoke");
      if (scenario.initial !== null) runtime.setBrainChoice(scenario.initial);
      const message = "Tell me about my saved sample project";
      const first = await runtime.execute({ message });
      assert.ok(first.status === "confirmation_required");
      assert.equal(requests.length, 1);
      assert.equal(invoke.mock.callCount(), 1);
      assert.doesNotMatch(requests[0].body, /Sample project/);

      if (scenario.switchDuringTool) {
        const search = vault.search.bind(vault);
        t.mock.method(vault, "search", async (query?: Parameters<typeof vault.search>[0]) => {
          if (query?.text === "sample") runtime.setBrainChoice(scenario.next);
          return search(query);
        });
      } else if (!scenario.switchDuringRequest) runtime.setBrainChoice(scenario.next);
      const approval = { message, confirmationId: first.confirmation.id, rememberPermission: true };
      const result = await runtime.execute(approval);
      assert.equal(runtime.conversation.snapshot("local").pending, null);
      if (!scenario.cancelled) {
        assert.equal(result.status, "ok");
        assert.equal(requests.length, 2);
        assert.equal(requests[1].url, requests[0].url);
        assert.match(requests[1].body, /Sample project/);
        assert.equal(invoke.mock.callCount(), 2);
        assert.equal(runtime.brainChoice(), scenario.next);
      } else {
        assert.ok(result.status === "error");
        assert.equal(result.human, "You switched brains, so I didn't share it. Ask again.");
        assert.equal(requests.length, 1, "neither provider receives a continuation");
        assert.equal(invoke.mock.callCount(), 1, "the approved tool never runs");
        assert.deepEqual(await permissions.grants(), []);
        runtime.setBrainChoice(scenario.initial);
        assert.equal((await runtime.execute(approval)).status, "error", "a cancelled approval cannot be replayed");
        assert.equal(requests.length, 1);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("without an OpenRouter key the saved choice is ignored and switching is refused", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "bakshi-brain-nokey-"));
  try {
    writeBrainChoice(brainChoicePath(directory), "a-lab/free-model:free");
    const config = loadConfig({ BAKSHI_DATA_DIR: directory, BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "g-test" });
    const vault = new MarkdownVault(config.vaultDir);
    await vault.initialize();
    const runtime = new BakshiRuntime({ config, vault, logger: new MemoryLogger(), permissions: new PermissionService(new MemoryPermissionGrantStore()) });
    assert.equal(runtime.brainChoice(), null);
    assert.equal(runtime.brainStatus().provider, "gemini");
    assert.throws(() => runtime.setBrainChoice("a-lab/free-model:free"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("brain API: never shows a key or URL, needs the HUD to change, and only takes listed models", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-brain-api-"));
  const env: Record<string, string> = {
    BAKSHI_DATA_DIR: dir, BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "gemini-secret-fixture",
    OPENROUTER_API_KEY: "openrouter-secret-fixture", BAKSHI_MEMORY_JOURNAL: "0",
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const shared = globalThis as { __bakshiRuntime?: unknown };
  const previousRuntime = shared.__bakshiRuntime;
  delete shared.__bakshiRuntime;
  resetOpenRouterModelCache();
  const unavailablePrice = { id: "test/unknown-price", pricing: { prompt: null, completion: "0" }, architecture: { output_modalities: ["text"] } };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (String(url) === "https://openrouter.ai/api/v1/models") return new Response(JSON.stringify({ data: [...LIST, unavailablePrice] }), { status: 200 });
    throw new Error("no other request in this test");
  });
  const { GET, POST } = await import("../app/api/brain/route.ts");
  const url = "http://localhost:3000/api/brain";
  const hud = { Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-origin" };
  const post = (body: unknown, headers: Record<string, string> = hud) =>
    POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
  try {
    const listed = await GET(new Request(`${url}?models=1`));
    assert.equal(listed.headers.get("Cache-Control"), "no-store");
    const text = await listed.text();
    assert.doesNotMatch(text, /secret-fixture|https?:\/\//, "no key or URL reaches the HUD");
    const state = JSON.parse(text);
    assert.equal(state.openRouter, true);
    assert.equal(state.models.length, 3);
    assert.deepEqual(state.models[2], { id: unavailablePrice.id, name: unavailablePrice.id, free: false, priceUnknown: true });
    assert.deepEqual(state.active, { provider: "gemini", model: state.default.model });

    assert.equal((await post({ model: "a-lab/free-model:free" }, {})).status, 401, "not from the HUD");
    assert.equal((await post({ model: "someone/not-listed" })).status, 400);
    for (const bad of [{}, { model: 3 }, { model: "a-lab/free-model:free", provider: "local" }, []]) {
      assert.equal((await post(bad)).status, 400);
    }
    const changed = await post({ model: "a-lab/free-model:free" });
    assert.equal(changed.status, 200);
    const after = await changed.json();
    assert.equal(after.chosen, "a-lab/free-model:free");
    assert.deepEqual(after.active, { provider: "openrouter", model: "a-lab/free-model:free" });
    assert.equal((await post({ model: null })).status, 200);
    assert.equal((await (await GET(new Request(url))).json()).chosen, null);
  } finally {
    delete shared.__bakshiRuntime;
    if (previousRuntime) shared.__bakshiRuntime = previousRuntime;
    resetOpenRouterModelCache();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
