import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseVoiceTimings, readVoiceLatency, summarizeVoiceTimings } from "../core/voiceLatency.ts";

const empty = { last: null, medianReplyMs: null, count: 0, earlyHits: 0 };
const line = (stage: string, ms: number | string, seconds = 0) => `2026-11-27 17:08:${String(seconds).padStart(2, "0")},474 stage=${stage} duration_ms=${ms}\n`;
const turn = (reply: number, seconds = 0, early: "hit" | "miss" = "hit") =>
  line("capture", 2000, seconds) + line(`stt_early_${early}`, 0, seconds) + line("transcription", 53, seconds) + line("speech_end_to_audio_write", reply, seconds);

test("the brief's sample produces a reply without borrowing later transcription lines", () => {
  const sample = "2026-11-27 17:08:27,474 stage=speech_end_to_audio_write duration_ms=2863\n"
    + "2026-11-27 17:08:22,989 stage=transcription duration_ms=553\n"
    + "2026-11-27 17:08:22,990 stage=stt_early_hit duration_ms=0\n";
  assert.deepEqual(parseVoiceTimings(sample), [{ at: new Date(2026, 10, 27, 17, 8, 27, 474).getTime(), replyMs: 2863, transcriptionMs: null, early: null }]);
});

test("real logger shape associates the nearest preceding markers with their own capture", () => {
  const log = line("capture", 2201) + line("end_silence_observed", 800) + line("mark_last_user_speech", 1401)
    + line("stt_early_miss", 0) + line("transcription", 553) + line("transcription", 107)
    + line("stt_early_hit", 0) + line("core_first_delta", 1000) + line("speech_end_to_audio_write", 2863, 3)
    + line("tts_and_playback", 5200, 6) + line("capture", 2500, 8) + line("speech_end_to_audio_write", 3000, 11)
    + line("capture", 500, 12) + line("transcription", 25, 12);
  const turns = parseVoiceTimings(log);
  assert.equal(turns.length, 2, "unfinished/failed captures do not create turns");
  assert.deepEqual(turns.map(({ replyMs, transcriptionMs, early }) => ({ replyMs, transcriptionMs, early })), [
    { replyMs: 2863, transcriptionMs: 107, early: "hit" },
    { replyMs: 3000, transcriptionMs: null, early: null },
  ]);
  assert.ok(turns[0].at < turns[1].at);
});

test("malformed, injected, unknown, out-of-range and impossible-date lines are ignored", () => {
  const bad = [
    line("<script>", 1), line("transcript", "private conversation"), line("speech_end_to_audio_write", -1),
    line("speech_end_to_audio_write", 120001), line("speech_end_to_audio_write", "999999999999999999999999"),
    line("speech_end_to_audio_write", "1.5"), line("speech_end_to_audio_write", "+100"),
    line("speech_end_to_audio_write", "1 extra=private"), "private: " + line("speech_end_to_audio_write", 1),
    line("speech_end_to_audio_write", 1).replace("2026-11-27", "2026-02-30"),
    line("speech_end_to_audio_write", 1).replace("17:08:00", "25:08:00"),
    line("speech_end_to_audio_write", 1).replace("2026-11-27", "2026-13-27"),
  ].join("");
  assert.deepEqual(parseVoiceTimings(bad), []);
  const parsed = parseVoiceTimings((bad + turn(120000, 2, "miss") + turn(0, 5)).replaceAll("\n", "\r\n"));
  assert.equal(parsed.length, 2);
  assert.deepEqual(Object.keys(parsed[0]).sort(), ["at", "early", "replyMs", "transcriptionMs"]);
  assert.equal(parsed[0].early, "miss");
  assert.equal(parsed[1].replyMs, 0);
  assert.ok(!JSON.stringify(parsed).includes("private"));
});

test("summaries calculate odd/even medians, newest limits and early hits without mutating turns", () => {
  const turns = parseVoiceTimings(turn(4000, 0) + turn(1000, 1, "miss") + turn(3000, 2) + turn(2000, 3));
  const original = structuredClone(turns);
  assert.deepEqual(summarizeVoiceTimings([]), empty);
  assert.deepEqual(summarizeVoiceTimings(turns), { last: turns[3], medianReplyMs: 2500, count: 4, earlyHits: 3 });
  assert.deepEqual(summarizeVoiceTimings(turns, 3), { last: turns[3], medianReplyMs: 2000, count: 3, earlyHits: 2 });
  assert.deepEqual(summarizeVoiceTimings(turns, 1), { last: turns[3], medianReplyMs: 2000, count: 1, earlyHits: 1 });
  assert.deepEqual(summarizeVoiceTimings(turns, 0), empty);
  assert.deepEqual(summarizeVoiceTimings(turns, -1), empty);
  assert.deepEqual(turns, original);
  assert.equal(summarizeVoiceTimings(parseVoiceTimings(Array.from({ length: 12 }, (_, i) => turn(i * 100, i)).join(""))).count, 10);
});

async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-latency-"));
  const runtime = path.join(dir, "runtime");
  await mkdir(runtime);
  return { dir, file: path.join(runtime, "voice-timings.log"), cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test("reader handles missing, malformed and non-regular files without throwing", async () => {
  const f = await fixture();
  try {
    assert.deepEqual(await readVoiceLatency(f.dir), empty);
    await writeFile(f.file, "private text\n" + line("speech_end_to_audio_write", "bad"));
    assert.deepEqual(await readVoiceLatency(f.dir), empty);
    await rm(f.file); await mkdir(f.file);
    assert.deepEqual(await readVoiceLatency(f.dir), empty);
  } finally { await f.cleanup(); }
});

test("reader takes only 64 KiB, discards a cut first line and incomplete final writes", async () => {
  const f = await fixture();
  try {
    const fakeFirst = line("speech_end_to_audio_write", 1);
    const valid = turn(2863, 7);
    const partial = line("speech_end_to_audio_write", 99, 9).trimEnd();
    const tail = fakeFirst + "x".repeat(65536 - fakeFirst.length - 1 - valid.length - partial.length) + "\n" + valid + partial;
    assert.equal(Buffer.byteLength(tail), 65536);
    await writeFile(f.file, turn(90000) + "private-prefix-without-newline:" + tail);
    const summary = await readVoiceLatency(f.dir);
    assert.equal(summary.count, 1);
    assert.equal(summary.last?.replyMs, 2863);
    assert.equal(summary.last?.transcriptionMs, 53);
    assert.equal(summary.medianReplyMs, 2863);
    assert.ok(!JSON.stringify(summary).includes("private"));
  } finally { await f.cleanup(); }
});

test("rotation adds older turns and preserves a capture split between .1 and current", async () => {
  const f = await fixture();
  try {
    await writeFile(f.file + ".1", turn(4000, 0, "miss") + line("capture", 1000, 3) + line("stt_early_hit", 0, 3));
    await writeFile(f.file, line("transcription", 8, 3) + line("speech_end_to_audio_write", 2000, 4));
    const summary = await readVoiceLatency(f.dir);
    assert.equal(summary.count, 2);
    assert.equal(summary.medianReplyMs, 3000);
    assert.equal(summary.earlyHits, 1);
    assert.equal(summary.last?.transcriptionMs, 8);
    assert.equal(summary.last?.early, "hit");
    await writeFile(f.file, Array.from({ length: 12 }, (_, i) => turn(1000, i + 10)).join(""));
    assert.equal((await readVoiceLatency(f.dir)).count, 10);
    assert.equal((await readVoiceLatency(f.dir)).medianReplyMs, 1000);
  } finally { await f.cleanup(); }
});

test("a truncated current tail cannot borrow transcription across the omitted gap", async () => {
  const f = await fixture();
  try {
    await writeFile(f.file + ".1", turn(4000, 0) + line("capture", 1000, 1) + line("transcription", 999, 1));
    await writeFile(f.file, "x".repeat(70000) + "\n" + line("speech_end_to_audio_write", 3000, 4));
    const summary = await readVoiceLatency(f.dir);
    assert.equal(summary.count, 2);
    assert.equal(summary.last?.replyMs, 3000);
    assert.equal(summary.last?.transcriptionMs, null);
    assert.equal(summary.last?.early, null);
    await writeFile(f.file, "");
    await writeFile(f.file + ".1", turn(90000) + "x".repeat(70000) + "\n" + turn(2000, 2));
    assert.equal((await readVoiceLatency(f.dir)).count, 1, "the rotated file has the same 64 KiB read cap");
  } finally { await f.cleanup(); }
});

test("latency GET uses the existing HTTP authorization, returns only a summary, and disables caching", async () => {
  const { GET, ...exports } = await import("../app/api/voice/latency/route.ts");
  const { GET: tuningGet } = await import("../app/api/voice/tuning/route.ts");
  assert.equal("POST" in exports, false);
  assert.equal("DELETE" in exports, false);
  const f = await fixture();
  const prior = process.env.BAKSHI_DATA_DIR;
  process.env.BAKSHI_DATA_DIR = f.dir;
  try {
    for (const request of [
      new Request("http://localhost:3000/api/voice/latency", { headers: { Origin: "https://untrusted.example" } }),
      new Request("http://localhost:3000/api/voice/latency", { headers: { "Sec-Fetch-Site": "cross-site" } }),
      new Request("http://192.168.1.10:3000/api/voice/latency"),
      new Request("http://100.64.1.2:3000/api/voice/latency"),
    ]) {
      const denied = await GET(request);
      const existing = await tuningGet(request);
      assert.equal(denied.status, existing.status);
      assert.ok(denied.status === 401 || denied.status === 403);
      assert.deepEqual(await denied.json(), await existing.json());
    }
    const local = () => new Request("http://localhost:3000/api/voice/latency?file=private.txt", { headers: { Origin: "http://localhost:3000" } });
    assert.deepEqual(await (await GET(local())).json(), empty);
    await writeFile(f.file, "private conversation never returned\n" + turn(2863));
    const response = await GET(local());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const summary = await response.json();
    assert.deepEqual(summary, await readVoiceLatency(f.dir));
    assert.deepEqual(Object.keys(summary).sort(), ["count", "earlyHits", "last", "medianReplyMs"]);
    assert.equal(summary.last?.replyMs, 2863);
    assert.ok(!JSON.stringify(summary).includes("private"));
    assert.equal(await readFile(f.file, "utf8"), "private conversation never returned\n" + turn(2863), "GET does not alter the log");
  } finally {
    if (prior === undefined) delete process.env.BAKSHI_DATA_DIR; else process.env.BAKSHI_DATA_DIR = prior;
    await f.cleanup();
  }
});

test("HUD keeps a read-only reply row with a timing hint and a cancelable end-of-speech refresh", async () => {
  const source = await readFile(new URL("../components/HudStatusPanels.tsx", import.meta.url), "utf8");
  assert.match(source, /label="Reply time"/);
  assert.match(source, /From the end of your speech to Bakshi's first sound, last 10 voice turns/);
  assert.match(source, /No voice turns yet/);
  assert.match(source, /Reply time unavailable/);
  assert.match(source, /\/api\/voice\/latency/);
  assert.match(source, /new AbortController\(\)/);
  assert.match(source, /latencyController\?\.abort\(\)/);
  assert.match(source, /if \(!payload.active\)/);
  assert.match(source, /setTimeout\(loadVoiceLatency, 250\)/);
  assert.match(source, /setInterval\(loadVoiceLatency, 30_000\)/);
  assert.match(source, /clearTimeout\(latencyRefresh\)/);
  assert.match(source, /clearInterval\(latencyTimer\)/);
  assert.match(source, /medianReplyMs <= 3_000/);
  assert.match(source, /formatSeconds\(replyTiming.last.replyMs\)/);
});
