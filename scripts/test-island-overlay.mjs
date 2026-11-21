// Opt-in: requires Windows, installed Electron, and Ultron's existing dev server.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = path.resolve(process.env.ULTRON_DATA_DIR || path.join(root, "..", "data"));
mkdirSync(data, { recursive: true });
const output = mkdtempSync(path.join(data, "island-smoke-"));
const allowed = new Set(["SYSTEMROOT", "WINDIR", "TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "USERPROFILE", "PATH"]);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toUpperCase())));
Object.assign(env, {
  ULTRON_DATA_DIR: output, ULTRON_ISLAND_TEST_OUTPUT: output,
  ULTRON_LOCAL_BASE_URL: "http://localhost:3000",
  ULTRON_ISLAND_PIPE: String.raw`\\.\pipe\ultron-island-` + randomBytes(16).toString("hex"),
});
const child = spawn(path.join(root, "node_modules", "electron", "dist", "electron.exe"),
  [path.join(root, "electron", "test-island.cjs")], { cwd: root, env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
let passed = false;
child.stdout.setEncoding("utf8");
child.stdout.on("data", text => {
  process.stdout.write(text);
  if (text.includes("ISLAND_SMOKE_PASS")) passed = true;
});
const timeout = setTimeout(() => { child.kill(); process.exitCode = 1; }, 60_000);
child.on("error", error => { clearTimeout(timeout); console.error(`Island launch failed: ${error.code}`); process.exitCode = 1; });
child.on("close", code => { // "close" waits for stdout to drain, so the pass line is seen.
  clearTimeout(timeout);
  console.log(`Island test artifacts: ${output}`);
  // The overlay also exits 0 when it gives up, so only an explicit pass counts.
  process.exitCode = code === 0 && passed ? 0 : 1;
});
