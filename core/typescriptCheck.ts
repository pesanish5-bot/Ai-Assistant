import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";

export interface TypeCheck { js: string | null; exact: boolean; errors: Array<{ line: number; text: string }> }
export const TYPESCRIPT_LIMIT = 50_000;

/** Types are checked in a process of its own: it may read only the installed packages, and its memory is free again afterwards. */
export function checkTypeScript(code: string, root = process.cwd()): Promise<TypeCheck> {
  const script = path.join(root, "scripts", "ts-check.mjs"), packages = path.join(root, "node_modules");
  const allowed = [...new Set([script, realpathSync(script), packages, realpathSync(packages)])].map(file => `--allow-fs-read=${file}`);
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, ["--permission", ...allowed, "--max-old-space-size=400", script],
      { cwd: root, env: { NODE_ENV: process.env.NODE_ENV, SystemRoot: process.env.SystemRoot }, timeout: 20_000, maxBuffer: 1_000_000, windowsHide: true }, (error, stdout) => {
        try { if (error) throw error; resolve(JSON.parse(stdout) as TypeCheck); } catch { reject(new Error("TypeScript could not be checked.")); }
      });
    child.stdin!.on("error", () => {}); // it ended before it read everything; the callback says so
    child.stdin!.end(code);
  });
}
