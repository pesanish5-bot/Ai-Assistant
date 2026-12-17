import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { AppendOnlyActionLog } from "../core/actionLog.ts";
import { parseRecentApprovals, readRecentApprovals } from "../core/recentApprovals.ts";
import { GET } from "../app/api/permissions/recent/route.ts";

const row = (decision: string, toolName = "computer.clipboard.read", offset = 0, challengeId = "private-challenge") => JSON.stringify({
  timestamp: new Date(Date.UTC(2026, 10, 28, 14, 0, offset)).toISOString(),
  toolName, decision, scope: "secret:my-private-project", inputDigest: "private-digest",
  requestFingerprint: "private-fingerprint", challengeId,
});

test("the parser joins only later results with the matching approved challenge", () => {
  const result = (challengeId: string, outcome: string, step?: number) => JSON.stringify({
    timestamp: "2026-11-28T14:01:00.000Z", challengeId, outcome, step, reason: "private-reason",
  });
  const recent = parseRecentApprovals([
    row("approved", "computer.app.open", 0, "tool"),
    row("approved", "computer.pc_plan", 1, "plan"),
    row("denied", "dev.patch.undo", 2, "denied"),
    row("approved", "dev.patch.apply", 3, "legacy"),
    result("tool", "done"),
    result("plan", "failed", 2), result("plan", "done", 1), result("plan", "cancelled", 3),
    result("denied", "done"), result("legacy", "private-outcome"), result("other", "done"),
  ].join("\n"));
  assert.deepEqual(recent.map(({ timestamp, ...entry }) => entry), [
    { tool: "Patch", decision: "Approved" },
    { tool: "Undo patch", decision: "Denied" },
    { tool: "PC plan", decision: "Approved", steps: [
      { step: 1, outcome: "Done" }, { step: 2, outcome: "Failed" }, { step: 3, outcome: "Cancelled" },
    ] },
    { tool: "Open app", decision: "Approved", outcome: "Done" },
  ]);
});

test("only the ten newest valid friendly labels, times and decisions leave the log parser", () => {
  const rows = Array.from({ length: 9 }, (_, i) => row("approved", "computer.screen.look", i));
  rows.push(row("denied", "computer.clipboard.read", 10), row("expired", "computer.ui.act", 11),
    row("rejected", "private/tool-name", 12), row("mismatch", "computer.window.read", 13),
    row("invalid"), '{"timestamp":"invalid"}', "partial text");
  const recent = parseRecentApprovals(rows.join("\r\n"));
  assert.equal(recent.length, 10);
  assert.deepEqual(recent.slice(0, 4).map((entry) => [entry.tool, entry.decision]), [
    ["Window text", "Not confirmed"], ["Other", "Not confirmed"], ["Click/type", "Expired"], ["Clipboard", "Denied"],
  ]);
  assert.equal(recent[0].timestamp, "2026-11-28T14:00:13.000Z");
  assert.deepEqual(Object.keys(recent[0]).sort(), ["decision", "timestamp", "tool"]);
  assert.doesNotMatch(JSON.stringify(recent), /private|scope|digest|fingerprint|challenge|tool-name/i);
});

test("reader drops a broken first or last line and never goes past the fixed 64 KiB tail", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-recent-"));
  try {
    assert.deepEqual(await readRecentApprovals(dir), []);
    await mkdir(path.join(dir, "state"));
    await writeFile(path.join(dir, "state", "actions.log"), row("approved", "computer.app.open") + "\n"
      + "x".repeat(66_000) + "\n" + row("denied") + "\n" + row("approved", "dev.patch.apply"));
    const result = await readRecentApprovals(dir);
    assert.deepEqual(result.map((entry) => [entry.tool, entry.decision]), [["Clipboard", "Denied"]]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("a failed append does not prevent later results from being written", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-action-log-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const state = path.join(dir, "state");
  await writeFile(state, "");
  const log = new AppendOnlyActionLog(dir);
  const result = { timestamp: "2026-11-28T14:00:01.000Z", challengeId: "example", outcome: "done", reason: "completed" } as const;
  await assert.rejects(log.append(result));
  await unlink(state);
  await log.append(result);
  assert.equal(await readFile(path.join(state, "actions.log"), "utf8"), JSON.stringify(result) + "\n");
});

test("recent approvals route authorizes first, is no-store, and never exposes private log fields", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-recent-api-"));
  const old = process.env.BAKSHI_DATA_DIR;
  process.env.BAKSHI_DATA_DIR = dir;
  try {
    await mkdir(path.join(dir, "state"));
    const file = path.join(dir, "state", "actions.log");
    const approved = row("approved", "dev.patch.apply") + "\n";
    await writeFile(file, approved);
    const result = {
      timestamp: "2026-11-28T14:00:01.000Z", challengeId: "private-challenge",
      outcome: "failed", reason: "tool_timeout",
    } as const;
    await new AppendOnlyActionLog(dir).append(result);
    assert.equal(await readFile(file, "utf8"), approved + JSON.stringify(result) + "\n");
    const response = await GET(new Request("http://localhost:3000/api/permissions/recent"));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.deepEqual(body.recent, [{
      timestamp: "2026-11-28T14:00:00.000Z", tool: "Patch", decision: "Approved", outcome: "Failed",
    }]);
    assert.doesNotMatch(JSON.stringify(body), /private|challenge|fingerprint|scope|digest/i);
    const denied = await GET(new Request("http://example.invalid/api/permissions/recent"));
    assert.ok(!denied.ok);
    assert.doesNotMatch(await denied.text(), /2026-11-28|Patch/);
  } finally {
    if (old === undefined) delete process.env.BAKSHI_DATA_DIR;
    else process.env.BAKSHI_DATA_DIR = old;
    await rm(dir, { recursive: true, force: true });
  }
});

test("the HUD fetches approvals on mount and resolution, offers no write action, and polls at most every 30 seconds", async () => {
  const source = await readFile(new URL("../components/HudStatusPanels.tsx", import.meta.url), "utf8");
  assert.match(source, /fetch\("\/api\/permissions\/recent", \{ cache: "no-store", headers: deviceAuthHeaders\(\)/);
  assert.match(source, /loadApprovals\(\);/);
  assert.match(source, /addEventListener\(WRITE_RESOLVED_EVENT, loadApprovals\)/);
  assert.match(source, /setInterval\(loadApprovals, 30_000\)/);
  assert.match(source, /<summary>Recent approvals<\/summary>/);
  assert.match(source, /entry\.outcome/);
  assert.match(source, /entry\.steps\?\.map/);
});
