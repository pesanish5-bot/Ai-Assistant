import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { GET, POST } from "../app/api/test-checklist/route.ts";
import { formatBetaReport, readBetaReport } from "../core/betaReport.ts";
import { TEST_CHECKS } from "../lib/testChecklist.ts";

test("checklist writes require HUD trust, allow only known checks, and save or reset the owner note", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bakshi-checklist-"));
  const old = process.env.BAKSHI_DATA_DIR;
  process.env.BAKSHI_DATA_DIR = dir;
  const url = "http://localhost:3000/api/test-checklist";
  const hud = { Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-origin" };
  const post = (body: unknown, headers: Record<string, string> = hud) =>
    POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
  try {
    const empty = await GET(new Request(url));
    assert.equal(empty.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await empty.json(), { checks: {} });
    assert.equal((await post({ id: "speaking-orb", status: "fail" }, {})).status, 401);
    assert.equal((await post({ id: "speaking-orb", status: "reset" }, { Origin: "https://outside.invalid" })).status, 403);
    for (const invalid of [
      { id: "unsupported", status: "pass" }, { id: "constructor", status: "pass" },
      { id: "speaking-orb", status: "unknown" }, { id: "speaking-orb", status: "pass", note: "a".repeat(201) },
      { id: "speaking-orb", status: "pass", time: "future" }, { id: "speaking-orb", status: "reset", note: "not saved" },
    ]) assert.equal((await post(invalid)).status, 400);
    const saved = await post({ id: "speaking-orb", status: "fail", note: "Private fixture, never print this" });
    assert.equal(saved.status, 200);
    assert.equal(saved.headers.get("Cache-Control"), "no-store");
    assert.equal((await post({ id: "slow-filler", status: "pass", note: "a".repeat(200) })).status, 200);
    const marked = (await (await GET(new Request(url))).json()).checks;
    assert.deepEqual(Object.keys(marked).sort(), ["slow-filler", "speaking-orb"]);
    assert.equal(marked["speaking-orb"].status, "fail");
    assert.equal(marked["speaking-orb"].note, "Private fixture, never print this");
    assert.ok(Number.isFinite(Date.parse(marked["speaking-orb"].at)));
    const disk = JSON.parse(await readFile(join(dir, "state", "test-checklist.json"), "utf8"));
    assert.deepEqual(disk, marked, "only marks, not the static checklist, are persisted");

    const report = formatBetaReport(await readBetaReport(dir, 7));
    assert.match(report, /## Checklist/);
    assert.ok(report.includes("1 passed · 1 failed · " + (TEST_CHECKS.length - 2) + " not checked"));
    assert.match(report, /Failed: speaking-orb/);
    assert.doesNotMatch(report, /Private fixture|a{50}/);

    const reset = await post({ id: "speaking-orb", status: "reset" });
    assert.equal(reset.status, 200);
    assert.equal("speaking-orb" in (await reset.json()).checks, false);
  } finally {
    if (old === undefined) delete process.env.BAKSHI_DATA_DIR; else process.env.BAKSHI_DATA_DIR = old;
    await rm(dir, { recursive: true, force: true });
  }
});

test("HUD checklist has keyboard controls, a bounded note, and the live test steps", async () => {
  assert.equal(new Set(TEST_CHECKS.map(check => check.id)).size, TEST_CHECKS.length);
  const prompts = TEST_CHECKS.map(check => check.label).join("\n");
  for (const words of [/One moment/, /Okay, cancelled/, /Onyx/, /Hindi/, /repeat/i, /clipboard/i]) assert.match(prompts, words);
  const panel = await readFile(new URL("../components/hud/TestChecklistPanel.tsx", import.meta.url), "utf8");
  const hud = await readFile(new URL("../components/HudStatusPanels.tsx", import.meta.url), "utf8");
  assert.match(hud, /<TestChecklistPanel\s*\/>/);
  assert.match(panel, /<summary>\{WORKSHEET_TITLE\}<\/summary>[\s\S]*<summary>Earlier checks<\/summary>/);
  assert.match(panel, /maxLength=\{TEST_CHECK_NOTE_LIMIT\}/);
  assert.match(panel, /aria-pressed/);
  assert.match(panel, /✓ Pass/);
  assert.match(panel, /✗ Fail/);
  assert.match(panel, />Reset<\/button>/);
});
