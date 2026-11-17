// Operator-only: not registered as a model, web, or voice tool.
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFile, realpath, lstat, writeFile, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { loadComputerAllowlist, resolveAllowlistedProject } from "../core/integrations/allowlist.ts";

export async function reviewPatch({ root, file, before, after, confirm, reverse = false }) {
  // Only ordinary tracked source files; no scripts, configs, links, renames or binary patches.
  if (!/^(?:src|core|components|voice)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:ts|tsx|py)$/.test(file)
    || file.length > 220 || ![before, after].every(s => typeof s === "string" && /^[\x20-\x7e]{1,180}$/.test(s))
    || before === after) throw Error("Expected one exact printable source-line replacement.");
  root = await realpath(root);
  const target = path.resolve(root, file);
  if (await realpath(target) !== target || !(await lstat(target)).isFile()) throw Error("Linked paths are not eligible.");
  const env = Object.fromEntries(["PATH", "SystemRoot", "TEMP", "TMP", "LANG"].flatMap(k => process.env[k] ? [[k, process.env[k]]] : []));
  const git = (args, input) => spawnSync("git", ["-c", "safe.directory=" + root.replaceAll("\\", "/"), "-C", root, ...args], {
    env, input, encoding: "utf8", windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024,
  });
  const top = git(["rev-parse", "--show-toplevel"]);
  if (top.status !== 0 || path.resolve(top.stdout.trim()) !== root) throw Error("Not the approved repository root.");
  const entry = git(["ls-files", "--stage", "--", file]);
  if (entry.status !== 0 || !/^100(?:644|755) [a-f0-9]+ 0\t/.test(entry.stdout)) throw Error("File must be tracked regular source.");
  const original = await readFile(target);
  if (original.length > 256 * 1024 || original.includes(0)) throw Error("File too large or binary.");
  const source = original.toString("utf8");
  if (!Buffer.from(source).equals(original)) throw Error("Expected UTF-8 source.");
  const lines = source.split(/\r?\n/);
  const from = reverse ? after : before, to = reverse ? before : after;
  const i = lines.indexOf(from);
  if (i < 0 || i !== lines.lastIndexOf(from) || i === lines.length - 1 || lines.includes(to)) throw Error("Expected one uniquely reversible, newline-terminated line.");
  // A zero-context hunk is used only for this exact, unique line. Reject offsets,
  // stale previews and unrelated edits by rechecking the entire file digest.
  const diff = `--- a/${file}\n+++ b/${file}\n@@ -${i + 1} +${i + 1} @@\n-${from}\n+${to}\n`;
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  if (!await confirm(diff)) return { applied: false };
  // Do not let Git clean/smudge filters or autocrlf rewrite unrelated lines.
  const replacement = source.split(/(?<=\n)/).map((line, index) => index === i ? to + line.slice(from.length) : line).join("");
  if (await realpath(target) !== target) throw Error("Linked paths are not eligible.");
  const temporary = path.join(path.dirname(target), ".ultron-review-" + randomUUID() + ".tmp");
  const stat = await lstat(target);
  await writeFile(temporary, replacement, {flag: "wx", mode: stat.mode});
  try {
    if (await realpath(target) !== target || digest(await readFile(target)) !== digest(original)) throw Error("Source changed since preview.");
    const backup = git(["hash-object", "-w", "--stdin"], original);
    if (backup.status !== 0 || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(backup.stdout.trim())) throw Error("Could not preserve original bytes.");
    await rename(temporary, target);
    return { applied: true, preimage: backup.stdout.trim() };
  } finally { await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [projectId, file, mode = "preview"] = process.argv.slice(2);
    if (!["preview", "apply", "revert"].includes(mode) || !process.stdin.isTTY) throw Error("Use an interactive terminal with PROJECT FILE [preview|apply|revert].");
    const data = process.env.ULTRON_DATA_DIR || ".ultron";
    const project = resolveAllowlistedProject(await loadComputerAllowlist(data), projectId);
    const ui = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const before = await ui.question("Original line (exact): ");
      const after = await ui.question("Replacement line: ");
      const result = await reviewPatch({ root: project.path, file, before, after, reverse: mode === "revert",
        confirm: async diff => {
          console.log(diff);
          return mode !== "preview" && (await ui.question(`Type ${mode.toUpperCase()} to proceed: `)) === mode.toUpperCase();
        } });
      console.log(result.applied ? "Change applied. Local Git preimage: " + result.preimage + ". Run the approved tests." : "Nothing changed.");
    } finally { ui.close(); }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
