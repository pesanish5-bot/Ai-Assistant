import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readVoiceTuning, writeVoiceTuning } from "../core/voiceTuning.ts";
import { GET, POST } from "../app/api/voice/tuning/route.ts";

test("voice tuning falls back to defaults and validates every write", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ultron-tuning-"));
  const file = path.join(dir, "state", "voice-tuning.json");
  try {
    assert.deepEqual(readVoiceTuning(file).endSilenceMs, null);
    await writeFile(path.join(dir, "broken.json"), "{oops");
    assert.equal(readVoiceTuning(path.join(dir, "broken.json")).ttsSpeed, null);

    const saved = writeVoiceTuning({ endSilenceMs: 1000, ttsSpeed: 1.123 }, file);
    assert.equal(saved.endSilenceMs, 1000);
    assert.equal(saved.ttsSpeed, 1.12);
    // The voice host reads plain numbers; nulls are omitted so it uses its defaults.
    const reset = writeVoiceTuning({ endSilenceMs: null }, file);
    assert.equal(reset.endSilenceMs, null);
    assert.equal(reset.ttsSpeed, 1.12);
    assert.deepEqual(Object.keys(JSON.parse(await readFile(file, "utf8"))).sort(), ["ttsSpeed", "updatedAt"]);

    for (const bad of [{ endSilenceMs: 499 }, { endSilenceMs: 2001 }, { endSilenceMs: 800.5 }, { ttsSpeed: 0.5 }, { ttsSpeed: Number.NaN }]) {
      assert.throws(() => writeVoiceTuning(bad, file), RangeError);
    }
    assert.equal(readVoiceTuning(file).ttsSpeed, 1.12, "a rejected write changes nothing");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("tuning API: HUD same-origin writes only, strict input, effective values", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ultron-tuning-api-"));
  const oldDir = process.env.ULTRON_DATA_DIR;
  process.env.ULTRON_DATA_DIR = dir;
  const url = "http://localhost:3000/api/voice/tuning";
  const hud = { Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
  const post = (body: unknown, headers: Record<string, string> = hud) =>
    POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
  try {
    const initial = await (await GET(new Request(url))).json();
    assert.equal(initial.endSilenceMs, null);
    assert.equal(initial.effective.endSilenceMs, 800);

    assert.equal((await post({ endSilenceMs: 900 }, { "Content-Type": "application/json" })).status, 401);
    assert.equal((await post({ endSilenceMs: 900 }, { ...hud, "Sec-Fetch-Site": "cross-site" })).status, 401);
    assert.equal((await post({ endSilenceMs: 900 }, { ...hud, Origin: "https://evil.example" })).status, 403);
    assert.equal((await post({ endSilenceMs: 900, extra: 1 })).status, 400);
    assert.equal((await post({ endSilenceMs: "900" })).status, 400);
    assert.equal((await post({ endSilenceMs: 100 })).status, 400);

    const ok = await post({ endSilenceMs: 950, ttsSpeed: 1.1 });
    assert.equal(ok.status, 200);
    const saved = await ok.json();
    assert.equal(saved.effective.endSilenceMs, 950);
    assert.equal(saved.effective.ttsSpeed, 1.1);
    const back = await (await post({ endSilenceMs: null })).json();
    assert.equal(back.effective.endSilenceMs, 800);
    assert.equal(back.ttsSpeed, 1.1);
  } finally {
    if (oldDir === undefined) delete process.env.ULTRON_DATA_DIR; else process.env.ULTRON_DATA_DIR = oldDir;
    await rm(dir, { recursive: true, force: true });
  }
});
