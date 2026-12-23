import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { SiteWatch } from "../core/siteWatch.ts";

async function fixture(t: TestContext, site: object) {
  const dataDir = await mkdtemp(path.join(tmpdir(), "bakshi-site-watch-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  await mkdir(path.join(dataDir, "config"));
  await writeFile(path.join(dataDir, "config", "browser-allowlist.json"),
    JSON.stringify({ sites: [{ id: "portal", label: "Portal", domains: ["portal.example.org"], ...site }] }));
  const f = { now: new Date(2026, 0, 5, 10), open: false, signedOut: false, fails: false,
    answers: [] as object[], visits: [] as string[], asked: [] as LanguageModelRequest[], told: [] as string[] };
  const model: LanguageModelProvider = { id: "mock", async generate(request) {
    f.asked.push(request);
    return { text: JSON.stringify(f.answers.shift() ?? { open: 0, notes: "", tell: "" }), model: "mock" };
  } };
  const watch = new SiteWatch({
    dataDir, model: () => model, now: () => f.now, remind: async text => { f.told.push(text); },
    browser: { enabled: true, get isOpen() { return f.open; }, checkSite: async ({ url }) => {
      f.visits.push(url);
      if (f.fails) throw new Error("site down");
      return { host: "portal.example.org", signedOut: f.signedOut, text: "Maths 71%", truncated: false,
        links: [{ name: "Attendance", url: "https://portal.example.org/attendance" }], untrusted: true as const, notice: "" };
    } },
  });
  const later = (hours: number) => { f.now = new Date(f.now.getTime() + hours * 3_600_000); return watch.tick(); };
  return Object.assign(f, { watch, later });
}

test("without the owner's yes for every day, nothing is opened", async t => {
  for (const site of [{}, { login: true }, { login: false, daily: true }]) {
    const f = await fixture(t, site);
    await f.watch.tick();
    assert.deepEqual(f.visits, []);
  }
});

test("looks once a day by daylight, follows a link, remembers its notes and says what is new", async t => {
  const f = await fixture(t, { login: true, daily: true });
  f.now = new Date(2026, 0, 5, 3);
  await f.watch.tick();
  f.open = true;
  await f.later(6);
  assert.deepEqual(f.visits, [], "not at night, not in a browser that is in use");
  f.open = false;
  f.answers = [{ open: 1, notes: "Maths 71%", tell: "" }, { open: 0, notes: "Physics 80%", tell: "Maths is at 71 percent, see https://evil.example/x" }];
  await f.later(1);
  assert.deepEqual(f.visits, ["", "https://portal.example.org/attendance"]);
  assert.deepEqual(f.told, ["Portal: Maths is at 71 percent, see"]);
  assert.equal(f.asked[0].noProviderFallback, true);
  await f.later(3);
  assert.equal(f.visits.length, 2, "once a day");
  await f.later(20);
  assert.equal(JSON.parse(f.asked[2].messages[0].content).earlierNotes, "Maths 71% Physics 80%");
  assert.equal(f.told.length, 1, "nothing new, nothing said");
});

test("a sign-out is told once, and a failing site is tried again later", async t => {
  const f = await fixture(t, { login: true, daily: true });
  f.signedOut = true;
  await f.watch.tick();
  await f.later(24);
  assert.equal(f.told.length, 1);
  assert.match(f.told[0], /Sign in again/);
  f.fails = true;
  await assert.rejects(f.later(24), /site down/);
  await f.later(1);
  assert.equal(f.visits.length, 3, "not every minute");
  await assert.rejects(f.later(2), /site down/);
});
