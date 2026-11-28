import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TEST_CHECKS, TEST_CHECK_NOTE_LIMIT, isTestCheckId, type TestCheckId, type TestCheckMark, type TestCheckRecords } from "../lib/testChecklist.ts";

type ChecklistPatch = { id: TestCheckId; status: "reset" }
  | { id: TestCheckId; status: TestCheckMark; note?: string };

export function parseChecklistPatch(value: unknown): ChecklistPatch | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { id, status, note } = value as Record<string, unknown>;
  const keys = Object.keys(value);
  if (!isTestCheckId(id) || keys.some(key => key !== "id" && key !== "status" && key !== "note")) return null;
  if (status === "reset") return keys.length === 2 ? { id, status } : null;
  if ((status !== "pass" && status !== "fail") || (note !== undefined && (typeof note !== "string" || note.length > TEST_CHECK_NOTE_LIMIT))) return null;
  return { id, status, ...(typeof note === "string" ? { note: note.trim() } : {}) };
}

export function readTestChecklist(dataDir: string): TestCheckRecords {
  const file = join(dataDir, "state", "test-checklist.json");
  let value: unknown;
  try { value = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8")); }
  catch { return {}; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const records: TestCheckRecords = {};
  for (const { id } of TEST_CHECKS) {
    const row = (value as Record<string, unknown>)[id];
    if (!row || typeof row !== "object") continue;
    const { status, note, at } = row as Record<string, unknown>;
    if ((status === "pass" || status === "fail") && typeof note === "string" && note.length <= TEST_CHECK_NOTE_LIMIT
        && typeof at === "string" && Number.isFinite(Date.parse(at))) records[id] = { status, note, at };
  }
  return records;
}

export function writeTestChecklist(dataDir: string, patch: ChecklistPatch, now = new Date()): TestCheckRecords {
  const next = readTestChecklist(dataDir);
  if (patch.status === "reset") delete next[patch.id];
  else next[patch.id] = { status: patch.status, note: patch.note ?? next[patch.id]?.note ?? "", at: now.toISOString() };
  const stateDir = join(dataDir, "state");
  const target = join(stateDir, "test-checklist.json");
  const temporary = join(stateDir, "test-checklist." + randomUUID() + ".tmp");
  mkdirSync(stateDir, { recursive: true });
  try {
    writeFileSync(temporary, JSON.stringify(next) + "\n", { encoding: "utf8", mode: 0o600, flag: "wx" });
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
  return next;
}

export function checklistCounts(records: TestCheckRecords = {}) {
  let passed = 0;
  const failures: TestCheckId[] = [];
  for (const { id } of TEST_CHECKS) {
    if (records[id]?.status === "pass") passed++;
    else if (records[id]?.status === "fail") failures.push(id);
  }
  return { passed, failed: failures.length, unchecked: TEST_CHECKS.length - passed - failures.length, failures };
}
