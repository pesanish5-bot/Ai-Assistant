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


/** A file Word would accept, as far as our own checks go. */
const PDF = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n";

function changer(dataDir: string, options: { writer?: DocumentWriter; text?: string; courseFile?: (name: string) => string | undefined } = {}) {
  const jobs: Array<{ target: string; source: string; edits: unknown; copy: string }> = [];
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
  const registry = new ToolRegistry(permissions, new MemoryLogger());
  const documents = createDocumentTool(createFileTools(dataDir), options.writer ?? ((target, _content, change) => {
    jobs.push({ target, source: change!.source, edits: change!.edits, copy: readFileSync(change!.source, "utf8") });
    writeFileSync(target, WORD_OUTPUT, { flag: "wx" });
    return 2;
  }), { read: async () => [{ text: options.text ?? "Name: Riya\nLeave on\n3 January", how: "text" }], courseFile: options.courseFile });
  documents.register(registry);
  async function save(id: string) {
    const ask = (confirmationId?: string) => registry.invoke("change_document", { id }, { requestId: "t", message: "change", confirmationId });
    const challenge = await challengeOf(ask());
    await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    return ask(challenge.id);
  }
  return { documents, jobs, save, registry, permissions };
}

test("a PDF becomes a Word copy; Word gets its own copy and the original stays", async () => {
  const f = await fixture();
  try {
    const source = path.join(f.root, "Notes.pdf");
    await writeFile(source, PDF);
    await writeFile(path.join(f.root, "Notes.docx"), "already here");
    const h = changer(f.dataDir);
    const ready = await h.documents.prepareChange({ source: "notes.PDF", target: path.join(f.root, "Notes.docx"), edits: [] });
    const made = path.join(f.root, "Notes (2).docx");
    assert.equal(ready.preview.file, made);
    assert.match(ready.preview.diff, /Copy of .*Notes\.pdf[\s\S]*original file stays/);
    assert.deepEqual(await h.save(ready.id), { succeeded: true, path: made });
    assert.equal(path.basename(h.jobs[0]!.source), "source.pdf");
    assert.equal(h.jobs[0]!.copy, PDF);
    assert.equal(readFileSync(source, "utf8"), PDF);
    assert.equal(readFileSync(path.join(f.root, "Notes.docx"), "utf8"), "already here");
    assert.equal(readdirSync(f.root).some((name) => name.startsWith(".bakshi-document-")), false);
  } finally { await f.cleanup(); }
});

test("changed words are shown first, must be in the file, and the count is reported", async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.root, "leave.pdf"), PDF);
    const h = changer(f.dataDir);
    const change = (edits: Array<{ find: string; replace: string }>, target = path.join(f.root, "leave.pdf")) => h.documents.prepareChange({ source: "leave.pdf", target, edits });
    const ready = await change([{ find: "Leave on 3 January", replace: "Leave on 5 January" }, { find: "Riya", replace: "" }]);
    assert.match(ready.preview.diff, /Change: Leave on 3 January\n\+ +to: Leave on 5 January\n\+ +in 1 place:\n.*\n\+Change: Riya\n\+ +to: \(nothing/);
    const marks = changer(f.dataDir, { text: "Rivers 41\nLine 41 of the text" });
    const both = await marks.documents.prepareChange({ source: "leave.pdf", target: path.join(f.root, "marks.docx"), edits: [{ find: "41", replace: "45" }] });
    assert.match(both.preview.diff, /in 2 places:\n.*Rivers \[41\] Line.*\n.*Line \[41\] of the text/);
    assert.deepEqual(await h.save(ready.id), { succeeded: true, path: path.join(f.root, "leave (2).pdf"), replaced: 2 });
    await assert.rejects(change([{ find: "Asha", replace: "Riya" }]), /"Asha" is not in leave\.pdf/);
    await assert.rejects(change([{ find: "a\nb", replace: "c" }]), /one line/);
    await assert.rejects(change([{ find: "x".repeat(256), replace: "c" }]), /255/);
    await assert.rejects(change([]), /Nothing would change/);

    // The owner approved one version of the file; another one is not used.
    const old = await change([], path.join(f.root, "late.docx"));
    await writeFile(path.join(f.root, "leave.pdf"), PDF + "changed");
    await assert.rejects(h.save(old.id), /changed after you saw the preview/);
    assert.equal(existsSync(path.join(f.root, "late.docx")), false);
    assert.equal(readdirSync(f.root).some((name) => name.startsWith(".bakshi-document-")), false);
  } finally { await f.cleanup(); }
});

test("locked, false, outside and linked documents are refused; a course file is found by name", async () => {
  const f = await fixture();
  try {
    const target = path.join(f.root, "out.docx");
    const course = path.join(f.outside, "Unit 1.pdf");
    await writeFile(course, PDF);
    await writeFile(path.join(f.root, "locked.pdf"), PDF + "/Encrypt 5 0 R");
    await writeFile(path.join(f.root, "fake.pdf"), "hello");
    await writeFile(path.join(f.root, "locked.docx"), Buffer.from("d0cf11e0a1b11ae1", "hex"));
    await symlink(f.outside, path.join(f.root, "linked"), "junction");
    const h = changer(f.dataDir, { courseFile: (name) => name === "Unit 1.pdf" ? course : undefined });
    const change = (source: string) => h.documents.prepareChange({ source, target, edits: [] });
    await assert.rejects(change("locked.pdf"), /locked/);
    await assert.rejects(change("locked.docx"), /locked|Nothing/);
    await assert.rejects(change("fake.pdf"), /not a real PDF/);
    await assert.rejects(change(course), /outside/);
    await assert.rejects(change(path.join(f.root, "linked", "Unit 1.pdf")), /[Ll]inked/);
    await assert.rejects(change("..\\outside\\Unit 1.pdf"), /name alone/);
    await assert.rejects(change("missing.pdf"), /No file called/);
    await assert.rejects(change("notes.txt"), /\.pdf and \.docx/);
    const ready = await change("Unit 1.pdf");
    assert.deepEqual(await h.save(ready.id), { succeeded: true, path: target });
    assert.equal(readFileSync(course, "utf8"), PDF);
  } finally { await f.cleanup(); }
});

test("the brain offers document changes for a document, and for the request right after it", async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.root, "leave.pdf"), PDF);
    const offered: string[][] = [];
    const provider: LanguageModelProvider = { id: "fixture", async generate(request) {
      offered.push(request.tools?.map(({ name }) => name) ?? []);
      if (request.continuation?.length || !offered.at(-1)!.includes("change_document")) return { model: "fixture", text: "ok" };
      return { model: "fixture", text: "", output: [{}], toolCalls: [{ name: "change_document", callId: "c", arguments: JSON.stringify({ source: "leave.pdf", target: path.join(f.root, "leave.docx"), edits: [] }) }] };
    } };
    const permissions = new PermissionService(new MemoryPermissionGrantStore(), undefined, { enableTrustedWrites: true });
    const brain = new ConversationBrain(provider, new ToolRegistry(permissions, new MemoryLogger()), { files: createFileTools(f.dataDir), documentWriter: () => assert.fail("not approved") });
    const say = (message: string) => brain.reply("s", [{ role: "user", content: message }], { message, requestId: message });
    const target = path.join(f.root, "leave.docx");
    await say("Make the date 5 January");
    assert.ok(!offered.at(-1)!.includes("change_document"));
    const challenge = await challengeOf(say("Turn leave.pdf into an editable Word file"));
    assert.equal(challenge.toolName, "change_document");
    assert.ok(challenge.approvalSummary?.includes(target));
    await challengeOf(say("Now make the date 5 January"));
    await say("How are you?");
    assert.ok(!offered.at(-1)!.includes("change_document"));
  } finally { await f.cleanup(); }
});
