// Makes bakshi-college.tar.gz: the built website with everything it needs, to copy to the server. Build first: npm run pack
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const web = path.resolve(import.meta.dirname, "..");
const root = path.dirname(realpathSync(path.join(web, "..", "node_modules")));
const built = path.join(web, ".next", "standalone");
const folder = mkdtempSync(path.join(tmpdir(), "bakshi-pack-"));
try {
  const app = path.join(folder, "app", "college-web");
  // A key in a local .env file must never travel. Next copies those files beside the server.
  const plain = file => !path.basename(file).startsWith(".env");
  cpSync(path.join(built, path.relative(root, web)), app, { recursive: true, filter: plain });
  cpSync(path.join(web, ".next", "static"), path.join(app, ".next", "static"), { recursive: true });
  cpSync(path.join(web, "public"), path.join(app, "public"), { recursive: true });
  // sharp is for resizing pictures of a website and made for this PC's system; it is not used.
  cpSync(path.join(built, "node_modules"), path.join(folder, "app", "node_modules"), { recursive: true, filter: file => plain(file) && !/[\\/]node_modules[\\/](?:sharp|@img|@emnapi)$/.test(file) });
  // The class files travel with every version (server/class-files.mjs makes them).
  const shared = path.join(web, "data", "class");
  const parts = ["app", "setup.sh", "backup.mjs"];
  if (existsSync(shared)) { cpSync(shared, path.join(folder, "class"), { recursive: true }); parts.push("class"); }
  for (const name of ["setup.sh", "backup.mjs"]) cpSync(path.join(import.meta.dirname, name), path.join(folder, name));
  const wrong = readdirSync(folder, { recursive: true }).filter(name => /\.node$|(?:^|[\\/])\.env|\.sqlite/.test(name));
  if (wrong.length || !existsSync(path.join(app, "server.js"))) throw new Error(`This must not be in the package: ${wrong.join(", ") || "no server.js"}`);
  const target = path.join(web, ".next", "bakshi-college.tar.gz");
  execFileSync("tar", ["-czf", path.relative(folder, target), ...parts], { cwd: folder, stdio: "inherit" });
  console.log(target);
} finally { rmSync(folder, { recursive: true, force: true }); }
