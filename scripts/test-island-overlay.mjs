// Opt-in: requires Windows, installed Electron, and Ultron's existing dev server.
import { spawn } from "node:child_process";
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
});
const child = spawn(path.join(root, "node_modules", "electron", "dist", "electron.exe"),
  [path.join(root, "electron", "test-island.cjs")], { cwd: root, env, windowsHide: true, stdio: ["pipe", "inherit", "inherit"] });
const timeout = setTimeout(() => { child.kill(); process.exitCode = 1; }, 60_000);
child.on("error", error => { clearTimeout(timeout); console.error(`Island launch failed: ${error.code}`); process.exitCode = 1; });
child.on("exit", code => {
  clearTimeout(timeout);
  console.log(`Island test artifacts: ${output}`);
  process.exitCode = code === 0 ? 0 : 1;
});
