// Opens the whole site on this PC with a pretend model: no key, no money, nothing kept.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { startPretend } from "./pretend-model.mjs";

const port = process.argv[2] ?? "3205";
const { url } = await startPretend({ slow: 40 });
const OWNER_CODE = "try-bakshi-on-this-pc-only";
console.log(`Pretend model. Make the owner's account here: http://localhost:${port}/join#${OWNER_CODE}`);
const data = mkdtempSync(path.join(tmpdir(), "bakshi-college-try-"));
const shared = path.join(import.meta.dirname, "..", "data", "class");
if (existsSync(shared)) cpSync(shared, path.join(data, "class"), { recursive: true });
const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "dev", "--webpack", "--hostname", "localhost", "--port", port], {
  cwd: path.join(import.meta.dirname, ".."), stdio: "inherit",
  env: { ...process.env, COLLEGE_DATA_DIR: data, COLLEGE_TEST_MODEL: url, OWNER_CODE, GEMINI_API_KEY: "pretend", GEMINI_PLAN: "free" },
});
next.on("exit", code => process.exit(code ?? 0));
