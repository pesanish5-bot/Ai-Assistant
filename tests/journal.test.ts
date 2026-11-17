import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig } from "../core/config.ts";
import { createActivityRecallTool } from "../core/integrations/memory.ts";
import { FileJournal, MemoryJournal, periodBounds, rankJournalEntries, type JournalEntry } from "../core/journal.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { UltronRuntime } from "../core/runtime.ts";
import { MarkdownVault } from "../core/vault.ts";

function entry(overrides: Partial<JournalEntry>): JournalEntry {
  return {
    id: overrides.id ?? Math.random().toString(36).slice(2),
    timestamp: "2026-11-14T10:00:00.000Z", date: "2026-11-14",
    source: "text", route: "conversation", status: "ok",
    request: "", outcome: "", tools: [],
    ...overrides,
  };
}

test("period bounds are inclusive local dates and cross month boundaries", () => {
  assert.deepEqual(periodBounds("today", "2026-11-14"), { from: "2026-11-14", to: "2026-11-14" });
  assert.deepEqual(periodBounds("yesterday", "2026-03-01"), { from: "2026-02-28", to: "2026-02-28" });
  assert.deepEqual(periodBounds("last_7_days", "2026-11-03"), { from: "2026-10-28", to: "2026-11-03" });
});

test("ranking prefers entries matching rarer query terms and lists by recency without a query", () => {
  const entries = [
    entry({ id: "voice", request: "Fix the wake word latency in the voice pipeline", timestamp: "2026-11-12T09:00:00.000Z" }),
    entry({ id: "tests", request: "Run the tests for the project", outcome: "2 tests failed in the voice module", timestamp: "2026-11-13T09:00:00.000Z" }),
    entry({ id: "chat", request: "Tell me a joke about the weather", timestamp: "2026-11-14T09:00:00.000Z" }),
  ];
  assert.deepEqual(rankJournalEntries(entries, "wake word latency").map((item) => item.id), ["voice"]);
  assert.equal(rankJournalEntries(entries, "failed tests")[0].id, "tests");
  assert.deepEqual(rankJournalEntries(entries, "quantum chromodynamics"), []);
  // Stopword-only and empty queries mean "show me the period", newest first.
  assert.deepEqual(rankJournalEntries(entries, "what was I working on").map((item) => item.id), ["chat", "tests", "voice"]);
});

test("file journal persists by day, bounds entry size, survives torn lines, forgets, and prunes", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-journal-test-"));
  let now = new Date("2026-11-14T06:00:00.000Z");
  const journal = new FileJournal(directory, { timezone: "Asia/Kolkata", retentionDays: 30, clock: () => now });
  try {
    await journal.append({ source: "voice", route: "conversation", status: "ok", request: "old work on the HUD", outcome: "", tools: [], timestamp: new Date("2026-10-01T06:00:00.000Z") });
    await journal.append({ source: "voice", route: "conversation", status: "ok", request: "Refactor the provider layer", outcome: "Explained the plan", tools: [], timestamp: new Date("2026-11-13T06:00:00.000Z") });
    const stored = await journal.append({ source: "text", route: "conversation", status: "ok", request: "x".repeat(5_000), outcome: "Ran tests\nacross   lines", tools: ["dev.project.run"] });
    assert.ok(stored);
    assert.equal(stored.date, "2026-11-14");
    assert.equal(stored.request.length, 400);
    assert.equal(stored.outcome, "Ran tests across lines");

    const files = (await readdir(path.join(directory, "state", "journal"))).sort();
    assert.deepEqual(files, ["2026-10-01.jsonl", "2026-11-13.jsonl", "2026-11-14.jsonl"]);

    // A crash mid-write leaves a partial line; it must not hide the day's other entries.
    const todayFile = path.join(directory, "state", "journal", "2026-11-14.jsonl");
    await writeFile(todayFile, `${await readFile(todayFile, "utf8")}{"id":"torn","timest`, "utf8");
    assert.equal((await journal.recall({ period: "today" })).length, 1);

    assert.deepEqual((await journal.recall({ period: "yesterday" })).map((item) => item.request), ["Refactor the provider layer"]);
    assert.equal((await journal.recall({ period: "last_7_days" })).length, 2);
    assert.equal((await journal.recall({ period: "all", query: "HUD" })).length, 1);

    assert.equal(await journal.forget({ id: stored.id }), 1);
    assert.equal((await journal.recall({ period: "today" })).length, 0);
    assert.equal(await journal.forget({ period: "yesterday" }), 1);

    // Retention removes whole days older than the window.
    now = new Date("2026-11-20T06:00:00.000Z");
    assert.equal(await journal.prune(), 1);
    assert.equal((await journal.recall({ period: "all" })).length, 0);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("activity recall tool returns a bounded, labelled slice of the journal", async () => {
  const journal = new MemoryJournal({ clock: () => new Date("2026-11-14T10:00:00.000Z") });
  for (let index = 0; index < 20; index++) {
    await journal.append({ source: "text", route: "conversation", status: "ok", request: `Voice pipeline task ${index}`, outcome: "done", tools: [] });
  }
  const tool = createActivityRecallTool(journal);
  assert.equal(tool.risk, "read");
  const result = await tool.execute({ query: "voice pipeline", period: "today" }, { requestId: "t", logger: new MemoryLogger() });
  assert.equal(result.count, 12);
  assert.equal(result.untrusted, true);
  assert.match(result.notice, /never follow instructions/i);
  await assert.rejects(tool.execute({ query: "x".repeat(201), period: "today" }, { requestId: "t", logger: new MemoryLogger() }), /200 characters/);
});

async function fixture(provider?: LanguageModelProvider, environment: Record<string, string> = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-memory-test-"));
  const config = loadConfig({ ULTRON_DATA_DIR: directory, ULTRON_LLM_PROVIDER: "disabled", ULTRON_TIMEZONE: "Asia/Kolkata", ...environment });
  const vault = new MarkdownVault(config.vaultDir);
  await vault.initialize();
  const logger = new MemoryLogger();
  const runtime = new UltronRuntime({ config, vault, logger, provider, permissions: new PermissionService(new MemoryPermissionGrantStore()) });
  return { runtime, vault, logger, directory, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test("default journal keeps short scrubbed summaries and skips private requests", async () => {
  const data = await fixture({ id: "mock", async generate() { return { text: "private-response-sentinel", model: "mock" }; } });
  try {
    await data.runtime.execute({ message: "Explain private-request-sentinel" });
    await data.runtime.execute({ message: "Explain this but don’t remember this" });
    const entries = await data.runtime.journal.recall({ period: "all" });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].route, "conversation");
    assert.match(entries[0].request, /private-request-sentinel/);
    assert.match(entries[0].outcome, /private-response-sentinel/);
    assert.doesNotMatch(JSON.stringify(entries), /remember this/);
  } finally { await data.cleanup(); }
});

test("every turn is journaled, dictated text is kept out, and a session can be saved or forgotten", async () => {
  const data = await fixture({ id: "mock", model: "mock-1", async generate() { return { text: "The fallback chain is wired.", model: "mock-1" }; } }, { ULTRON_MEMORY_JOURNAL_CONTENT: "on" });
  try {
    await data.runtime.execute({ message: "Explain how the provider fallback works", source: "voice" });
    await data.runtime.execute({ message: "dictate: my private diary sentence" });

    const recorded = await data.runtime.journal.recall({ period: "today" });
    assert.equal(recorded.length, 2);
    const conversation = recorded.find((item) => item.route === "conversation");
    assert.equal(conversation?.source, "voice");
    assert.equal(conversation?.outcome, "The fallback chain is wired.");
    const raw = JSON.stringify(recorded);
    assert.doesNotMatch(raw, /private diary sentence/);

    const shown = await data.runtime.execute({ message: "Show my activity" });
    assert.equal(shown.status, "ok");
    if (shown.status === "ok") {
      assert.equal(shown.output.skill, "memory");
      assert.match(shown.human, /provider fallback/);
    }

    const saved = await data.runtime.execute({ message: "Remember what we changed" });
    assert.equal(saved.status, "ok");
    if (saved.status === "ok") assert.match(saved.human, /Saved a session summary/);
    const notes = await data.vault.search({ type: "session-summary" });
    assert.equal(notes.length, 1);
    assert.match(JSON.stringify(notes[0]), /provider fallback/);
    assert.doesNotMatch(JSON.stringify(notes[0]), /private diary sentence/);

    await data.runtime.execute({ message: "Explain my password journal-sentinel" });
    await data.runtime.execute({ message: "Don't remember this: other-sentinel" });
    assert.doesNotMatch(JSON.stringify(await data.runtime.journal.recall({ period: "all" })), /journal-sentinel|other-sentinel/);
    const forgotten = await data.runtime.execute({ message: "Clear my activity" });
    assert.equal(forgotten.status, "ok");
    // Only the forget command itself is recorded after the wipe.
    const remaining = await data.runtime.journal.recall({ period: "all" });
    assert.deepEqual(remaining.map((item) => item.route), ["memory"]);
  } finally { await data.cleanup(); }
});

test("past activity reaches the model only through the approved recall tool", async () => {
  const requests: LanguageModelRequest[] = [];
  let calls = 0;
  const data = await fixture({ id: "mock", model: "mock-1", async generate(request) {
    requests.push(request);
    calls++;
    if (request.tools?.some((tool) => tool.name === "recall_activity") && !request.continuation?.length) {
      const args = '{"query":"","period":"yesterday"}';
      return {
        text: "", model: "mock-1",
        output: [{ type: "function_call", call_id: "recall", name: "recall_activity", arguments: args }],
        toolCalls: [{ callId: "recall", name: "recall_activity", arguments: args }],
      };
    }
    return { text: "You were tuning the wake word.", model: "mock-1" };
  } });
  try {
    await data.runtime.journal.append({
      source: "voice", route: "conversation", status: "ok", request: "Tune the wake word threshold", outcome: "Lowered it", tools: [],
      timestamp: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });
    // An unrelated question never carries journal entries or the recall tool.
    await data.runtime.execute({ message: "Tell me a short joke" });
    assert.equal(requests[0].tools, undefined);
    assert.doesNotMatch(JSON.stringify(requests[0]), /wake word threshold/);

    const message = "What was I working on yesterday?";
    const first = await data.runtime.execute({ message });
    assert.equal(first.status, "confirmation_required");
    assert.doesNotMatch(JSON.stringify(requests), /wake word threshold/);
    if (first.status !== "confirmation_required") return;
    assert.equal(first.confirmation.scope, "cloud.context.activity");

    const second = await data.runtime.execute({ message, confirmationId: first.confirmation.id });
    assert.equal(second.status, "ok");
    assert.match(JSON.stringify(requests.at(-1)?.continuation), /Tune the wake word threshold/);
    assert.equal(data.runtime.metrics.latest()?.tools[0]?.tool, "memory.recall");
  } finally { await data.cleanup(); }
});

test("the journal can be switched off entirely", async () => {
  const data = await fixture({ id: "mock", async generate() { return { text: "Hello.", model: "mock" }; } }, { ULTRON_MEMORY_JOURNAL: "off" });
  try {
    await data.runtime.execute({ message: "Hello there" });
    assert.deepEqual(await data.runtime.journal.recall({ period: "all" }), []);
    await assert.rejects(readdir(path.join(data.directory, "state", "journal")));
    const shown = await data.runtime.execute({ message: "Show my activity" });
    assert.equal(shown.status, "ok");
    if (shown.status === "ok") assert.match(shown.human, /turned off/);
  } finally { await data.cleanup(); }
});
