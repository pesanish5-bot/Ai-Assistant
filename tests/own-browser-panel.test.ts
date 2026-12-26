import assert from "node:assert/strict";
import { mkdir, mkdtemp, open, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import { GET, POST } from "../app/api/own-browser/route.ts";
import { parseOwnBrowserState, suggestedBrowserSites } from "../components/hud/ownBrowserPanelState.ts";
import { AppendOnlyActionLog } from "../core/actionLog.ts";
import { loadConfig } from "../core/config.ts";
import { browserAllowlistPath, loadBrowserAllowlist, type AgentBrowserRunner } from "../core/integrations/browser.ts";
import { OwnBrowser } from "../core/integrations/ownBrowser.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { PcPlanApproval } from "../core/pcPlanApproval.ts";
import { BakshiRuntime, stopPcPlanFromVoice } from "../core/runtime.ts";

const URL = "http://localhost:3000/api/own-browser";
const HUD = { Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
const EXISTING = { id: "music", label: "Music", domains: ["music.example.com", "*.example.org"] };

async function fixture(t: TestContext, enabled = true) {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "bakshi-browser-panel-")));
  const file = browserAllowlistPath(dir);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ sites: [EXISTING] }));
  const commands: string[][] = [];
  let currentUrl = "";
  let holdOpen: (() => Promise<void>) | undefined;
  const runner: AgentBrowserRunner = async args => {
    const command = args.slice(args.indexOf("--json") + 1);
    commands.push(command);
    if (command[0] === "open") {
      await holdOpen?.();
      currentUrl = `${command[1]}?private=PRIVATE_PAGE_URL`;
      return { success: true, data: { title: "PRIVATE_PAGE_TITLE", text: "PRIVATE_PAGE_TEXT" } };
    }
    if (command.join(" ") === "get url") return { success: true, data: { url: currentUrl } };
    if (command[0] === "close") return { success: true };
    assert.fail("The HUD must never read the page.");
  };
  const logger = new MemoryLogger();
  const ownBrowser = new OwnBrowser({ dataDir: dir, actionLog: new AppendOnlyActionLog(dir), logger, runner,
    enabled: () => enabled, edgePath: () => path.join(dir, "fake-edge.exe"), resolver: async () => "93.184.216.34" });
  const bakshi = new BakshiRuntime({ config: loadConfig({ BAKSHI_DATA_DIR: dir, BAKSHI_MEMORY_JOURNAL: "0", BAKSHI_PC_PLANS: "on" }),
    logger, ownBrowser, permissions: new PermissionService(new MemoryPermissionGrantStore()) });
  const shared = globalThis as { __bakshiRuntime?: unknown };
  const previousRuntime = shared.__bakshiRuntime;
  const previousDir = process.env.BAKSHI_DATA_DIR;
  process.env.BAKSHI_DATA_DIR = dir;
  shared.__bakshiRuntime = bakshi;
  t.after(async () => {
    await ownBrowser.close();
    if (previousRuntime === undefined) delete shared.__bakshiRuntime; else shared.__bakshiRuntime = previousRuntime;
    if (previousDir === undefined) delete process.env.BAKSHI_DATA_DIR; else process.env.BAKSHI_DATA_DIR = previousDir;
    await rm(dir, { recursive: true, force: true });
  });
  const post = (body: unknown, headers: Record<string, string> = HUD) => POST(new Request(URL, {
    method: "POST", headers, body: JSON.stringify(body),
  }));
  return { dir, file, post, ownBrowser, bakshi, commands, holdOpen: (work: () => Promise<void>) => { holdOpen = work; } };
}

test("browser API refuses every untrusted mutation and rejects nonlocal reads", async t => {
  const f = await fixture(t);
  const before = await readFile(f.file, "utf8");
  assert.equal((await GET(new Request("http://192.168.1.1:3000/api/own-browser"))).status, 403);
  for (const body of [{ action: "add", domain: "example.com" }, { action: "remove", id: EXISTING.id },
    { action: "sign-in", id: EXISTING.id, domain: EXISTING.domains[0] }, { action: "stop" }]) {
    assert.equal((await f.post(body, {})).status, 401);
    assert.equal((await f.post(body, { Origin: "https://other.example.com", "Sec-Fetch-Site": "cross-site" })).status, 403);
  }
  assert.equal(await readFile(f.file, "utf8"), before);
  assert.deepEqual(f.commands, []);
});

test("the off switch refuses all actions and the GET only returns settings and status", async t => {
  const f = await fixture(t, false);
  const before = await readFile(f.file, "utf8");
  const response = await GET(new Request(URL));
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { enabled: false, sites: [EXISTING], isOpen: false });
  for (const body of [{ action: "add", domain: "example.com" }, { action: "remove", id: EXISTING.id },
    { action: "sign-in", id: EXISTING.id, domain: EXISTING.domains[0] }, { action: "stop" }]) {
    assert.equal((await f.post(body)).status, 409);
  }
  assert.equal(await readFile(f.file, "utf8"), before);
  assert.deepEqual(f.commands, []);
});

test("bad hosts and malformed actions cannot change the allowlist or open a window", async t => {
  const f = await fixture(t);
  const before = await readFile(f.file, "utf8");
  for (const domain of ["localhost", "127.0.0.1", "8.8.8.8", "[::1]", "router.local", "a.localhost", "a.internal",
    "a.home.arpa", "intranet", "*", "a.*.example.com", "https://example.com", "example.com/a", "example.com:443", "user@example.com"]) {
    assert.equal((await f.post({ action: "add", domain })).status, 400, domain);
  }
  for (const body of [null, [], {}, { action: "add", domain: 42 }, { action: "stop", extra: true },
    { action: "sign-in", id: EXISTING.id, domain: "evil.example.com" }, { action: "sign-in", url: "https://music.example.com" }]) {
    assert.equal((await f.post(body)).status, 400);
  }
  assert.equal(await readFile(f.file, "utf8"), before);
  assert.deepEqual(f.commands, []);
});

test("add and remove atomically replace the file, preserve existing sites and keep concurrent additions", async t => {
  const f = await fixture(t);
  const original = await stat(f.file, { bigint: true });
  const responses = await Promise.all([
    f.post({ action: "add", domain: " MUSIC.YOUTUBE.COM ", label: "YouTube Music" }),
    f.post({ action: "add", domain: "*.example.net" }),
  ]);
  assert.deepEqual(responses.map(response => response.status), [200, 200]);
  assert.notEqual((await stat(f.file, { bigint: true })).ino, original.ino, "the file was replaced, not edited in place");
  const saved = await loadBrowserAllowlist(f.dir);
  assert.equal(saved.length, 3);
  assert.deepEqual(saved[0], EXISTING);
  const youtube = saved.find(site => site.domains.includes("music.youtube.com"));
  const wildcard = saved.find(site => site.domains.includes("*.example.net"));
  assert.equal(youtube?.label, "YouTube Music");
  assert.ok(wildcard);
  assert.equal((await f.post({ action: "add", domain: "music.youtube.com" })).status, 409);
  assert.equal((await f.post({ action: "remove", id: wildcard.id })).status, 200);
  assert.deepEqual(await loadBrowserAllowlist(f.dir), [EXISTING, youtube]);
  assert.deepEqual(await readdir(path.dirname(f.file)), [path.basename(f.file)]);
});

test("on Windows a locked allowlist refuses replacement, preserves the old file and cleans up the temporary file", { skip: process.platform !== "win32" }, async t => {
  const f = await fixture(t);
  const original = await readFile(f.file, "utf8");
  const reader = await open(f.file, "r");
  try {
    assert.equal((await f.post({ action: "add", domain: "example.com" })).status, 409);
    assert.equal(await reader.readFile("utf8"), original);
    assert.equal(await readFile(f.file, "utf8"), original);
    assert.deepEqual(await readdir(path.dirname(f.file)), [path.basename(f.file)]);
  } finally { await reader.close(); }
  assert.equal((await f.post({ action: "add", domain: "example.com" })).status, 200);
});

test("a malformed existing allowlist is never overwritten by an edit", async t => {
  const f = await fixture(t);
  await writeFile(f.file, "{unfinished");
  assert.equal((await f.post({ action: "add", domain: "example.com" })).status, 409);
  assert.equal(await readFile(f.file, "utf8"), "{unfinished");
});

test("manual sign-in uses the allowed domain, returns no page data and Stop closes that runtime browser", async t => {
  const f = await fixture(t);
  const opened = await f.post({ action: "sign-in", id: EXISTING.id, domain: EXISTING.domains[1] });
  assert.equal(opened.status, 200);
  assert.deepEqual(await opened.json(), { enabled: true, sites: [EXISTING], isOpen: true });
  assert.deepEqual(f.commands.slice(-2), [["open", "https://example.org/"], ["get", "url"]]);
  assert.equal(f.ownBrowser.isOpen, true);
  await assert.rejects(f.ownBrowser.read({}), /manual sign-in/);
  assert.equal((await f.post({ action: "stop" }, {})).status, 401);
  assert.equal(f.ownBrowser.isOpen, true);
  assert.deepEqual(await (await GET(new Request(URL))).json(), { enabled: true, sites: [EXISTING], isOpen: true });
  const stopped = await f.post({ action: "stop" });
  assert.equal(stopped.status, 200);
  assert.deepEqual(await stopped.json(), { enabled: true, sites: [EXISTING], isOpen: false });
  assert.deepEqual(f.commands.at(-1), ["close"]);
});

async function waitFor(condition: () => boolean) {
  const deadline = Date.now() + 3_000;
  while (!condition() && Date.now() < deadline) await setTimeout(10);
  assert.ok(condition(), "Browser or plan did not reach the expected state");
}

for (const source of ["voice", "HUD"]) {
  test(`panel Stop preserves a pending desktop plan and general ${source} Stop ends both`, async t => {
    const f = await fixture(t);
    await writeFile(path.join(f.dir, "config", "computer-allowlist.json"), JSON.stringify({
      apps: [{ id: "notes", label: "Notes", path: "C:\\Fake\\notes.exe", processName: "notes" }],
    }));
    const plans = f.bakshi.pcPlans;
    await plans.propose({ steps: [{ kind: "open_app", app: "notes", target: "Notes", expectedVisible: "Notes" }] });
    const pending = plans.view();
    assert.equal(pending?.phase, "pending");
    const signIn = { action: "sign-in", id: EXISTING.id, domain: EXISTING.domains[0] };
    assert.equal((await f.post(signIn)).status, 200);
    assert.equal((await f.post({ action: "stop" })).status, 200);
    assert.equal(f.ownBrowser.isOpen, false);
    assert.deepEqual(plans.view(), pending);

    assert.equal((await f.post(signIn)).status, 200);
    assert.equal(source === "voice" ? stopPcPlanFromVoice(Date.now()) : plans.stop(pending!.id), true);
    await waitFor(() => !f.ownBrowser.isOpen);
    assert.equal(plans.view()?.phase, "cancelled");
    assert.equal(f.ownBrowser.isOpen, false);
    assert.deepEqual(f.commands.at(-1), ["close"]);
  });
}

test("panel Stop cancels a running browser step and prevents later steps from opening another page", async t => {
  const f = await fixture(t);
  const plans = new PcPlanApproval(f.bakshi.config, new MemoryLogger(), new AppendOnlyActionLog(f.dir), undefined, f.ownBrowser);
  Object.assign(f.bakshi, { pcPlans: plans });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  f.holdOpen(async () => { entered.resolve(); await release.promise; });
  const step = { kind: "browser_open", url: "https://music.example.com/" };
  await plans.propose({ steps: [step, { ...step, url: step.url + "later" }] });
  plans.approve(plans.view()!.id, "whole");
  await entered.promise;
  const stopping = f.post({ action: "stop" });
  try {
    await waitFor(() => plans.view()?.phase === "finished");
    assert.deepEqual(plans.view()?.outcomes.map(outcome => outcome?.status), ["cancelled", "not_run"]);
  } finally {
    release.resolve();
  }
  assert.equal((await stopping).status, 200);
  assert.deepEqual(f.commands, [["open", step.url], ["close"]]);
  assert.equal(f.ownBrowser.isOpen, false);
});

test("Stop during sign-in cancels the late open and closes the window", async t => {
  const f = await fixture(t);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  f.holdOpen(async () => { entered.resolve(); await release.promise; });
  const opening = f.post({ action: "sign-in", id: EXISTING.id, domain: EXISTING.domains[0] });
  await entered.promise;
  const stopCalled = Promise.withResolvers<void>();
  const stop = f.ownBrowser.stop.bind(f.ownBrowser);
  t.mock.method(f.ownBrowser, "stop", () => { const result = stop(); stopCalled.resolve(); return result; });
  const stopping = f.post({ action: "stop" });
  await stopCalled.promise;
  release.resolve();
  assert.equal((await opening).status, 409);
  assert.equal((await stopping).status, 200);
  assert.equal(f.ownBrowser.isOpen, false);
  assert.deepEqual(f.commands.at(-1), ["close"]);
});

test("panel state projects only allowed site metadata and booleans, and suggestions are opt-in", () => {
  const state = parseOwnBrowserState({ enabled: true, isOpen: true, title: "PRIVATE_PAGE_TITLE", text: "PRIVATE_PAGE_TEXT",
    sites: [{ ...EXISTING, page: "PRIVATE_PAGE_URL" }] });
  assert.deepEqual(state, { enabled: true, isOpen: true, sites: [EXISTING] });
  assert.ok(state);
  const suggestions = suggestedBrowserSites(state);
  assert.deepEqual(suggestions.map(site => site.domain), ["music.youtube.com", "web.whatsapp.com", "mail.google.com"]);
  assert.deepEqual(state.sites, [EXISTING]);
  assert.deepEqual(suggestedBrowserSites({ ...state, enabled: false }), []);
  const added = { id: "gmail", label: "Gmail", domains: ["mail.google.com"] };
  assert.deepEqual(suggestedBrowserSites({ ...state, sites: [...state.sites, added] }).map(site => site.domain),
    ["music.youtube.com", "web.whatsapp.com"]);
  const allowed = { ...EXISTING, login: true, play: false, jobs: true, daily: true };
  assert.deepEqual(parseOwnBrowserState({ enabled: true, isOpen: false, sites: [allowed] })?.sites, [allowed], "every answer the owner gave shows");
  assert.equal(parseOwnBrowserState({ enabled: true, isOpen: "PRIVATE_PAGE_TEXT", sites: [] }), null);
  assert.equal(parseOwnBrowserState({ enabled: true, isOpen: true, sites: [{ ...EXISTING, domains: [42] }] }), null);
});

test("only the owner's own click in the HUD changes whether Bakshi may do jobs on a site", async t => {
  const f = await fixture(t);
  assert.equal((await f.post({ action: "jobs", id: "music", allowed: true }, {})).status, 401);
  assert.equal((await f.post({ action: "jobs", id: "nowhere", allowed: true })).status, 404);
  for (const jobs of [true, false]) {
    assert.equal((await f.post({ action: "jobs", id: "music", allowed: jobs })).status, 200);
    assert.equal((await loadBrowserAllowlist(f.dir)).find(({ id }) => id === "music")?.jobs, jobs);
  }
});

test("the HUD switch turns the browser on and off, survives a new start, and the off setting still wins", async t => {
  const f = await fixture(t);
  const previous = process.env.BAKSHI_OWN_BROWSER;
  const fresh = () => new OwnBrowser({ dataDir: f.dir, logger: new MemoryLogger(), actionLog: { append: async () => undefined } as never });
  t.after(() => { if (previous === undefined) delete process.env.BAKSHI_OWN_BROWSER; else process.env.BAKSHI_OWN_BROWSER = previous; });
  delete process.env.BAKSHI_OWN_BROWSER;
  assert.equal(fresh().enabled, false);
  assert.equal((await f.post({ action: "switch", enabled: true }, {})).status, 401);
  assert.equal((await f.post({ action: "switch", enabled: "yes" })).status, 400);
  assert.equal(fresh().enabled, false);
  assert.equal((await f.post({ action: "switch", enabled: true })).status, 200);
  assert.equal(fresh().enabled, true);
  process.env.BAKSHI_OWN_BROWSER = "off";
  assert.equal(fresh().enabled, false);
  process.env.BAKSHI_OWN_BROWSER = "on";
  assert.equal((await f.post({ action: "switch", enabled: false })).status, 200);
  assert.equal(fresh().enabled, false);
});
