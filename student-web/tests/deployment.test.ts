import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import type { NextConfig } from "next";
import { mockPreviewFetch } from "./preview-store.ts";

const configUrl = new URL("../next.config.mjs", import.meta.url);
const { default: config }: { default: NextConfig } = await import(configUrl.href);

// Exercise the actual proxy without installing Next just for the Node tests.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return { url: "data:text/javascript,export const NextResponse = {next: () => new Response()}", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { NextResponse } = await import("next/server");
const { proxy } = await import("../proxy.ts");
hooks.deregister();

function assertPolicy(policy: string | null, nonce?: string) {
  assert.ok(policy);
  assert.deepEqual(policy.split(";").map((directive) => directive.trim()), [
    "default-src 'self'",
    nonce ? `script-src 'self' 'nonce-${nonce}'` : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ]);
}

test("the chat trace configuration includes both prompts from the repository", async () => {
  assert.equal(config.outputFileTracingRoot, path.resolve(import.meta.dirname, "../.."));
  const includes = config.outputFileTracingIncludes?.["/api/chat"];
  assert.ok(includes);
  for (const filename of ["tutor-instructions.md", "class10-maths-knowledge.md"]) {
    const prompt = `../docs/student-mode/${filename}`;
    assert.ok(includes.includes(prompt), `${prompt} is missing from the chat trace includes`);
    assert.ok((await stat(new URL(prompt, configUrl))).isFile());
  }
});

test("the four security headers are configured in a site-wide rule", async () => {
  assert.ok(config.headers);
  const rules = await config.headers();
  const siteWideRule = rules.find((rule) => rule.source === "/:path*");
  assert.ok(siteWideRule);
  const headers = new Headers(siteWideRule.headers.map(({ key, value }) => [key, value]));
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("referrer-policy"), "no-referrer");
  assert.equal(headers.get("permissions-policy"), "camera=(self), microphone=(), geolocation=()");
  assertPolicy(headers.get("content-security-policy"));
});

test("the authenticated tutor forwards a fresh script nonce in the request and response policy", async (t) => {
  process.env.STUDENT_PREVIEW_PASSWORD = "sample-preview-password";
  process.env.KV_REST_API_URL = "https://fake-store.example";
  process.env.KV_REST_API_TOKEN = "sample-store-credential";
  mockPreviewFetch(t);
  const next = t.mock.method(NextResponse, "next");
  const requestHeaders = new Headers({
    authorization: `Basic ${Buffer.from("owner:sample-preview-password").toString("base64")}`,
    "content-security-policy": "script-src *",
    "x-nonce": "untrusted",
  });

  const nonces: string[] = [];
  for (let i = 0; i < 2; i++) {
    const response = await proxy(new Request("http://localhost/", { headers: requestHeaders }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const forwarded = next.mock.calls[i].arguments[0]?.request?.headers;
    assert.ok(forwarded);
    const nonce = forwarded.get("x-nonce");
    assert.ok(nonce);
    assert.match(nonce, /^[A-Za-z0-9+/]{22}==$/);
    nonces.push(nonce);
    const policy = response.headers.get("content-security-policy");
    assertPolicy(policy, nonce);
    assert.equal(forwarded.get("content-security-policy"), policy);
    assert.equal(forwarded.get("authorization"), requestHeaders.get("authorization"));
  }
  assert.notEqual(nonces[0], nonces[1]);

  const denied = await proxy(new Request("http://localhost/"));
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get("www-authenticate") ?? "", /^Basic /);
  assert.equal(next.mock.callCount(), 2);
});
