import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import type { NextConfig } from "next";

const configUrl = new URL("../next.config.mjs", import.meta.url);
const { default: config }: { default: NextConfig } = await import(configUrl.href);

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
  assert.equal(headers.get("permissions-policy"), "camera=(self)");
  assert.equal(headers.get("content-security-policy"), "frame-ancestors 'none'");
});
