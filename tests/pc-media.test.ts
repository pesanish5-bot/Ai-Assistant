import assert from "node:assert/strict";
import test from "node:test";
import { ConversationBrain, needsMediaPlay } from "../core/brain.ts";
import { createPcMediaTool, parseNowPlaying, type PcMediaAction } from "../core/integrations/pcMedia.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const keys: Array<[PcMediaAction, number]> = [
  ["play_pause", 0xB3], ["next", 0xB0], ["previous", 0xB1],
  ["volume_up", 0xAF], ["volume_down", 0xAE], ["mute", 0xAD],
];

for (const [action, key] of keys) {
  test("pc_media maps " + action + " to the Windows virtual key and logs dispatch", async () => {
    const logger = new MemoryLogger();
    const scripts: string[] = [];
    const media = createPcMediaTool(async (script) => {
      scripts.push(script);
      return "sent\r\n";
    }, logger);
    const reply = await media.execute({ action }, "mapping");
    assert.equal(scripts.length, 1);
    assert.ok(scripts[0].includes("[BakshiMediaKeys]::Press(" + key + ")"));
    assert.match(scripts[0], /keybd_event\(key, 0, 1, UIntPtr.Zero\)/);
    assert.match(scripts[0], /keybd_event\(key, 0, 3, UIntPtr.Zero\)/);
    assert.match(reply, /^Sent the .* key\.$/);
    assert.deepEqual(logger.records.map((record) => ({ event: record.event, fields: record.fields })), [
      { event: "pc_media.action", fields: { requestId: "mapping", action, succeeded: true } },
    ]);
  });
}

test("unknown, malformed and extra media arguments never reach the helper", async () => {
  const media = createPcMediaTool(async () => assert.fail("Unexpected helper call"), new MemoryLogger());
  for (const input of [null, {}, [], { action: "play_pause; whoami" }, { action: "constructor" },
    { action: "next", key: 65 }, { action: 176 }]) {
    await assert.rejects(media.execute(input, "invalid"), /Malformed PC media/);
  }
});

test("now-playing parser reads only title and artist, preserves Unicode and handles no session", () => {
  assert.deepEqual(parseNowPlaying('{"title":"হৃদয় \\\"song\\\"","artist":"कलाकार","app":"private"}\r\n'),
    { title: 'হৃদয় "song"', artist: "कलाकार" });
  assert.deepEqual(parseNowPlaying('{"title":"  line\\nend ","artist":""}'), { title: "line end", artist: "" });
  assert.equal(parseNowPlaying("null\r\n"), null);
  for (const raw of ["", "error", "[]", "{}", '{"title":null,"artist":"A"}', '{"title":"A","artist":1}']) {
    assert.throws(() => parseNowPlaying(raw));
  }
});

test("now-playing reads the current Windows session and logs no media metadata", async () => {
  const logger = new MemoryLogger();
  const scripts: string[] = [];
  const outputs = ['{"title":"Fixture title","artist":"Fixture artist","extra":"private"}', "null", '{"title":"","artist":""}'];
  const media = createPcMediaTool(async (script) => {
    scripts.push(script);
    return outputs.shift()!;
  }, logger);
  assert.equal(await media.execute({ action: "now_playing" }, "one"), "Current media: Fixture title — Fixture artist.");
  assert.equal(await media.execute({ action: "now_playing" }, "two"), "Windows has no current media session.");
  assert.equal(await media.execute({ action: "now_playing" }, "three"), "The current media session has no title or artist.");
  assert.ok(scripts.every((script) => script.includes("GlobalSystemMediaTransportControlsSessionManager")
    && script.includes("GetCurrentSession()") && script.includes("TryGetMediaPropertiesAsync()")));
  assert.ok(scripts.every((script) => !/GetSessions\(|Thumbnail|AlbumTitle|keybd_event/.test(script)));
  assert.equal(logger.records.length, 3);
  assert.doesNotMatch(JSON.stringify(logger.records), /Fixture|private/);
});

test("helper failures or malformed output are reported and logged without claiming success", async () => {
  const logger = new MemoryLogger();
  const media = createPcMediaTool(async (script) => {
    if (script.includes("GetCurrentSession")) return "not JSON";
    if (script.includes("::Press(176)")) throw new Error("private OS error");
    return "";
  }, logger);
  assert.match(await media.execute({ action: "next" }, "failure"), /couldn't send/);
  assert.match(await media.execute({ action: "mute" }, "failure"), /couldn't send/);
  assert.match(await media.execute({ action: "now_playing" }, "failure"), /couldn't read/);
  assert.equal(logger.records.length, 3);
  assert.ok(logger.records.every((record) => record.fields.succeeded === false));
  assert.doesNotMatch(JSON.stringify(logger.records), /private OS error/);
});

function fixture(modelAction: unknown = { action: "volume_down" }) {
  const requests: LanguageModelRequest[] = [];
  const scripts: string[] = [];
  const logger = new MemoryLogger();
  const provider: LanguageModelProvider = {
    id: "fixture",
    async generate(request) {
      requests.push(request);
      const call = { name: "pc_media", callId: "call", arguments: JSON.stringify(modelAction) };
      return { model: "fixture", text: "", toolCalls: [call], output: [{ type: "function_call", call_id: call.callId, name: call.name, arguments: call.arguments }] };
    },
    async *streamText() {
      assert.fail("The media request must not stream a model reply.");
    },
  };
  const permissions = new PermissionService(new MemoryPermissionGrantStore());
  const brain = new ConversationBrain(provider, new ToolRegistry(permissions, logger), {
    pcMedia: createPcMediaTool(async (script) => {
      scripts.push(script);
      return script.includes("GetCurrentSession") ? '{"title":"Local title","artist":"Local artist"}' : "sent";
    }, logger),
  });
  return { brain, scripts, requests, logger, permissions };
}

function conversation(message: string) {
  return [{ role: "user" as const, content: message }];
}

test("common PC media commands execute directly once, without model calls or approval", async () => {
  const { brain, scripts, requests, logger, permissions } = fixture();
  const messages = ["Pause", "Next song", "Previous track", "Volume up", "Can you turn the volume down?", "Mute", "What’s playing?"];
  for (const message of messages) {
    const reply = await brain.reply("text", conversation(message), { message, requestId: message });
    assert.match(reply, /^(?:Sent the |Current media: Local title — Local artist\.)/);
  }
  assert.equal(scripts.length, 7);
  assert.equal(requests.length, 0);
  assert.equal(logger.records.length, 7);
  assert.deepEqual(await permissions.grants(), []);
});

test("streamed voice commands use the same direct local action once", async () => {
  const { brain, scripts, requests } = fixture();
  const message = "Hey Bakshi, please next song";
  const chunks = [];
  for await (const chunk of brain.replyStream("voice", conversation(message), { message, requestId: "voice" }, "voice")) chunks.push(chunk);
  assert.deepEqual(chunks, ["Sent the next track key."]);
  assert.equal(scripts.length, 1);
  assert.equal(requests.length, 0);
});

test("PC-qualified media requests offer pc_media and finish after one validated model call", async () => {
  const { brain, scripts, requests } = fixture();
  const message = "Volume down on my computer";
  const reply = await brain.reply("text", conversation(message), { message, requestId: "qualified" });
  assert.equal(reply, "Sent the volume down key.");
  assert.equal(requests.length, 1);
  assert.equal(scripts.length, 1);
  const tool = requests[0].tools?.find(({ name }) => name === "pc_media");
  assert.deepEqual(tool?.parameters, {
    type: "object", properties: { action: { type: "string", enum: [...keys.map(([action]) => action), "now_playing"] } },
    required: ["action"], additionalProperties: false,
  });
});

test("a mismatched or unoffered model media call cannot send keys", async () => {
  const { brain, scripts, requests } = fixture({ action: "next" });
  for (const message of ["Volume down on my PC", "How do I pause a video?", "Volume down on my phone", "Do not pause the music", "Play a song on YouTube"]) {
    await assert.rejects(brain.reply("text", conversation(message), { message, requestId: "blocked" }), /does not match|unavailable conversation tool/);
  }
  assert.equal(scripts.length, 0);
  assert.ok(requests[0].tools?.some(({ name }) => name === "pc_media"));
  assert.ok(requests.slice(1).every((request) => !request.tools?.some(({ name }) => name === "pc_media")));
  assert.ok(requests.at(-1)?.tools?.some(({ name }) => name === "play_media_search"));
  assert.equal(needsMediaPlay("Play next song"), false);
  assert.equal(needsMediaPlay("Play a song on YouTube"), true);
});

test("a confirmation cannot trigger a fresh media action", async () => {
  const { brain, scripts } = fixture();
  const message = "Pause";
  await assert.rejects(brain.reply("text", conversation(message), {
    message, requestId: "confirmation", confirmationId: "wrong",
  }), /does not match its original request/);
  assert.equal(scripts.length, 0);
});
