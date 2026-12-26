// Runs on the owner's PC: takes the text of one folder of his Bakshi course files and makes the class files every student of the website can ask about.
// Only text travels, never the files themselves; student numbers, email addresses and phone numbers are taken out.
//   node server/class-files.mjs "<Bakshi data>/study" "<folder inside the course files>" "Old folder name=Subject name" ...
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Scans misread numbers, so whatever stands behind "Reg. No." goes as well.
const PERSONAL = [/(?<=\bReg\. ?No\.[^\d\n]{0,30}\n{0,2}[|: ]{0,4})\d{2}[\w ]{4,12}\d/g, /\b\d{2}[A-Z]{3,6} ?\d{5,6}\b/g, /[\w.+-]+@[\w-]+(?:\.[\w-]+)*/g, /(?<!\d)(?:\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)/g];
export const withoutPersonal = text => PERSONAL.reduce((left, part) => left.replace(part, "[left out]"), text);

/** Everything below `folder` ("." for all of the course files; files added one by one stay private), with the first folder under it as the subject (at least two subjects, or the library names them differently). */
export function classFiles(study, folder, names = {}) {
  const start = folder === "." ? "" : `${folder.replaceAll("\\", "/").replace(/\/+$/, "")}/`;
  const files = readdirSync(study).filter(name => /^[a-f0-9]{8}\.json$/.test(name)).flatMap(name => JSON.parse(readFileSync(path.join(study, name), "utf8")));
  return files.filter(({ rel, pages }) => rel.startsWith(start) && pages.length).map(({ id, rel, size, changed, pages }) => {
    const [subject, ...rest] = rel.slice(start.length).split("/");
    return { id, rel: [names[subject] ?? subject, ...rest].join("/"), size, changed, pages: pages.map(({ text, how }) => ({ text: withoutPersonal(text), how })) };
  }).filter(({ rel }) => rel.includes("/"));
}

export function writeClass(target, files) {
  const id = randomUUID().slice(0, 8); // A new name each time: a running website still holds the old one and may write it once more.
  const next = `${target}.new`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(path.join(next, "study"), { recursive: true });
  writeFileSync(path.join(next, "study", `${id}.json`), JSON.stringify(files));
  // There is no such folder: the library then keeps the text it has.
  writeFileSync(path.join(next, "study", "sources.json"), JSON.stringify([{ id, label: "Class", folder: "class-files-are-text-only", added: false }]));
  rmSync(target, { recursive: true, force: true });
  renameSync(next, target);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [study, folder, ...renames] = process.argv.slice(2);
  if (!study || !folder) throw new Error('Use: class-files.mjs "<Bakshi data>/study" "<folder>" "Old name=New name" ...');
  const files = classFiles(study, folder, Object.fromEntries(renames.map(entry => entry.split("="))));
  if (!files.length) throw new Error("No course files were found in that folder.");
  writeClass(path.resolve(import.meta.dirname, "..", "data", "class"), files);
  const subjects = Map.groupBy(files, ({ rel }) => rel.split("/")[0]);
  for (const [name, list] of subjects) console.log(`${name}: ${list.length} files, ${list.reduce((sum, { pages }) => sum + pages.length, 0)} pages, ${list.flatMap(({ pages }) => pages).filter(({ how }) => how === "scan").length} of them roughly read scans`);
}
