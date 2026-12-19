import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../core/config.ts";
import type { LanguageModelProvider } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { BakshiRuntime } from "../core/runtime.ts";

test("working precedes model generation only for voice streams with offered tools", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-tool-working-"));
  let generated = 0;
  const provider: LanguageModelProvider = {
    id: "fixture",
    async generate() { generated++; return { model: "fixture", text: "Example reply." }; },
    async *streamText() { yield "Fast plain reply."; },
  };
  try {
    const runtime = new BakshiRuntime({
      config: loadConfig({ BAKSHI_DATA_DIR: dir, GEMINI_API_KEY: "fixture" }),
      logger: new MemoryLogger(), provider,
    });
    const stream = runtime.executeStream({ message: "What's on my clipboard?", source: "voice" })[Symbol.asyncIterator]();
    assert.deepEqual((await stream.next()).value, { type: "status", status: "working" });
    assert.equal(generated, 0, "the status was sent before the slow model call started");
    const rest: string[] = [];
    for (let item = await stream.next(); !item.done; item = await stream.next()) rest.push(item.value.type);
    assert.deepEqual(rest, ["delta", "done"]);
    assert.equal(generated, 1);
    for (const request of [
      { message: "What's on my clipboard?", source: "text" as const },
      { message: "Say hello", source: "voice" as const },
      { message: "What time is it?", source: "voice" as const },
    ]) {
      const types: string[] = [];
      for await (const frame of runtime.executeStream(request)) types.push(frame.type);
      assert.ok(types.includes("done"));
      assert.ok(!types.includes("status"), JSON.stringify(request));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("HUD recognizes working status without treating it as answer text or an error", async () => {
  const source = await readFile(new URL("../components/AssistantConsole.tsx", import.meta.url), "utf8");
  assert.match(source, /frame\?\.type === "status" && frame\.status === "working"[\s\S]{0,170}else if \(frame\?\.type === "delta"/);
});

test("a long streamed answer that times out keeps the delivered text (reliability sprint P1-10)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-partial-"));
  const { ModelProviderError } = await import("../core/llm.ts");
  const provider: LanguageModelProvider = {
    id: "fixture",
    async generate() { throw new ModelProviderError("timeout"); },
    async *streamText() {
      yield "Once upon a time, a small dragon lived in the hills. ";
      yield "Every morning it flew over the river.";
      throw new ModelProviderError("timeout");
    },
  };
  try {
    const logger = new MemoryLogger();
    const runtime = new BakshiRuntime({ config: loadConfig({ BAKSHI_DATA_DIR: dir, GEMINI_API_KEY: "fixture" }), logger, provider });
    const frames = await Array.fromAsync(runtime.executeStream({ message: "Tell me a long story about a dragon", source: "voice" }));
    const last = frames.at(-1);
    assert.equal(last?.type, "done");
    assert.ok(last?.type === "done" && last.response.status === "ok");
    assert.match(last.response.human, /^Once upon a time.*over the river\.$/);
    const saved = runtime.conversation.snapshot("local").messages.at(-1);
    assert.equal(saved?.role, "assistant");
    assert.doesNotMatch(saved?.text ?? "", /could not complete/);
    assert.ok(logger.records.some((record) => record.event === "brain.partial"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
