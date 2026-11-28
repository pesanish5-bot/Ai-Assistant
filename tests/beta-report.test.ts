import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { promisify } from "node:util";
import { formatBetaReport, readBetaReport, summarizeBeta } from "../core/betaReport.ts";

const now = new Date(2026, 10, 28, 18);
const timing = (date: string, replyMs: number) => `${date} stage=speech_end_to_audio_write duration_ms=${replyMs}\n`;
const action = (decision: string, toolName = "dev.patch.apply", timestamp = now.toISOString()) => JSON.stringify({
  timestamp, decision, toolName, scope: "dev:patch:propose:secret-project", method: "authenticated_ui",
  risk: "consequential_write", payload: "C:/Private/transcript.txt", requestFingerprint: "private-fingerprint",
});

test("start-up report counts valid marks without treating them as voice replies", () => {
  const log = [
    "2026-11-27 17:00:00,000 stage=startup_ready duration_ms=9999",
    "2026-11-28 16:00:00,000 stage=startup_process_start duration_ms=0",
    "2026-11-28 16:00:01,000 stage=startup_stt_load duration_ms=300",
    "2026-11-28 16:00:02,000 stage=startup_tts_load duration_ms=370",
    "2026-11-28 16:00:02,100 stage=startup_warmup_done duration_ms=920",
    "2026-11-28 16:00:02,100 stage=startup_ready duration_ms=2100",
    "2026-11-28 16:00:03,000 stage=startup_ready duration_ms=2500",
    "2026-11-28 16:00:04,000 stage=startup_ready duration_ms=86400001",
    "2026-11-28 16:00:04,000 stage=startup_ready duration_ms=1000 private_fixture",
    "2026-11-28 16:00:04,000 stage=startup_other duration_ms=500",
  ].join("\n");
  const summary = summarizeBeta({ timings: log, actions: "", now, days: 1 });
  assert.deepEqual(summary.startup.startup_ready, { count: 2, medianMs: 2300, p95Ms: 2500 });
  assert.equal(summary.startup.startup_stt_load.medianMs, 300);
  assert.equal(summary.startup.startup_tts_load.medianMs, 370);
  assert.equal(summary.startup.startup_warmup_done.medianMs, 920);
  assert.equal(summary.voice.count, 0);
  const report = formatBetaReport(summary);
  assert.match(report, /## Start-up/);
  assert.match(report, /median 2\.30 s, p95 2\.50 s/);
  assert.doesNotMatch(report, /private_fixture|startup_other/);
});

test("period uses local calendar days, sessions split only after thirty minutes, and output counts turns by day", () => {
  const timings = timing("2026-11-28 00:30:00,001", 5000)
    + timing("2026-11-27 23:30:00,000", 1000)
    + timing("2026-11-28 00:00:00,000", 3000)
    + timing("2026-11-26 23:59:59,999", 9999)
    + timing("2026-11-28 18:00:00,001", 9999);
  const summary = summarizeBeta({ timings, actions: "", now, days: 2 });
  assert.deepEqual(summary.period, { from: "2026-11-27", to: "2026-11-28" });
  assert.equal(summary.activeDays, 2);
  assert.equal(summary.sessions, 2);
  assert.deepEqual(summary.turnsByDay, { "2026-11-27": 1, "2026-11-28": 2 });
  assert.deepEqual(summary.voice, {
    count: 3, medianMs: 3000, p95Ms: 5000, minMs: 1000, maxMs: 5000, earlyHits: 0, earlyAttempts: 0,
  });
});

test("even-count median averages the center; p95 is nearest rank", () => {
  const timings = Array.from({ length: 20 }, (_, i) =>
    timing("2026-11-28 10:00:00,000", (20 - i) * 100)).join("");
  const { voice } = summarizeBeta({ timings, actions: "", now, days: 1 });
  assert.equal(voice.medianMs, 1050);
  assert.equal(voice.p95Ms, 1900);
});

test("slow-turn section pairs adjacent completion metrics and counts standalone fillers without misclassifying a previous reply", () => {
  const stage = (name: string, value: number, second: string) =>
    "2026-11-28 10:00:" + second + ",000 stage=" + name + " duration_ms=" + value + "\n";
  const timings = [
    stage("mark_completion", 4400, "01") + stage("speech_end_to_audio_write", 4000, "01"),
    stage("speech_end_to_filler", 700, "01") + stage("mark_completion", 2000, "02") +
      stage("speech_end_to_audio_write", 1500, "02") + stage("mark_completion", 999, "03") +
      stage("speech_end_to_filler", 900, "03") + "untrusted transcript\n",
  ].join("");
  const summary = summarizeBeta({ timings, actions: "", now, days: 1 });
  assert.deepEqual(summary.slowTurns, {
    filler: { count: 2, medianMs: 800 },
    withFiller: { count: 1, medianMs: 4000, p95Ms: 4000 },
    withoutFiller: { count: 1, medianMs: 1500, p95Ms: 1500 },
  });
  const report = formatBetaReport(summary);
  assert.match(report, /## Slow turns/);
  assert.match(report, /2 samples, median 0\.80 s/);
  assert.match(report, /With filler: 1 turn.*median 4\.00 s, p95 4\.00 s/);
  assert.doesNotMatch(report, /untrusted transcript/);
});

test("each readiness target is inclusive and flips independently when missed", () => {
  function report(count: number, groups: number, center: number, tail: number) {
    const timings = Array.from({ length: count }, (_, i) => timing(
      `2026-11-28 0${6 + i % groups}:00:00,000`, i >= count - 2 ? tail : center,
    )).join("");
    return formatBetaReport(summarizeBeta({ timings, actions: "", now, days: 1 }));
  }
  const atThreshold = report(30, 3, 3000, 6000);
  for (const gate of [">= 30 turns", ">= 3 sessions", "median <= 3.0 s", "p95 <= 6.0 s"]) {
    assert.ok(atThreshold.includes(`✅ ${gate}`), gate);
  }
  assert.match(report(29, 3, 3000, 6000), /❌ >= 30 turns/);
  assert.match(report(30, 2, 3000, 6000), /❌ >= 3 sessions/);
  assert.match(report(30, 3, 3001, 6000), /❌ median <= 3\.0 s/);
  assert.match(report(30, 3, 3000, 6001), /❌ p95 <= 6\.0 s/);
});

test("reader joins adjacent rotations in order and reports only aggregate, allowlisted data", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ultron-beta-report-"));
  try {
    const voice = path.join(dir, "runtime");
    const state = path.join(dir, "state");
    await Promise.all([mkdir(voice), mkdir(state)]);
    const base = path.join(voice, "voice-timings.log");
    const old = timing("2026-11-27 07:00:00,000", 5000);
    const day1 = "2026-11-27 09:00:00,000";
    const day2 = "2026-11-28 12:00:00,000";
    await Promise.all([
      writeFile(base + ".3", old),
      writeFile(base + ".2", timing("2026-11-27 08:00:00,000", 4000)),
      writeFile(base + ".1", `${day1} stage=capture duration_ms=2000\r\n${day1} stage=stt_early_hit duration_ms=0\r\n`),
      writeFile(base, timing(day1, 2000) + `${day2} stage=capture duration_ms=2200\r\n${day2} stage=stt_early_miss duration_ms=0\r\n`
        + timing(day2, 3000) + `${day2} stage=transcript duration_ms=PRIVATE spoken sentence\r\n`),
      writeFile(path.join(state, "actions.log"), [
        ...["approved", "denied", "expired", "mismatch", "rejected"].map((decision) => action(decision)),
        action("approved", "computer.screen.look"),
        action("denied", "computer.secretproject.run"),
        action("rejected", "C:/Private/secret|\u001b[2J"),
        action("approved", "dev.patch.apply", "2026-11-01T00:00:00.000Z"),
        action("approved", "dev.patch.apply", "invalid timestamp"),
        action("future-decision"), "not-json", "null", "",
      ].join("\r\n")),
    ]);
    const summary = await readBetaReport(dir, 2, now);
    assert.equal(summary.voice.count, 4);
    assert.equal(summary.voice.earlyHits, 1);
    assert.equal(summary.voice.earlyAttempts, 2, "unmarked turns are not counted as misses");
    assert.equal(summary.approvals["dev.patch.apply"].denied, 1);
    assert.equal(summary.approvals["dev.patch.apply"].approved, 1);
    const report = formatBetaReport(summary);
    assert.match(report, /50\.0% \(1\/2 marked turns\)/);
    assert.match(report, /\| dev\.patch\.apply \| 1 \| 1 \| 1 \| 1 \| 1 \|/);
    assert.match(report, /\| computer\.screen\.look \| 1 \| 0 \| 0 \| 0 \| 0 \|/);
    assert.match(report, /\| Other tools \| 0 \| 1 \| 0 \| 0 \| 1 \|/);
    assert.match(report, /⚠️.*rejected.*mismatch/i);
    assert.doesNotMatch(report, /secretproject|secret-project|private-fingerprint|C:\/Private|PRIVATE spoken|authenticated_ui|not-json|future-decision|\u001b/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("CLI validates the reporting window and exits successfully without creating a missing data dir", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ultron-beta-cli-"));
  const missing = path.join(dir, "not-created");
  const { readdir } = await import("node:fs/promises");
  const cli = fileURLToPath(new URL("../scripts/beta-report.ts", import.meta.url));
  const exec = promisify(execFile);
  const run = (...args: string[]) => exec(process.execPath, [cli, ...args], {
    env: { ...process.env, ULTRON_DATA_DIR: missing }, timeout: 15000,
  });
  try {
    for (const args of [[], ["--days", "1"], ["--days", "90"]]) {
      const { stdout, stderr } = await run(...args);
      assert.match(stdout, /no data yet/i);
      assert.equal(stderr, "");
      assert.doesNotMatch(stdout, /✅/);
    }
    const badArgs = [["--days"], ["--days", "0"], ["--days", "91"], ["--days", "1.5"],
      ["--days", "1e1"], ["--days", "7", "extra"], ["--days", "private-value"]];
    for (const args of badArgs) {
      await assert.rejects(run(...args), (error: Error & { code?: number; stdout?: string; stderr?: string }) =>
        error.code === 2 && error.stdout === "" && /1.*90/.test(error.stderr ?? "") && !error.stderr?.includes("private-value"));
    }
    assert.deepEqual(await readdir(dir), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
