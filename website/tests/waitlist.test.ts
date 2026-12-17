import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test, type TestContext } from "node:test";
import { POST } from "../api/waitlist.ts";

const ip = "203.0.113.10";
const email = "parent@example.test";
const thanks = "Thanks, you're on the list.";
const waitlistUrl = "https://bakshi.example.test/api/waitlist";
const now = new Date("2026-12-16T23:59:59.999Z");

function signupForm() {
  return new URLSearchParams([
    ["email", " Parent@Example.Test "],
    ["role", "parent"],
    ["modes", "student"],
    ["modes", "finance"],
    ["adult", "yes"],
    ["consent", "yes"],
    ["website", ""],
  ]);
}

function submit(body = signupForm(), address = ip) {
  return POST(new Request(waitlistUrl, {
    method: "POST",
    headers: { "x-forwarded-for": address },
    body,
  }));
}

function fakeStore(t: TestContext) {
  const originalEnv = process.env;
  process.env = {
    NODE_ENV: "test",
    KV_REST_API_URL: "https://redis.example.test",
    KV_REST_API_TOKEN: "fake-for-tests",
  };
  t.after(() => { process.env = originalEnv; });
  const logMethods = ["debug", "info", "log", "warn", "error"] as const;
  const logs = logMethods.map((level) => t.mock.method(console, level, () => {}));

  const signups = new Map<string, string>();
  const counts = new Map<string, number>();
  const store = {
    signups,
    logLines: () => logs.flatMap((log) => log.mock.calls.map(({ arguments: args }) => args.join(" "))),
    commands: [] as unknown[],
    countReply: undefined as Response | undefined,
    saveReply: undefined as Response | undefined,
  };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    store.commands.push(body);
    assert.equal(init.method, "POST");
    if (url === "https://redis.example.test/multi-exec") {
      if (store.countReply) return store.countReply;
      const [[, key]] = body;
      assert.deepEqual(body, [["INCR", key], ["EXPIRE", key, "86400", "NX"]]);
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return Response.json([{ result: count }, { result: count === 1 ? 1 : 0 }]);
    }
    assert.equal(url, "https://redis.example.test");
    if (store.saveReply) return store.saveReply;
    const [verb, key, value, flag] = body;
    assert.equal(verb, "SET");
    assert.equal(flag, "NX");
    if (signups.has(key)) return Response.json({ result: null });
    signups.set(key, value);
    return Response.json({ result: "OK" });
  });
  return store;
}

test("an adult signup saves a normalized email key and only the consent record", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const store = fakeStore(t);

  const response = await submit();
  assert.equal(response.status, 200);
  assert.equal(await response.text(), thanks);
  assert.deepEqual([...store.signups.keys()], [`waitlist:${email}`]);
  assert.deepEqual(JSON.parse(store.signups.get(`waitlist:${email}`)!), {
    role: "parent",
    modes: ["student", "finance"],
    consentAt: now.toISOString(),
  });
  const hash = createHash("sha256").update(ip).digest("hex");
  const key = `waitlist:count:2026-12-16:${hash}`;
  assert.deepEqual(store.commands[0], [["INCR", key], ["EXPIRE", key, "86400", "NX"]]);
  assert.deepEqual(store.logLines(), []);
});

const invalidForms: Array<[string, (form: URLSearchParams) => void, string]> = [
  ["missing 18+ confirmation", (form) => form.delete("adult"), "adult_required"],
  ["an unchecked consent box", (form) => form.delete("consent"), "consent_required"],
  ["a bad email", (form) => form.set("email", "parent@@example.test"), "invalid_email"],
  ["an unsupported role", (form) => form.set("role", "child"), "invalid_role"],
  ["no modes", (form) => form.delete("modes"), "invalid_modes"],
  ["an unsupported mode", (form) => form.append("modes", "other"), "invalid_modes"],
  ["a filled honeypot", (form) => form.set("website", "https://example.test"), "honeypot"],
  ["conflicting age fields", (form) => form.append("adult", "no"), "adult_required"],
];

for (const [name, changeForm, reason] of invalidForms) {
  test(`rejects ${name} without writing a signup`, async (t) => {
    const store = fakeStore(t);
    const form = signupForm();
    changeForm(form);

    assert.equal((await submit(form)).status, 400);
    assert.equal(store.commands.length, 1);
    assert.equal(store.signups.size, 0);
    assert.deepEqual(store.logLines(), [reason]);
  });
}

test("duplicates give the same answer and preserve the original record", async (t) => {
  const store = fakeStore(t);
  const first = await submit();
  const original = store.signups.get(`waitlist:${email}`);
  const duplicate = signupForm();
  duplicate.set("email", email);
  duplicate.set("role", "teacher");
  duplicate.set("modes", "finance");
  const second = await submit(duplicate);

  assert.equal(first.status, 200);
  assert.equal(second.status, first.status);
  assert.equal(await second.text(), await first.text());
  assert.equal(store.signups.size, 1);
  assert.equal(store.signups.get(`waitlist:${email}`), original);
  assert.deepEqual(store.logLines(), []);
});

test("counts rejected attempts and allows five per IP per UTC day", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const store = fakeStore(t);
  const invalid = signupForm();
  invalid.delete("adult");

  assert.equal((await submit(invalid)).status, 400);
  for (let attempt = 2; attempt <= 5; attempt++) {
    assert.equal((await submit()).status, 200);
  }
  const newSignup = signupForm();
  newSignup.set("email", "second@example.test");
  assert.equal((await submit(newSignup)).status, 429);
  assert.equal(store.signups.size, 1);
  assert.equal((await submit(newSignup, "203.0.113.11")).status, 200);
  t.mock.timers.tick(1);
  assert.equal((await submit()).status, 200);
});

test("a missing or ambiguous proxy IP fails closed", async (t) => {
  const store = fakeStore(t);
  assert.equal((await submit(signupForm(), "")).status, 503);
  assert.equal((await submit(signupForm(), `${ip}, 203.0.113.11`)).status, 503);
  assert.equal(store.commands.length, 0);
  assert.deepEqual(store.logLines(), ["client_ip_unavailable", "client_ip_unavailable"]);
});

test("a counter error or malformed response prevents the signup write", async (t) => {
  const store = fakeStore(t);
  for (const reply of [
    Response.json({ error: "service unavailable" }, { status: 500 }),
    Response.json([{ result: 1 }, { result: 0 }]),
    Response.json([{ error: "command failed" }, { result: 1 }]),
  ]) {
    store.countReply = reply;
    const response = await submit();
    assert.equal(response.status, 503);
    assert.match(await response.text(), /Please try again later/);
  }
  assert.equal(store.commands.length, 3);
  assert.equal(store.signups.size, 0);
});

test("a signup store error returns a polite response and logs no personal data", async (t) => {
  const store = fakeStore(t);
  store.saveReply = Response.json({ error: `Unexpected value for ${email} from ${ip}` });

  const response = await submit();
  assert.equal(response.status, 503);
  const message = await response.text();
  assert.match(message, /Please try again later/);
  assert.ok(!message.includes(email) && !message.includes(ip));
  assert.deepEqual(store.logLines(), ["store_unavailable"]);
  assert.equal(store.signups.size, 0);
});
