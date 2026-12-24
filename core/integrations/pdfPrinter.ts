import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { defaultEdgePath } from "./ownBrowser.ts";
import { readStudyFile } from "./studyReader.ts";

const run = promisify(execFile);

/** Prints a page Bakshi built himself with the Edge that comes with Windows, and reads the result back. The study website brings its own Chromium and reader. */
export async function printPdf(html: string, edge = defaultEdgePath(), read: (file: string) => Promise<string[]> = async file => (await readStudyFile(file)).map(({ text }) => text)): Promise<{ pdf: Buffer; pages: string[] }> {
  if (!edge) throw new Error("Microsoft Edge is needed to make a PDF.");
  const folder = await mkdtemp(path.join(tmpdir(), "bakshi-pdf-"));
  try {
    const [page, target] = [path.join(folder, "page.html"), path.join(folder, "page.pdf")];
    await writeFile(page, html, "utf8");
    // Its own empty profile, and no address can be reached: the page is all there is.
    await run(edge, ["--headless", "--disable-gpu", "--no-first-run", "--disable-extensions", "--disable-sync", "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND", `--user-data-dir=${path.join(folder, "profile")}`, "--no-pdf-header-footer", `--print-to-pdf=${target}`, pathToFileURL(page).href],
    { windowsHide: true, timeout: 90_000 });
    const pdf = await readFile(target);
    if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("Edge did not make a PDF.");
    return { pdf, pages: await read(target) };
  } finally {
    // Edge may hold its profile a moment longer; a leftover temp folder is no reason to lose the PDF.
    await rm(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(() => undefined);
  }
}
