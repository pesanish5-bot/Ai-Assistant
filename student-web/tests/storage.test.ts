import assert from "node:assert/strict";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import { POST } from "../app/api/chat/route.ts";
import { mockPreviewFetch } from "./preview-store.ts";

const studentText = "CHECK ANSWER\nMy sample answer is 17.";
const photo = {
  mimeType: "image/png",
  data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=",
};
const tutorText = "Try checking the last step.";
const echoedContent = `${studentText}\n${photo.data}\n${tutorText}`;
const storeEndpoint = "https://fake-store.example/pipeline";
const providerEndpoint = "https://api.anthropic.com/v1/messages";

test("a student photo chat checks sign-in, writes only the daily counter, logs metadata, and returns no-store", async (t) => {
  process.env.STUDENT_PREVIEW_PASSWORD = "fixture-owner-password";
  process.env.STUDENT_CODES = "s1:ExampleCode123";
  process.env.KV_REST_API_URL = "https://fake-store.example";
  process.env.KV_REST_API_TOKEN = "fixture-store-credential";
  process.env.ANTHROPIC_API_KEY = "fixture-provider-credential";
  process.env.STUDENT_MODEL = "claude-haiku-5-5";
  process.env.STUDENT_DAILY_LIMIT = "30";
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-27T18:30:00Z") });

  const fileWrite = t.mock.fn(() => { throw new Error("The chat attempted a file write"); });
  for (const method of ["writeFile", "appendFile", "copyFile", "rename", "cp"] as const) {
    t.mock.method(fs, method, fileWrite);
    t.mock.method(fs, `${method}Sync` as const, fileWrite);
    t.mock.method(fsPromises, method, fileWrite);
  }
  for (const method of ["createWriteStream", "write", "writeSync", "writev", "writevSync"] as const) {
    t.mock.method(fs, method, fileWrite);
  }
  // Cover named imports from both fs built-ins while allowing the real prompt reads.
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const info = t.mock.method(console, "info", () => {});
  const error = t.mock.method(console, "error", () => {});
  const otherLogs = (["log", "warn", "debug", "trace", "dir"] as const).map((method) =>
    t.mock.method(console, method, () => {}));
  const storeReply = t.mock.fn(() => Response.json([
    { result: [null, null, "2026-12-28"] },
    { result: 1 },
    { result: 1 },
  ]));
  const providerReply = t.mock.fn(() => Response.json({
    stop_reason: "end_turn",
    content: [{ type: "text", text: tutorText }],
    usage: { input_tokens: 12, cache_creation_input_tokens: 4, cache_read_input_tokens: 2, output_tokens: 7 },
  }));
  const { fetch, previews, attempts } = mockPreviewFetch(t, async (input: RequestInfo | URL, _init?: RequestInit) => {
    if (input === storeEndpoint) return storeReply();
    if (input === providerEndpoint) return providerReply();
    throw new Error(`Unexpected fetch destination: ${input}`);
  });

  function postPhoto() {
    return POST(new Request("http://localhost/api/chat", {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from("s1:ExampleCode123").toString("base64")}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ messages: [{ role: "user", text: studentText, photo }] }),
    }));
  }

  const success = await postPhoto();
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), { reply: tutorText });

  providerReply.mock.mockImplementationOnce(() => new Response(echoedContent, { status: 500 }));
  const providerFailure = await postPhoto();
  assert.equal(providerFailure.status, 502);
  assert.deepEqual(await providerFailure.json(), { error: "The tutor could not reply. Try sending your message again." });

  storeReply.mock.mockImplementationOnce(() => new Response(echoedContent, { status: 500 }));
  const storeFailure = await postPhoto();
  assert.equal(storeFailure.status, 503);
  assert.deepEqual(await storeFailure.json(), { error: "Bakshi is taking a break. Please try again later." });

  for (const response of [success, providerFailure, storeFailure]) {
    assert.equal(response.headers.get("cache-control"), "no-store");
  }

  const calls = fetch.mock.calls.map(({ arguments: args }) => args);
  assert.equal(previews.mock.callCount(), 3);
  assert.equal(attempts.size, 0);
  for (const { arguments: [, init] } of previews.mock.calls) {
    assert.doesNotMatch(String(init?.body), /Sample answer|ExampleCode123|iVBOR/);
    assert.match(String(init?.body), /student:preview-failures:shared/);
  }
  assert.deepEqual(calls.map(([url]) => url), [
    storeEndpoint, providerEndpoint, storeEndpoint, providerEndpoint, storeEndpoint,
  ]);
  for (const [url, init] of calls) {
    assert.equal(init?.method, "POST");
    assert.equal(init?.cache, "no-store");
    const body = JSON.parse(String(init?.body));
    if (url === storeEndpoint) {
      assert.deepEqual(Object.fromEntries(new Headers(init?.headers)), {
        authorization: "Bearer fixture-store-credential",
        "content-type": "application/json",
      });
      const counterKey = "student:count:2026-12-28:s1";
      assert.deepEqual(body, [
        ["MGET", "student:off", "student:off:s1", "student:consent:s1"],
        ["INCR", counterKey],
        ["EXPIRE", counterKey, "172800"],
      ]);
    } else {
      assert.deepEqual(body.messages, [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: photo.mimeType, data: photo.data } },
        { type: "text", text: studentText },
      ] }]);
    }
  }

  assert.deepEqual(info.mock.calls.map(({ arguments: args }) => args), [[JSON.stringify({
    model: "claude-haiku-5-5", input_tokens: 12, cache_creation_input_tokens: 4,
    cache_read_input_tokens: 2, output_tokens: 7,
  })]]);
  assert.deepEqual(error.mock.calls.map(({ arguments: args }) => args), [
    [JSON.stringify({ route: "/api/chat", reason: "provider_http", providerStatus: 500 })],
    [JSON.stringify({ route: "/api/chat", reason: "pilot_store_unavailable" })],
  ]);
  for (const log of otherLogs) assert.equal(log.mock.callCount(), 0);
  assert.equal(fileWrite.mock.callCount(), 0);
});
