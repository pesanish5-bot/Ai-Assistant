import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { inflateRaw } from "node:zlib";

/** Reads course files on this PC: no installs, nothing leaves the PC, nothing inside a file is ever run. */

export interface StudyPage {
  text: string;
  /** "scan": recognised from a picture, so formulas and tables may be broken. */
  how: "text" | "scan";
}

export const STUDY_TYPES = new Set([".pdf", ".pptx", ".docx", ".txt", ".md", ".csv", ".c", ".h", ".cpp", ".py", ".java", ".js", ".png", ".jpg", ".jpeg"]);
const PICTURES = new Set([".png", ".jpg", ".jpeg"]);
export const MAX_STUDY_FILE = 100 * 1024 * 1024;
const MAX_PAGES = 600;
const PAGE_CHARS = 20_000;
/** Files without pages (Word, text) are cut into parts of about one page. */
const PART_CHARS = 3_000;

const inflate = promisify(inflateRaw);
const run = promisify(execFile);

export interface ZipEntry { name: string; size: number; read(): Promise<Buffer> }

/** Plain zip files only (also .docx and .pptx). Encrypted entries, links and zip64 are left out. */
export function readZip(data: Buffer): ZipEntry[] {
  let end = data.length - 22;
  while (end >= 0 && end > data.length - 66_000 && data.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || data.readUInt32LE(end) !== 0x06054b50) throw new Error("This is not a readable zip file.");
  const count = data.readUInt16LE(end + 10);
  let at = data.readUInt32LE(end + 16);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw new Error("This zip file is damaged.");
    const flags = data.readUInt16LE(at + 8);
    const method = data.readUInt16LE(at + 10);
    const packed = data.readUInt32LE(at + 20);
    const size = data.readUInt32LE(at + 24);
    const nameLength = data.readUInt16LE(at + 28);
    const link = (data.readUInt32LE(at + 38) >>> 16 & 0xf000) === 0xa000;
    const local = data.readUInt32LE(at + 42);
    const name = data.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
    if (name.endsWith("/") || flags & 1 || link || (method !== 0 && method !== 8) || size === 0xffffffff || packed === 0xffffffff) continue;
    entries.push({ name, size, read: async () => {
      if (size > MAX_STUDY_FILE) throw new Error("A file inside the zip is too big.");
      if (local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50) throw new Error("This zip file is damaged.");
      const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
      const body = data.subarray(start, start + packed);
      // The size in the zip is only a claim; unpacking stops there whatever is really inside.
      const out = method === 0 ? body : await inflate(body, { maxOutputLength: Math.max(size, 1) });
      if (out.length !== size) throw new Error("This zip file is damaged.");
      return out;
    } });
  }
  return entries;
}

function xmlText(xml: string, paragraph: string, run: string): string {
  return xml.split(new RegExp(`</${paragraph}>`)).map(part =>
    [...part.matchAll(new RegExp(`<${run}(?:\\s[^>]*)?>([^<]*)</${run}>|<(?:w:tab|w:br|a:br)\\b[^>]*/>`, "g"))].map(match => match[1] ?? " ").join(""))
    .map(line => line.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, code: string) => { const n = parseInt(code, hex ? 16 : 10); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : " "; })
      .replace(/&amp;/g, "&").trim())
    .filter(Boolean).join("\n");
}

function parts(text: string): StudyPage[] {
  const pages: StudyPage[] = [];
  let part = "";
  for (const line of text.split(/\r?\n/)) {
    if (part && part.length + line.length > PART_CHARS) { pages.push({ text: part, how: "text" }); part = ""; }
    part += line.slice(0, PAGE_CHARS) + "\n";
    if (pages.length >= MAX_PAGES) return pages;
  }
  if (part.trim()) pages.push({ text: part, how: "text" });
  return pages;
}

async function readOffice(file: string, extension: string): Promise<StudyPage[]> {
  const entries = readZip(await readFile(file));
  if (extension === ".docx") {
    const document = entries.find(({ name }) => name === "word/document.xml");
    return document ? parts(xmlText((await document.read()).toString("utf8"), "w:p", "w:t")) : [];
  }
  // shortcut: slides in file-number order, pictures on slides unread; follow presentation.xml.rels when a reordered deck shows wrong numbers.
  const slides = entries.map(entry => ({ entry, number: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(entry.name)?.[1]) }))
    .filter(({ number }) => number).sort((a, b) => a.number - b.number).slice(0, MAX_PAGES);
  const pages: StudyPage[] = [];
  for (const { entry } of slides) pages.push({ text: xmlText((await entry.read()).toString("utf8"), "a:p", "a:t").slice(0, PAGE_CHARS), how: "text" });
  return pages;
}

/** Windows' own PDF renderer and text recognition. Input is base64 JSON on stdin; one JSON line per page comes back. */
const PAGE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal'
$in = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$m = [WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$op = @($m | ? { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${"`"}1' })[0]
$ac = @($m | ? { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
function Wait-Op($t, $r) { $x = $op.MakeGenericMethod($r).Invoke($null, @($t)); $x.Wait(); $x.Result }
$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($in.path)) ([Windows.Storage.StorageFile])
$pdf = $null
if ($in.path -match '\.pdf$') { $pdf = Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument]) }
$count = if ($pdf) { [int]$pdf.PageCount } else { 1 }
$engine = if ($in.picture) { $null } else { [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if (-not $in.picture -and -not $engine) { exit 4 }
[Console]::Out.WriteLine((@{ count = $count } | ConvertTo-Json -Compress))
$pages = if ($in.pages) { $in.pages } else { 1..([Math]::Min($count, ${MAX_PAGES})) }
foreach ($n in $pages) {
  if ($n -lt 1 -or $n -gt $count) { continue }
  try {
    if ($pdf) {
      $page = $pdf.GetPage($n - 1)
      $o = [Windows.Data.Pdf.PdfPageRenderOptions]::new()
      $width = if ($in.picture) { 1600 } else { 2400 }
      # A very long page would pass the size the recogniser accepts.
      $o.DestinationWidth = [uint32][Math]::Max(1, [Math]::Min($width, 9000 * $page.Size.Width / $page.Size.Height))
      if ($in.picture) { $o.BitmapEncoderId = [Windows.Graphics.Imaging.BitmapEncoder,Windows.Graphics,ContentType=WindowsRuntime]::JpegEncoderId }
      $s = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
      $ac.Invoke($null, @($page.RenderToStreamAsync($s, $o))).Wait()
      $page.Dispose()
    } else {
      $s = Wait-Op ($file.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    }
    if ($in.picture) {
      $net = [IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($s.GetInputStreamAt(0))
      $copy = [IO.MemoryStream]::new()
      if ($pdf) { $net.CopyTo($copy) } else {
        Add-Type -AssemblyName System.Drawing
        $image = [Drawing.Image]::FromStream($net)
        $scale = [Math]::Min(1, 2000 / [Math]::Max($image.Width, $image.Height))
        $small = [Drawing.Bitmap]::new($image, [int][Math]::Max(1, $image.Width * $scale), [int][Math]::Max(1, $image.Height * $scale))
        $small.Save($copy, [Drawing.Imaging.ImageFormat]::Jpeg)
      }
      [Console]::Out.WriteLine((@{ page = $n; jpeg = [Convert]::ToBase64String($copy.ToArray()) } | ConvertTo-Json -Compress))
    } else {
      $decoder = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
      $bitmap = Wait-Op ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics,ContentType=WindowsRuntime]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode,Windows.Graphics,ContentType=WindowsRuntime]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
      $seen = Wait-Op ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
      $lines = @(foreach ($line in $seen.Lines) {
        $boxes = @($line.Words | % { $_.BoundingRect })
        $top = ($boxes | % { $_.Y } | Measure-Object -Minimum).Minimum
        $bottom = ($boxes | % { $_.Y + $_.Height } | Measure-Object -Maximum).Maximum
        ,@([int]$boxes[0].X, [int]$top, [int]($bottom - $top), $line.Text)
      })
      [Console]::Out.WriteLine((ConvertTo-Json @{ page = $n; lines = $lines } -Compress -Depth 4))
    }
    $s.Dispose()
  } catch { [Console]::Out.WriteLine((@{ page = $n } | ConvertTo-Json -Compress)) }
  [Console]::Out.Flush()
}
`;

/** The recogniser returns a table column by column; put pieces at the same height back on one row ("1  a.  List ...  5"). */
export function rowsFromLines(lines: ReadonlyArray<readonly [number, number, number, string]>): string {
  const rows: Array<{ middle: number; height: number; cells: Array<readonly [number, string]> }> = [];
  for (const [x, y, height, text] of [...lines].sort((a, b) => a[1] + a[2] / 2 - b[1] - b[2] / 2)) {
    const middle = y + height / 2;
    const row = rows.at(-1);
    if (row && Math.abs(middle - row.middle) < 0.5 * Math.max(height, row.height)) row.cells.push([x, text]);
    else rows.push({ middle, height, cells: [[x, text]] });
  }
  return rows.map(row => row.cells.sort((a, b) => a[0] - b[0]).map(([, text]) => text).join("  ")).join("\n");
}

async function windowsPages(request: { path: string; pages?: number[]; picture?: true }, onPage: (page: Record<string, unknown>) => void): Promise<number> {
  if (process.platform !== "win32") throw new Error("Scanned pages can only be read on Windows.");
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(PAGE_SCRIPT, "utf16le").toString("base64")],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  // A stuck page must not hold up the other files.
  let quiet = setTimeout(() => child.kill(), 60_000);
  const ended = new Promise<number | null>((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  child.stdin.on("error", () => undefined);
  child.stdin.end(Buffer.from(JSON.stringify(request)).toString("base64"));
  let count = 0;
  for await (const line of createInterface({ input: child.stdout })) {
    clearTimeout(quiet);
    quiet = setTimeout(() => child.kill(), 60_000);
    let page: Record<string, unknown>;
    try { page = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
    if (typeof page.count === "number") count = page.count;
    else onPage(page);
  }
  const code = await ended;
  clearTimeout(quiet);
  if (code === 4) throw new Error("Windows has no text recognition language installed.");
  if (!count) throw new Error("Windows could not open this file. It may be locked with a password or damaged.");
  return count;
}

async function recognise(file: string, pages?: number[]): Promise<{ count: number; found: Map<number, string> }> {
  const found = new Map<number, string>();
  const count = await windowsPages({ path: file, ...(pages ? { pages } : {}) }, page => {
    if (typeof page.page === "number" && Array.isArray(page.lines)) found.set(page.page, rowsFromLines(page.lines as Array<[number, number, number, string]>).slice(0, PAGE_CHARS));
  });
  return { count, found };
}

/** Git for Windows brings this reader. It is exact for PDFs that hold real text; without it the pages are recognised instead. */
function pdfTextProgram(): string | undefined {
  if (process.platform !== "win32") return existsSync("/usr/bin/pdftotext") ? "/usr/bin/pdftotext" : undefined;
  return [process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Git"), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "Git")]
    .map(folder => folder && path.join(folder, "mingw64", "bin", "pdftotext.exe")).find((file): file is string => !!file && existsSync(file));
}

/** The real text of each page and which pages have hardly any: scans, and slides whose words are part of a picture. Empty when it cannot be opened this way. */
export async function readPdfText(file: string): Promise<{ texts: string[]; thin: number[] }> {
  let texts: string[] = [];
  const program = pdfTextProgram();
  if (program) {
    try {
      const { stdout } = await run(program, ["-enc", "UTF-8", "-layout", "-l", String(MAX_PAGES), file, "-"], { encoding: "utf8", windowsHide: true, timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
      texts = stdout.split("\f").slice(0, -1).map(text => text.replace(/[^\S\n]{3,}/g, "  ").trim().slice(0, PAGE_CHARS));
    } catch { /* Locked or unusual PDF: Windows tries next. */ }
  }
  return { texts, thin: texts.flatMap((text, i) => (text.match(/[\p{L}\p{N}]{2,}/gu)?.length ?? 0) < 15 ? [i + 1] : []) };
}

async function readPdf(file: string): Promise<StudyPage[]> {
  const { texts, thin } = await readPdfText(file);
  if (texts.length && !thin.length) return texts.map(text => ({ text, how: "text" }));
  const { count, found } = await recognise(file, texts.length ? thin : undefined);
  return Array.from({ length: Math.min(Math.max(count, texts.length), MAX_PAGES) }, (_, i) => {
    const text = texts[i] ?? "";
    const seen = found.get(i + 1) ?? "";
    return seen.length > text.length ? { text: seen, how: "scan" } : { text, how: "text" };
  });
}

export async function readStudyFile(file: string): Promise<StudyPage[]> {
  const extension = path.extname(file).toLowerCase();
  if (extension === ".pdf") return readPdf(file);
  if (extension === ".pptx" || extension === ".docx") return readOffice(file, extension);
  if (PICTURES.has(extension)) return [{ text: (await recognise(file)).found.get(1) ?? "", how: "scan" }];
  return parts(await readFile(file, "utf8"));
}

/** One page as a picture, for a model that can see formulas, tables and drawings. */
export async function studyPagePictures(file: string, pages: number[]): Promise<Map<number, Buffer>> {
  const pictures = new Map<number, Buffer>();
  const extension = path.extname(file).toLowerCase();
  if (extension !== ".pdf" && !PICTURES.has(extension)) return pictures;
  await windowsPages({ path: file, pages, picture: true }, page => {
    if (typeof page.page === "number" && typeof page.jpeg === "string") pictures.set(page.page, Buffer.from(page.jpeg, "base64"));
  });
  return pictures;
}
