import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";

import { HEADER_LENGTH, decryptToStream, encryptToFile, selectExpired } from "../scripts/ultron-backup.mjs";

const FAST = 14; // Low scrypt cost keeps tests quick; real backups use 2^17.

function withTemp(run: (dir: string) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ultron-backup-test-"));
    try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
}

async function decryptToBuffer(file: string, password: string): Promise<Buffer> {
  const out = `${file}.out`;
  await decryptToStream(file, password, createWriteStream(out));
  return readFileSync(out);
}

test("backup round-trips and the file does not contain the plaintext", withTemp(async (dir) => {
  const secret = Buffer.from("vault note: private reminder text ".repeat(2000));
  const file = path.join(dir, "a.ultbk");
  await encryptToFile(Readable.from([secret.subarray(0, 5000), secret.subarray(5000)]), "correct horse battery", file, FAST);
  assert.ok(!readFileSync(file).includes(Buffer.from("private reminder")));
  assert.deepEqual(await decryptToBuffer(file, "correct horse battery"), secret);
}));

test("a wrong password is rejected", withTemp(async (dir) => {
  const file = path.join(dir, "a.ultbk");
  await encryptToFile(Readable.from([Buffer.from("hello")]), "correct horse battery", file, FAST);
  await assert.rejects(decryptToBuffer(file, "wrong password here"), /Wrong password|damaged/);
}));

test("tampering with the body or the header is detected", withTemp(async (dir) => {
  const file = path.join(dir, "a.ultbk");
  await encryptToFile(Readable.from([Buffer.from("hello world, this is data")]), "correct horse battery", file, FAST);
  const original = readFileSync(file);
  const body = Buffer.from(original);
  body[HEADER_LENGTH + 2] ^= 0x01;
  writeFileSync(file, body);
  await assert.rejects(decryptToBuffer(file, "correct horse battery"), /Wrong password|damaged/);
  const header = Buffer.from(original);
  header[HEADER_LENGTH - 1] ^= 0x01; // IV byte; the header is authenticated.
  writeFileSync(file, header);
  await assert.rejects(decryptToBuffer(file, "correct horse battery"));
}));

test("an existing backup file is never overwritten", withTemp(async (dir) => {
  const file = path.join(dir, "a.ultbk");
  writeFileSync(file, "keep me");
  await assert.rejects(encryptToFile(Readable.from([Buffer.from("x")]), "correct horse battery", file, FAST));
  assert.equal(readFileSync(file, "utf8"), "keep me");
}));

test("retention removes only the oldest Ultron backups beyond the limit", () => {
  const names = [
    "ultron-backup-20261101-090000.ultbk",
    "ultron-backup-20261121-090000.ultbk",
    "ultron-backup-20261115-090000.ultbk",
    "ultron-backup-20261120-090000.ultbk.partial",
    "my-photos.zip",
  ];
  assert.deepEqual(selectExpired(names, 2), ["ultron-backup-20261101-090000.ultbk"]);
  assert.deepEqual(selectExpired(names, 0), selectExpired(names, 1));
});
