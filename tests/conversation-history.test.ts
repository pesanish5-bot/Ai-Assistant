import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ConversationMemory, MAX_KEPT, SHOWN } from "../core/conversationMemory.ts";
import { openConversation } from "../core/conversationStore.ts";

const talk = (memory: ConversationMemory, turns: number, id = "local") => {
  for (let i = 1; i <= turns; i++) {
    memory.begin(id);
    memory.add(id, "user", `question ${i}`, i % 2 ? "voice" : "text", true);
    memory.add(id, "assistant", `answer ${i}`, i % 2 ? "voice" : "text", true);
    memory.finish(id);
  }
};

test("a long lesson: nothing disappears, and every earlier message can be reached", () => {
  const memory = new ConversationMemory();
  talk(memory, 150);
  const now = memory.snapshot("local");
  assert.equal(now.messages.length, SHOWN);
  assert.equal(now.earlier, 300 - SHOWN);
  let all = now.messages;
  for (let earlier = now.earlier; earlier > 0;) {
    const step = memory.before("local", all[0]!.id);
    assert.equal(step.messages.length + step.earlier, earlier);
    all = [...step.messages, ...all];
    earlier = step.earlier;
  }
  assert.equal(all.length, 300);
  assert.equal(all[0]!.text, "question 1");
  assert.equal(new Set(all.map(({ id }) => id)).size, 300);
  assert.equal(memory.history("local").length, 24, "the model still gets only the newest part");
  assert.deepEqual(memory.before("local", "gone"), { messages: [], earlier: 0 });
});

test("the lesson is there after a restart and days later; only the model forgets, and Clear deletes it", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "bakshi-history-"));
  try {
    talk(openConversation(directory), 40);
    const reopened = openConversation(directory);
    assert.equal(reopened.snapshot("local").messages.at(-1)?.text, "answer 40");
    assert.equal(reopened.snapshot("local").earlier, 0);
    assert.equal(reopened.find("local", "question 1").length, 13, "1, 10 to 19, 21 and 31");
    assert.equal(reopened.clear("local"), true);
    assert.deepEqual(openConversation(directory).snapshot("local").messages, []);
  } finally { rmSync(directory, { recursive: true, force: true }); }

  let now = Date.UTC(2027, 0, 1);
  const memory = new ConversationMemory(() => now);
  talk(memory, 3);
  talk(memory, 3, "other");
  now += 3 * 24 * 60 * 60_000;
  assert.equal(memory.snapshot("local").messages.length, 6);
  assert.deepEqual(memory.history("local"), []);
  assert.deepEqual(memory.snapshot("other").messages, [], "other sessions still go after a day");
});

test("a failed answer, a second session and the upper limit do not lose the conversation", () => {
  const memory = new ConversationMemory();
  talk(memory, 5);
  assert.equal(memory.begin("local"), true); // the model timed out: a question without an answer
  memory.add("local", "user", "lost question", "voice");
  memory.finish("local");
  for (let i = 0; i < 40; i++) talk(memory, 1, `s${i}`);
  assert.equal(memory.snapshot("local").messages.length, 11);
  assert.equal(memory.find("local", "LOST")[0]?.text, "lost question");
  assert.deepEqual(memory.find("local", "  "), []);
  for (let i = 0; i < MAX_KEPT; i++) memory.add("local", "user", `m${i}`, "text");
  assert.equal(memory.snapshot("local").earlier, MAX_KEPT - SHOWN);
});
