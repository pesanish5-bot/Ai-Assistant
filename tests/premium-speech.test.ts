import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchPremiumSpeech, fetchPremiumTranscript, parsePremiumVoice } from "../core/premiumSpeech.ts";
import { addSpokenSeconds, localDay } from "../core/liveVoice.ts";

test("only the listed Grok voices and Fish are paid voices", () => {
  assert.deepEqual(parsePremiumVoice("grok-eve"), { provider: "grok", voice: "eve" });
  assert.deepEqual(parsePremiumVoice("fish"), { provider: "fish" });
  for (const id of ["grok-", "grok-zzz", "heart", "", null, 3]) assert.equal(parsePremiumVoice(id), null);
});

test("Grok speech asks for 24 kHz PCM with the chosen voice; the key goes only in the header", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fake = async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(new Uint8Array(4)); };
  await fetchPremiumSpeech({ provider: "grok", voice: "ara" }, "Hi", { XAI_API_KEY: "xai-secret" }, fake);
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(calls[0].url, "https://api.x.ai/v1/tts");
  assert.deepEqual(body, { text: "Hi", voice_id: "ara", language: "auto", output_format: { codec: "pcm", sample_rate: 24000 } });
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer xai-secret");
  assert.ok(!String(calls[0].init.body).includes("xai-secret"));
});

test("Grok tries the second host only when the first says 404; refusals show the status only", async () => {
  const hosts: string[] = [];
  const moved = async (url: string) => { hosts.push(new URL(url).host); return new Response("gone", { status: 404 }); };
  await assert.rejects(fetchPremiumSpeech({ provider: "grok", voice: "eve" }, "Hi", { XAI_API_KEY: "k" }, moved), /\(404\)/);
  assert.deepEqual(hosts, ["api.x.ai", "api.grok.com"]);
  const denied = async () => new Response("secret detail", { status: 401 });
  await assert.rejects(fetchPremiumSpeech({ provider: "grok", voice: "eve" }, "Hi", { XAI_API_KEY: "k" }, denied), (error: Error) => !error.message.includes("secret detail"));
});

test("Fish speech asks for PCM, uses FISH_VOICE_ID when set, and needs a key", async () => {
  let sent: Record<string, unknown> = {};
  const fake = async (_url: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return new Response(new Uint8Array(2)); };
  await fetchPremiumSpeech({ provider: "fish" }, "Hello", { FISH_API_KEY: "f", FISH_VOICE_ID: "abc" }, fake);
  assert.equal(sent.format, "pcm");
  assert.equal(sent.sample_rate, 24000);
  assert.equal(sent.reference_id, "abc");
  await assert.rejects(fetchPremiumSpeech({ provider: "fish" }, "Hello", {}, fake), /FISH_API_KEY/);
});

test("spoken seconds add to today's minutes and reset on a new day", () => {
  const now = Date.now();
  assert.equal(addSpokenSeconds({ day: localDay(now), usedSeconds: 10 }, now, 4.6).usedSeconds, 15);
  assert.equal(addSpokenSeconds({ day: "2000-01-01", usedSeconds: 900 }, now, 3).usedSeconds, 3);
});

test("Grok hearing sends the WAV last with the key only in the header, and reads text, language and seconds", async () => {
  const sent: { url: string; init: RequestInit }[] = [];
  const wav = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
  const heard = await fetchPremiumTranscript(wav, { XAI_API_KEY: "secret" }, async (url, init) => {
    sent.push({ url, init });
    return Response.json({ text: " play Arijit Singh songs ", language: "en-IN", duration: 2.5 });
  });
  assert.deepEqual(heard, { text: "play Arijit Singh songs", language: "en", seconds: 2.5 });
  assert.equal(sent[0].url, "https://api.x.ai/v1/stt");
  assert.equal((sent[0].init.headers as Record<string, string>).Authorization, "Bearer secret");
  const form = sent[0].init.body as FormData;
  assert.deepEqual([...form.keys()], ["model", "keyterm", "file"]);
  assert.ok(!JSON.stringify([...form.entries()].filter(([, value]) => typeof value === "string")).includes("secret"));
});

test("Grok hearing tries the second host on 404, shows only the status, and needs a key", async () => {
  const hosts: string[] = [];
  await assert.rejects(fetchPremiumTranscript(new Uint8Array(50), { XAI_API_KEY: "k" }, async (url) => {
    hosts.push(new URL(url).host);
    return new Response("secret detail", { status: hosts.length === 1 ? 404 : 401 });
  }), (error: Error) => error.message === "Grok refused the hearing request (401).");
  assert.deepEqual(hosts, ["api.x.ai", "api.grok.com"]);
  await assert.rejects(fetchPremiumTranscript(new Uint8Array(50), {}, async () => Response.json({})), /XAI_API_KEY/);
  const seconds = (await fetchPremiumTranscript(new Uint8Array(64_000), { XAI_API_KEY: "k" }, async () => Response.json({ text: "" }))).seconds;
  assert.equal(seconds, 2, "no duration: counted from the 16 kHz WAV size");
});
