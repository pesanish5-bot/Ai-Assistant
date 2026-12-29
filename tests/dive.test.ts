import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { depths } from "../lib/dive.ts";

const long = "This part has enough words of its own to stand alone, so that going deeper is worth a click for the reader.";

test("a lesson is cut at its headings, and nothing of it is lost", () => {
  const lesson = `## Bayes theorem\n\n## 1. Definition\n${long}\n\n## 2. Formula\n${long}\n\n## 3. Solved question\n### Step 1\n${long}\n### Step 2\n${long}`;
  const parts = depths(lesson);
  assert.equal(parts.length, 3);
  assert.match(parts[0]!, /Bayes theorem[\s\S]*Definition/); // A heading alone is no depth.
  assert.match(parts[2]!, /Step 1[\s\S]*Step 2/);
  assert.equal(parts.join("\n"), lesson);
});

test("one solved question goes step by step; a short answer stays whole", () => {
  assert.equal(depths(`**Step 1**\n${long}\n**Step 2**\n${long}`).length, 2);
  assert.deepEqual(depths("It is ten past six."), ["It is ten past six."]);
  assert.equal(depths(`${long}\n---\nDo you want to try one?`).length, 1);
  assert.equal(depths(Array(9).fill(`## Part\n${long}`).join("\n")).length, 5);
});

test("a board or drawing is never cut in two, also while it is being written", () => {
  assert.equal(depths(`${long}\n\`\`\`show\n## Given\n${long}\n---\n${long}\n\`\`\``).length, 1);
  assert.equal(depths(`${long}\n\`\`\`draw\n---\n${long}`, false).length, 1);
});

test("what is deeper does not first show and then vanish while he writes", () => {
  const start = `## 1. Definition\n${long}\n## 2. Formula`;
  assert.equal(depths(start, false).length, 2);
  assert.equal(depths(`${start}\n${long}`, false)[0], depths(start, false)[0]);
});

test("the chat dives only for the newest typed question, and the whole answer is one click away", async () => {
  const [source, css] = await Promise.all(["../components/AssistantConsole.tsx", "../components/hud/Hud.module.css"].map(file => readFile(new URL(file, import.meta.url), "utf8")));
  assert.match(source!, /Go deeper/);
  assert.match(source!, /Show it all/);
  assert.match(source!, /asked\.source !== "voice"/);
  // The home screen hides nothing: every rule that hides a depth belongs to the chat view.
  for (const rule of css!.match(/^.*\[data-deeper.*$/gm) ?? assert.fail("no depth is hidden")) assert.match(rule, /data-view="chat"/);
});
