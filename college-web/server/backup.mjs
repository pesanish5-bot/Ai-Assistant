// A copy of the data once a day, three days kept. It helps against a mistake or a broken file, not against losing the whole server.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

const KEEP = 3;
const [data, copies] = process.argv.slice(2);
if (!data || !copies) throw new Error("Use: backup.mjs <data folder> <folder for copies>");
const today = path.join(copies, new Date().toISOString().slice(0, 10));
mkdirSync(today, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(path.join(data, "college.sqlite"), { readOnly: true });
await backup(db, path.join(today, "college.sqlite"));
db.close();
mkdirSync(path.join(data, "students"), { recursive: true });
// A file that a student changes during the copy is no reason to lose the rest (tar then ends with 1).
try { execFileSync("tar", ["-czf", "students.tar.gz", "-C", path.resolve(data), "students"], { cwd: today, stdio: "inherit" }); } catch (error) { if (error.status !== 1) throw error; }
for (const old of readdirSync(copies).filter(name => /^\d{4}-\d\d-\d\d$/.test(name)).sort().slice(0, -KEEP)) rmSync(path.join(copies, old), { recursive: true });
