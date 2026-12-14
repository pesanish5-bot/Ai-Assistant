import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { POST } from "../app/api/chat/route.ts";
import { previewRejection } from "../lib/preview.ts";

const password = "preview-test-password";
const wrong = `Basic ${Buffer.from("owner:wrong").toString("base64")}`;
const correct = `Basic ${Buffer.from(`owner:${password}`).toString("base64")}`;
const windowMs = 15 * 60 * 1000;
let now = 0;
mock.method(performance, "now", () => now);

beforeEach(() => {
  process.env.STUDENT_PREVIEW_PASSWORD = password;
  now += windowMs;
});

function headers(authorization?: string, address?: string) {
  const result = new Headers();
  if (authorization !== undefined) result.set("authorization", authorization);
  if (address !== undefined) result.set("x-forwarded-for", address);
  return result;
}

function rejectWrongAttempts(address?: string, count = 10) {
  for (let i = 0; i < count; i++) {
    assert.equal(previewRejection(headers(wrong, address))?.status, 401);
  }
}

test("the chat route blocks attempts after ten failures, even with the correct password", async () => {
  const address = "192.0.2.1";
  const post = (authorization: string) => POST(new Request("http://localhost/api/chat", {
    method: "POST", headers: headers(authorization, address),
  }));

  for (let i = 0; i < 10; i++) assert.equal((await post(wrong)).status, 401);
  for (const authorization of [wrong, correct]) {
    const response = await post(authorization);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "900");
    assert.equal(response.headers.get("cache-control"), "no-store");
  }

  now += windowMs - 1;
  const stillBlocked = await post(correct);
  assert.equal(stillBlocked.status, 429);
  assert.equal(stillBlocked.headers.get("retry-after"), "1");

  now++;
  // The chat route reaches its content-type check once authentication succeeds.
  assert.equal((await post(correct)).status, 415);
  assert.equal((await post(wrong)).status, 401);
});

test("visits without credentials still receive a challenge and never count", () => {
  for (let i = 0; i < 12; i++) {
    const response = previewRejection(headers());
    assert.equal(response?.status, 401);
    assert.match(response?.headers.get("www-authenticate") ?? "", /^Basic /);
  }
  rejectWrongAttempts();
  assert.equal(previewRejection(headers())?.status, 401);
  assert.equal(previewRejection(headers(correct))?.status, 429);
  assert.equal(previewRejection(headers(correct, "192.0.2.2")), undefined);
});

test("visitors are tracked separately using the first forwarded address", () => {
  rejectWrongAttempts("192.0.2.1, 198.51.100.1");
  assert.equal(previewRejection(headers(correct, "192.0.2.1, 198.51.100.2"))?.status, 429);
  assert.equal(previewRejection(headers(correct, "192.0.2.2, 198.51.100.1")), undefined);
  rejectWrongAttempts("192.0.2.2, 198.51.100.1");
  assert.equal(previewRejection(headers(correct, "192.0.2.2"))?.status, 429);
});

test("a successful check leaves earlier failures in the current window", () => {
  const address = "192.0.2.1";
  rejectWrongAttempts(address, 9);
  assert.equal(previewRejection(headers(correct, address)), undefined);
  rejectWrongAttempts(address, 1);
  assert.equal(previewRejection(headers(correct, address))?.status, 429);
});

test("visitor tracking stays bounded without evicting active lockouts", () => {
  const firstAddress = "192.0.2.1";
  rejectWrongAttempts(firstAddress);
  now += 1000;
  for (let i = 1; i <= 1023; i++) rejectWrongAttempts(`2001:db8::${i.toString(16)}`, 1);

  for (let i = 0; i < 10; i++) rejectWrongAttempts(`2001:db8:1::${i}`, 1);
  assert.equal(previewRejection(headers(wrong, "2001:db8:1::a"))?.status, 429);
  assert.equal(previewRejection(headers(correct, firstAddress))?.status, 429);
  assert.equal(previewRejection(headers(correct, "2001:db8::1")), undefined);
  assert.equal(previewRejection(headers(correct)), undefined);

  now += windowMs - 1000;
  assert.equal(previewRejection(headers(correct, "2001:db8:1::a"))?.status, 429);
  now += 1000;
  rejectWrongAttempts("2001:db8:1::a", 1);
  assert.equal(previewRejection(headers(correct, "2001:db8:1::a")), undefined);
});
