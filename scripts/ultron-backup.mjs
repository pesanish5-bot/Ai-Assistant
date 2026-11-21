#!/usr/bin/env node
// Encrypted backup of Ultron's private data, code history and checkpoints.
//
//   npm run ultron:backup                      back up to E:\UltronBackups
//   npm run ultron:backup -- --dry-run         show what would be saved
//   npm run ultron:backup -- --dest D:\Backups --keep 5
//   npm run ultron:restore -- <file.ultbk>     decrypt into a NEW folder
//
// Format: "ULTBK1\0\0" | scrypt logN (1 byte) | salt (16) | IV (12) |
// AES-256-GCM ciphertext of a .tar.gz | GCM tag (16). The header is
// authenticated. The password is typed privately and never stored; a lost
// password cannot be recovered. Restore never overwrites live data.

import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import {
  closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync,
  readSync, readdirSync, renameSync, rmSync, statSync,
} from "node:fs";
import path from "node:path";
import { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

export const MAGIC = Buffer.from("ULTBK1\0\0", "latin1");
export const HEADER_LENGTH = MAGIC.length + 1 + 16 + 12;
const TAG_LENGTH = 16;
const DEFAULT_LOG_N = 17;
const BACKUP_NAME = /^ultron-backup-\d{8}-\d{6}\.ultbk$/;

/** @param {string} password @param {Buffer} salt @param {number} logN @returns {Promise<Buffer>} */
export function deriveKey(password, salt, logN) {
  if (!Number.isInteger(logN) || logN < 14 || logN > 20) throw new Error("Unsupported backup key strength.");
  return new Promise((resolve, reject) => {
    scryptCallback(password.normalize("NFC"), salt, 32,
      { N: 2 ** logN, r: 8, p: 1, maxmem: 512 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/**
 * Encrypt a readable stream into outFile (created fresh; never overwritten).
 * @param {NodeJS.ReadableStream} source @param {string} password @param {string} outFile
 */
export async function encryptToFile(source, password, outFile, logN = DEFAULT_LOG_N) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(password, salt, logN);
  const header = Buffer.concat([MAGIC, Buffer.from([logN]), salt, iv]);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(header);
  let headerWritten = false;
  const frame = new Transform({
    transform(chunk, _encoding, callback) {
      if (!headerWritten) { headerWritten = true; this.push(header); }
      callback(null, chunk);
    },
    flush(callback) {
      if (!headerWritten) this.push(header);
      this.push(cipher.getAuthTag());
      callback();
    },
  });
  await pipeline(source, cipher, frame, createWriteStream(outFile, { flags: "wx" }));
}

/**
 * Decrypt inFile into destination. Output is only trustworthy once this resolves:
 * a wrong password or any tampering rejects at the end.
 * @param {string} inFile @param {string} password @param {NodeJS.WritableStream} destination
 */
export async function decryptToStream(inFile, password, destination) {
  const size = statSync(inFile).size;
  if (size < HEADER_LENGTH + TAG_LENGTH) throw new Error("This is not an Ultron backup file.");
  const fd = openSync(inFile, "r");
  const header = Buffer.alloc(HEADER_LENGTH);
  const tag = Buffer.alloc(TAG_LENGTH);
  try {
    readSync(fd, header, 0, HEADER_LENGTH, 0);
    readSync(fd, tag, 0, TAG_LENGTH, size - TAG_LENGTH);
  } finally {
    closeSync(fd);
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("This is not an Ultron backup file.");
  const logN = header[MAGIC.length];
  const salt = header.subarray(MAGIC.length + 1, MAGIC.length + 17);
  const iv = header.subarray(MAGIC.length + 17, HEADER_LENGTH);
  const key = await deriveKey(password, salt, logN);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const body = size - TAG_LENGTH > HEADER_LENGTH
    ? createReadStream(inFile, { start: HEADER_LENGTH, end: size - TAG_LENGTH - 1 })
    : Readable.from([]);
  try {
    await pipeline(body, decipher, destination);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/auth|unable to authenticate/i.test(message)) {
      throw new Error("Wrong password, or the backup file is damaged.");
    }
    throw error;
  }
}

/** Backups beyond the newest `keep`, by name (names embed a sortable timestamp). */
export function selectExpired(names, keep) {
  return names.filter((name) => BACKUP_NAME.test(name)).sort().reverse().slice(Math.max(1, keep));
}

export function timestamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-`
    + `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error("Run this in a terminal so the password can be typed privately."));
      return;
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
    };
    const onData = (input) => {
      for (const character of input) {
        if (character === "\r" || character === "\n") { finish(); resolve(value); return; }
        if (character === "\u0003") { finish(); reject(new Error("Cancelled.")); return; }
        if (character === "\u007f" || character === "\b") { value = value.slice(0, -1); continue; }
        value += character;
      }
    };
    stdin.on("data", onData);
  });
}

function parseArgs(argv) {
  const options = { dest: process.env.ULTRON_BACKUP_DEST || "E:\\UltronBackups", keep: 10, dryRun: false, restore: null, into: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const next = () => {
      const value = argv[++index];
      if (!value) throw new Error(`${argument} needs a value.`);
      return value;
    };
    if (argument === "--dest") options.dest = next();
    else if (argument === "--keep") options.keep = Number.parseInt(next(), 10);
    else if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--restore") options.restore = next();
    else if (argument === "--into") options.into = next();
    else throw new Error(`Unknown option ${argument}.`);
  }
  if (!Number.isInteger(options.keep) || options.keep < 1) throw new Error("--keep must be 1 or more.");
  return options;
}

function folderSize(target) {
  let total = 0;
  let files = 0;
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      const inner = folderSize(full);
      total += inner.total;
      files += inner.files;
    } else if (entry.isFile()) {
      total += statSync(full).size;
      files += 1;
    }
  }
  return { total, files };
}

const tarExecutable = () => (process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar");

function runTar(args, onStdout) {
  const child = spawn(tarExecutable(), args, { stdio: ["ignore", onStdout ? "pipe" : "inherit", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const exited = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`tar failed (exit ${code}): ${stderr.trim().slice(0, 400)}`))));
  });
  return { child, exited };
}

async function askNewPassword() {
  const password = await promptHidden("Backup password (12+ characters, write it down somewhere safe): ");
  if (password.length < 12) throw new Error("Password must be at least 12 characters.");
  const again = await promptHidden("Type it again: ");
  if (again !== password) throw new Error("Passwords did not match.");
  return password;
}

async function backup(options, repoDir, root) {
  const sources = ["data", "checkpoints"].filter((name) => existsSync(path.join(root, name)));
  console.log(`Ultron folder: ${root}`);
  for (const name of sources) {
    const { total, files } = folderSize(path.join(root, name));
    console.log(`  include ${name}: ${files} files, ${(total / 1024 / 1024).toFixed(1)} MB`);
  }
  console.log("  include git history of all branches (bundle)");
  console.log("  excluded: models, python-env, cache, logs, .env.local (re-create or re-download these)");
  console.log(`Destination: ${options.dest} (keeping the newest ${options.keep})`);
  if (options.dryRun) {
    console.log("Dry run: nothing was written.");
    return;
  }
  if (!existsSync(path.parse(path.resolve(options.dest)).root)) throw new Error(`Drive for ${options.dest} is not available.`);

  const password = await askNewPassword();
  const stamp = timestamp();
  const staging = path.join(root, "cache", `backup-staging-${stamp}`);
  mkdirSync(staging, { recursive: true });
  mkdirSync(options.dest, { recursive: true });
  const finalFile = path.join(options.dest, `ultron-backup-${stamp}.ultbk`);
  const partial = `${finalFile}.partial`;
  try {
    execFileSync("git", ["-c", `safe.directory=${repoDir.replaceAll("\\", "/")}`, "-C", repoDir,
      "bundle", "create", path.join(staging, "ultron-repo.bundle"), "--all"], { stdio: ["ignore", "ignore", "pipe"] });
    const { child, exited } = runTar(
      ["-czf", "-", "-C", root, ...sources, "-C", staging, "ultron-repo.bundle"], true);
    await Promise.all([encryptToFile(child.stdout, password, partial), exited]);
    console.log("Encrypted. Verifying the backup can be decrypted...");
    await decryptToStream(partial, password, new Writable({ write(_chunk, _encoding, callback) { callback(); } }));
    renameSync(partial, finalFile);
    console.log(`Backup saved and verified: ${finalFile} (${(statSync(finalFile).size / 1024 / 1024).toFixed(1)} MB)`);
    for (const name of selectExpired(readdirSync(options.dest), options.keep)) {
      rmSync(path.join(options.dest, name));
      console.log(`  removed older backup ${name}`);
    }
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

async function restore(options, root) {
  const source = path.resolve(options.restore);
  const target = path.resolve(options.into || path.join(root, `restore-${timestamp()}`));
  if (existsSync(target) && readdirSync(target).length > 0) throw new Error(`${target} is not empty; choose a new folder.`);
  mkdirSync(target, { recursive: true });
  const password = await promptHidden("Backup password: ");
  const archive = path.join(target, "backup.tar.gz");
  try {
    await decryptToStream(source, password, createWriteStream(archive, { flags: "wx" }));
  } catch (error) {
    rmSync(archive, { force: true });
    throw error;
  }
  await runTar(["-xzf", archive, "-C", target], false).exited;
  rmSync(archive);
  console.log(`Restored into ${target}`);
  console.log("Nothing live was changed. Review it, then copy data\\ back yourself with Ultron stopped.");
  console.log(`Code history: git clone "${path.join(target, "ultron-repo.bundle")}" Ai-Assistant-restored`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const root = path.resolve(repoDir, "..");
  if (options.restore) await restore(options, root);
  else await backup(options, repoDir, root);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Exit explicitly once all work has settled so a lingering stdin/child handle
  // can never leave the command hanging after success or failure.
  main().then(() => process.exit(0), (error) => {
    console.error(`Ultron backup failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
