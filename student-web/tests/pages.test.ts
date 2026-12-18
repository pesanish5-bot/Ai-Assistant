import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { previewRejection } from "../lib/preview.ts";

test("the public About route sits outside the tutor's sign-in gate", async () => {
  // The Node test suite runs without Next or React installed. Check the route
  // files and matcher, then exercise the actual unauthenticated gate response.
  const [about, page, layout, proxy, tutor] = await Promise.all(
    ["app/about/page.tsx", "app/page.tsx", "app/layout.tsx", "proxy.ts", "app/tutor-chat.tsx"]
      .map((file) => readFile(new URL(`../${file}`, import.meta.url), "utf8")),
  );
  assert.match(about, /export default function AboutPage\(\)/);
  assert.match(about, /<h1>About Bakshi tutor<\/h1>/);
  assert.doesNotMatch(about, /previewRejection|next\/headers/);
  assert.match(layout, /<body>\{children\}<\/body>/);
  assert.doesNotMatch(layout, /previewRejection|next\/headers/);
  assert.match(tutor, /href="\/about"/);
  assert.match(proxy, /matcher:\s*\["\/"\]/);
  assert.match(proxy, /await previewRejection\(request\.headers, request\.signal\)/);
  assert.match(page, /if \(await previewRejection\(await headers\(\)\)\) return/);

  process.env.STUDENT_PREVIEW_PASSWORD = "sample-preview-password";
  const response = await previewRejection(new Headers());
  assert.equal(response?.status, 401);
  assert.match(response?.headers.get("www-authenticate") ?? "", /^Basic /);
});
