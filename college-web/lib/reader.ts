import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { PageDescriber } from "../../core/studyFiles.ts";
import { readPdfText, readStudyFile, studyPagePictures, type StudyPage } from "../../core/integrations/studyReader.ts";
import { printPdf } from "../../core/integrations/pdfPrinter.ts";

const run = promisify(execFile);
const PICTURE = /\.jpe?g$/i;
export const UNREAD = "[This page is a picture and has not been read yet.]";

/** Scanned pages as pictures: Windows' own renderer on the owner's PC, poppler on a Linux server. */
export async function pagePictures(file: string, pages: number[]): Promise<Map<number, Buffer>> {
  // Photos are made smaller and cleaned before they are stored, so they go as they are.
  if (PICTURE.test(file)) return new Map([[1, await readFile(file)]]);
  if (process.platform === "win32") return studyPagePictures(file, pages);
  const folder = await mkdtemp(path.join(tmpdir(), "bakshi-pages-"));
  try {
    const pictures = new Map<number, Buffer>();
    for (const page of pages) {
      await run("/usr/bin/pdftoppm", ["-jpeg", "-f", String(page), "-l", String(page), "-scale-to-x", "1600", "-scale-to-y", "-1", file, path.join(folder, `p${page}`)], { timeout: 60_000 });
      const made = (await readdir(folder)).find(name => name.startsWith(`p${page}-`));
      if (made) pictures.set(page, await readFile(path.join(folder, made)));
    }
    return pictures;
  } finally { await rm(folder, { recursive: true, force: true }); }
}

/** Text where a file has text; pages that are only pictures are looked at by the model, as far as today's allowance goes. */
export function studyReader(look: PageDescriber) {
  return async (file: string): Promise<StudyPage[]> => {
    const scan = PICTURE.test(file);
    if (!scan && !/\.pdf$/i.test(file)) return readStudyFile(file);
    const { texts, thin } = scan ? { texts: [""], thin: [1] } : await readPdfText(file);
    if (!texts.length) throw new Error("It could not be opened. It may be locked with a password or damaged.");
    const pages = texts.map((text): StudyPage => ({ text, how: "text" }));
    const waiting = [...thin];
    const next = async () => {
      for (let page = waiting.shift(); page; page = waiting.shift()) {
        const old = pages[page - 1]!.text;
        try {
          const jpeg = (await pagePictures(file, [page])).get(page);
          pages[page - 1] = { text: jpeg && (await look(jpeg)).trim() || old, how: "text" };
        } catch {
          // Out of allowance, or the model is busy: these pages stay marked and are looked at when they are needed.
          for (const left of [page, ...waiting.splice(0)]) pages[left - 1] = { text: pages[left - 1]!.text || UNREAD, how: "scan" };
        }
      }
    };
    await Promise.all([next(), next(), next()]);
    return pages;
  };
}

let line: Promise<unknown> = Promise.resolve();

/** One print at a time for everyone: a browser needs more memory than the rest of the site. */
export function printOne(html: string): ReturnType<typeof printPdf> {
  const mine = line.then(() => printPdf(html, process.env.PDF_BROWSER?.trim() || undefined, async file => (await readPdfText(file)).texts));
  line = mine.catch(() => undefined);
  return mine;
}
