import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ConversationBrain } from "../core/brain.ts";
import { createDocumentTool, type DocumentInput, type DocumentWriter } from "../core/integrations/documents.ts";
import { createFileTools } from "../core/integrations/files.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService, type PermissionChallenge } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const CONTENT = "Dear Sir or Madam,\nPlease grant me leave tomorrow.\nধন্যবাদ";
const MESSAGE = "Write a leave letter and save it as PDF";
const WORD_OUTPUT = Buffer.from([0, 255, 10, 1]); // Fake binary output from Word.

async function fixture(configured = true) {
  const folder = await mkdtemp(path.join(tmpdir(), "bakshi-documents-"));
  const root = path.join(folder, "Documents", "Bakshi");
  const outside = path.join(folder, "outside");
  const dataDir = path.join(root, "private-data");
  const config = path.join(dataDir, "config", "file-folders.json");
  await mkdir(outside);
  await mkdir(path.dirname(config), { recursive: true });
  if (configured) await writeFile(config, JSON.stringify({ folders: [root] }));
  return { folder, root, outside, dataDir, config, cleanup: () => rm(folder, { recursive: true, force: true }) };
}

function harness(dataDir: string, input: DocumentInput, writer?: DocumentWriter) {
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
  const registry = new ToolRegistry(permissions, new MemoryLogger());
  const files = createFileTools(dataDir);
  const requests: LanguageModelRequest[] = [];
  const writes: Array<{ target: string; content: string }> = [];
  const provider: LanguageModelProvider = {
    id: "fixture",
    async generate(request) {
      requests.push(request);
      if (request.continuation?.length) return { model: "fixture", text: String(request.continuation.at(-1)?.output) };
      const call = { name: "save_document", arguments: JSON.stringify(input), callId: "document" };
      return { model: "fixture", text: "", toolCalls: [call], output: [{ type: "function_call", name: call.name, call_id: call.callId, arguments: call.arguments }] };
    },
  };
  const brain = new ConversationBrain(provider, registry, {
    files, documentWriter(target, content) {
      writes.push({ target, content });
      if (writer) writer(target, content);
      else writeFileSync(target, WORD_OUTPUT, { flag: "wx" });
    },
  });
  function reply(message = MESSAGE, confirmationId?: string) {
    return brain.reply("session", [{ role: "user", content: message }], { message, requestId: "test", confirmationId });
  }
  return { permissions, brain, writes, requests, reply };
}

async function challengeOf(promise: Promise<unknown>): Promise<PermissionChallenge> {
  let challenge: PermissionChallenge | undefined;
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof PermissionRequiredError);
    challenge = error.challenge;
    return true;
  });
  return challenge!;
}

async function approve(h: ReturnType<typeof harness>, challenge: PermissionChallenge, message = MESSAGE) {
  await h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
  return JSON.parse(await h.reply(message, challenge.id));
}

test("Word and PDF use the selected format and exact approved text and path", async () => {
  const f = await fixture();
  const oldProfile = process.env.USERPROFILE;
  process.env.USERPROFILE = f.folder;
  try {
    for (const [name, message] of [["leave.docx", "Write a leave letter and save it as Word"], ["leave.pdf", MESSAGE]]) {
      const h = harness(f.dataDir, { path: name, content: CONTENT });
      const target = path.join(f.root, name);
      const challenge = await challengeOf(h.reply(message));
      assert.equal(challenge.toolName, "save_document");
      assert.equal(challenge.risk, "consequential_write");
      assert.ok(challenge.approvalSummary?.includes(target));
      assert.ok(challenge.preview && "diff" in challenge.preview);
      assert.equal(challenge.preview.file, target);
      assert.ok(challenge.preview.diff.includes("+Dear Sir or Madam,"));
      assert.ok(challenge.preview.diff.includes("+ধন্যবাদ"));
      assert.ok(h.requests[0].tools?.some(({ name }) => name === "save_document"));
      assert.equal(h.requests[0].tools?.some(({ name }) => name === "create_file"), false);
      assert.equal(h.writes.length, 0);
      assert.equal(existsSync(target), false);
      await assert.rejects(h.permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "voice", speakerVerified: true }), /Voice approval/);
      assert.deepEqual(await approve(h, challenge, message), { succeeded: true, path: target });
      assert.equal(h.writes.length, 1);
      assert.equal(h.writes[0].content, CONTENT);
      assert.equal(path.extname(h.writes[0].target), path.extname(target));
      assert.deepEqual(readFileSync(target), WORD_OUTPUT);
      assert.equal(readdirSync(f.root).some((name) => name.startsWith(".bakshi-document-")), false);
      await assert.rejects(h.reply(message, challenge.id), /original request/);
    }
  } finally {
    if (oldProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = oldProfile;
    await f.cleanup();
  }
});

test("an occupied binary filename is numbered before approval and never overwritten", async () => {
  const f = await fixture();
  try {
    const target = path.join(f.root, "leave.pdf");
    const second = path.join(f.root, "leave (2).pdf");
    const third = path.join(f.root, "leave (3).pdf");
    await writeFile(target, WORD_OUTPUT);
    await writeFile(second, "second file");
    const h = harness(f.dataDir, { path: target, content: CONTENT });
    const challenge = await challengeOf(h.reply());
    assert.ok(challenge.approvalSummary?.includes(third));
    assert.deepEqual(await approve(h, challenge), { succeeded: true, path: third });
    assert.deepEqual(readFileSync(target), WORD_OUTPUT);
    assert.equal(readFileSync(second, "utf8"), "second file");
    assert.deepEqual(readFileSync(third), WORD_OUTPUT);
  } finally { await f.cleanup(); }
});

test("D-123 protects outside folders, traversals, junctions, private data and protected names", async () => {
  const f = await fixture();
  try {
    const documents = createDocumentTool(createFileTools(f.dataDir), () => assert.fail("Word should not run"));
    await symlink(f.outside, path.join(f.root, "linked"), "junction");
    const targets = [
      path.join(f.outside, "leave.pdf"),
      f.root + path.sep + ".." + path.sep + "leave.pdf",
      path.join(f.root, "linked", "leave.pdf"),
      path.join(f.dataDir, "leave.pdf"),
      path.join(f.root, ".env.pdf"),
      path.join(f.root, "api-key.docx"),
      path.join(f.root, "CON.pdf"),
      "nested/leave.pdf",
      path.join(f.root, "leave.txt"),
    ];
    for (const target of targets) {
      assert.throws(() => documents.prepare({ path: target, content: CONTENT }), /outside|protected|linked|noncanonical|absolute|ending/i);
    }
    assert.deepEqual(readdirSync(f.outside), []);
    assert.throws(() => documents.prepare({ path: path.join(f.root, "leave.pdf"), content: "password: example" }), /Credential-shaped/);
    assert.throws(() => documents.prepare({ path: path.join(f.root, "leave.pdf"), content: "" }), /document text/);
  } finally { await f.cleanup(); }
});

test("unconfigured and unsolicited document calls are rejected", async () => {
  const f = await fixture(false);
  try {
    const h = harness(f.dataDir, { path: path.join(f.root, "leave.pdf"), content: CONTENT });
    await assert.rejects(h.reply(), /unavailable/);
    assert.equal(h.requests[0].tools?.some(({ name }) => name === "save_document") ?? false, false);
    await writeFile(f.config, JSON.stringify({ folders: [f.root] }));
    await assert.rejects(h.reply("Draft a leave letter here in chat"), /unavailable/);
    assert.equal(h.writes.length, 0);
  } finally { await f.cleanup(); }
});

test("denial never invokes Word", async () => {
  const f = await fixture();
  try {
    const target = path.join(f.root, "leave.pdf");
    const h = harness(f.dataDir, { path: target, content: CONTENT });
    const challenge = await challengeOf(h.reply());
    await h.permissions.decideWrite({ challengeId: challenge.id, approve: false, method: "authenticated_ui" });
    await assert.rejects(h.reply(MESSAGE, challenge.id));
    assert.equal(h.writes.length, 0);
    assert.equal(existsSync(target), false);
  } finally { await f.cleanup(); }
});

test("a later collision or revoked folder approval cannot publish to the approved path", async () => {
  const f = await fixture();
  try {
    const target = path.join(f.root, "leave.pdf");
    const h = harness(f.dataDir, { path: target, content: CONTENT });
    const challenge = await challengeOf(h.reply());
    await writeFile(target, "manual file");
    const result = await approve(h, challenge);
    assert.equal(result.succeeded, false);
    assert.match(result.error, /occupied/);
    assert.equal(h.writes.length, 0);
    assert.equal(readFileSync(target, "utf8"), "manual file");
    assert.equal(existsSync(path.join(f.root, "leave (2).pdf")), false);

    const revoked = harness(f.dataDir, { path: path.join(f.root, "revoked.pdf"), content: CONTENT });
    const revokeChallenge = await challengeOf(revoked.reply());
    await writeFile(f.config, JSON.stringify({ folders: [f.outside] }));
    assert.equal((await approve(revoked, revokeChallenge)).succeeded, false);
    assert.equal(revoked.writes.length, 0);
    assert.equal(existsSync(path.join(f.root, "revoked.pdf")), false);
  } finally { await f.cleanup(); }
});

test("a collision during Word generation preserves the other file", async () => {
  const f = await fixture();
  try {
    const target = path.join(f.root, "leave.pdf");
    const h = harness(f.dataDir, { path: target, content: CONTENT }, (staged) => {
      writeFileSync(staged, WORD_OUTPUT);
      writeFileSync(target, "created while Word was running", { flag: "wx" });
    });
    const result = await approve(h, await challengeOf(h.reply()));
    assert.equal(result.succeeded, false);
    assert.equal(readFileSync(target, "utf8"), "created while Word was running");
    assert.equal(readdirSync(f.root).some((name) => name.startsWith(".bakshi-document-")), false);
  } finally { await f.cleanup(); }
});

test("unavailable Word, failed Word writes, and missing output are reported as failures", async () => {
  const f = await fixture();
  try {
    const target = path.join(f.root, "leave.pdf");
    const writers: DocumentWriter[] = [
      () => { throw new Error("Microsoft Word is not installed or could not be started."); },
      (staged) => { writeFileSync(staged, WORD_OUTPUT); throw new Error("Word failed."); },
      () => {},
    ];
    for (const [index, writer] of writers.entries()) {
      const h = harness(f.dataDir, { path: target, content: CONTENT }, writer);
      const result = await approve(h, await challengeOf(h.reply()));
      assert.equal(result.succeeded, false);
      assert.match(result.error, [/Word is not installed/, /Word failed/, /verifiable document/][index]);
      assert.equal(existsSync(target), false);
      assert.equal(readdirSync(f.root).some((name) => name.startsWith(".bakshi-document-")), false);
    }
  } finally { await f.cleanup(); }
});

