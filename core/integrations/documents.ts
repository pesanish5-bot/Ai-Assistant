import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { linkSync, lstatSync, mkdtempSync, readdirSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { createFileTools } from "./files.ts";
import type { ToolRegistry } from "../tools.ts";
import { readStudyFile, readZip } from "./studyReader.ts";

export interface DocumentInput { path: string; content: string }
export interface DocumentEdit { find: string; replace: string }
export interface DocumentChangeInput { source: string; target: string; edits: DocumentEdit[] }
/** Writes new text, or, with a change, a changed copy of an existing document. Returns how many places were replaced. */
export type DocumentWriter = (target: string, content: string, change?: { source: string; edits: DocumentEdit[] }) => void | number | Promise<void | number>;

const MAX_DOCUMENT = 50 * 1024 * 1024;
// Below the 90 seconds the HUD waits for an answer.
const WORD_TIMEOUT = 75_000;
const EDITS = 20;
/** Places shown per change on the approval card. */
const PLACES = 8;

const WORD_SAVE = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$word = $null
$document = $null
try {
    try { $word = New-Object -ComObject Word.Application } catch { exit 2 }
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $word.AutomationSecurity = 3
    $document = $word.Documents.Add()
    $wordId = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$word.ActiveWindow.Hwnd).Current.ProcessId
    [Console]::Out.WriteLine("word:$wordId"); [Console]::Out.Flush()
    $pdf = [IO.Path]::GetExtension($request.target) -eq '.pdf'
    if ($pdf) {
        # A real printer that is off or slow blocks Word's PDF export. This choice is for this Word only; the Windows default stays.
        try {
            $setup = $word.Dialogs.Item(97)
            $flags = [Reflection.BindingFlags]
            [void][System.__ComObject].InvokeMember('Printer', $flags::SetProperty, $null, $setup, @('Microsoft Print to PDF'))
            [void][System.__ComObject].InvokeMember('DoNotSetAsSysDefault', $flags::SetProperty, $null, $setup, @(1))
            [void][System.__ComObject].InvokeMember('Execute', $flags::InvokeMethod, $null, $setup, $null)
        } catch { }
    }
    if ($request.source) {
        $document.Close([ref]0)
        $document = $null
        # Word says "Word will now convert your PDF" and waits for OK even when hidden. Press OK on that box only, and only in
        # this Word or its converter. The copy it opens is called source.pdf, so a capital "PDF" is never the file name.
        $watch = [PowerShell]::Create().AddScript({ param($id)
            Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
            $element = [Windows.Automation.AutomationElement]
            $kind = [Windows.Automation.ControlType]
            $since = (Get-Process -Id $id).StartTime
            $texts = New-Object Windows.Automation.PropertyCondition($element::ControlTypeProperty, $kind::Text)
            $buttons = New-Object Windows.Automation.PropertyCondition($element::ControlTypeProperty, $kind::Button)
            while ($true) {
                Start-Sleep -Milliseconds 200
                $ids = @($id) + @(Get-Process PDFREFLOW -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -ge $since } | ForEach-Object { $_.Id })
                foreach ($window in $element::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition)) {
                    try {
                        if ($ids -notcontains $window.Current.ProcessId) { continue }
                        $said = @($window.FindAll('Descendants', $texts) | ForEach-Object { $_.Current.Name }) -join ' '
                        if ($said -cnotmatch 'PDF') { continue }
                        $ok = @($window.FindAll('Descendants', $buttons) | Where-Object { $_.Current.Name -eq 'OK' })
                        if ($ok.Count -eq 1) { $ok[0].GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke(); return }
                    } catch { }
                }
            }
        }).AddArgument($wordId)
        if ([IO.Path]::GetExtension($request.source) -eq '.pdf') { [void]$watch.BeginInvoke() }
        # A wrong password makes a locked file fail here instead of asking in a hidden window.
        $document = $word.Documents.Open($request.source, $false, $true, $false, 'bakshi-has-no-password')
        [void]$watch.BeginStop($null, $null)
        $replaced = 0
        for ($i = 0; $i -lt @($request.edits).Count; $i++) {
            $edit = @($request.edits)[$i]
            $here = 0
            foreach ($story in $document.StoryRanges) {
                $part = $story
                while ($null -ne $part) {
                    $range = $part.Duplicate
                    while ($here -lt 1000 -and $range.Find.Execute($edit.find, $true, $false, $false, $false, $false, $true, 0, $false, $edit.replace, 1)) {
                        $here++
                        $range.Collapse(0)
                        $range.End = $part.End
                    }
                    $part = $part.NextStoryRange
                }
            }
            if ($here -eq 0) { [Console]::Out.WriteLine("missing:$i"); exit 3 }
            $replaced += $here
        }
        [Console]::Out.WriteLine("replaced:$replaced")
    } else {
        $document.Content.Text = $request.content.Replace([string][char]13 + [char]10, [string][char]13).Replace([char]10, [char]13)
    }
    $parent = [IO.Path]::GetDirectoryName($request.target)
    while ($parent) {
        if ([IO.File]::GetAttributes($parent) -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked path' }
        $parent = [IO.Path]::GetDirectoryName($parent)
    }
    if (Test-Path -LiteralPath $request.target) { throw 'Output already exists' }
    if ($pdf) {
        $document.ExportAsFixedFormat($request.target, 17)
    } else {
        $document.SaveAs2($request.target, 16, $false, [Type]::Missing, $false)
    }
} finally {
    try {
        if ($null -ne $document) {
            try { $document.Close([ref]0) } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($document) }
        }
    } finally {
        if ($null -ne $word) {
            # Without [ref] this throws, which failed every save and left Word running.
            try { $word.Quit([ref]0) } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word) }
        }
    }
}
exit 0
`;

/** In Word's search ^ starts a code, so a real one is written twice. */
const wordText = (text: string) => text.replaceAll("^", "^^");

async function writeWithWord(target: string, content: string, change?: { source: string; edits: DocumentEdit[] }): Promise<number> {
  if (process.platform !== "win32") throw new Error("Saving Word or PDF documents requires Microsoft Word on Windows.");
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand",
    Buffer.from(WORD_SAVE, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  let output = "";
  let late = false;
  child.stdout.setEncoding("utf8").on("data", (part: string) => { output += part; });
  child.stdin.on("error", () => undefined);
  child.stdin.end(Buffer.from(JSON.stringify(change
    ? { target, source: change.source, edits: change.edits.map(({ find, replace }) => ({ find: wordText(find), replace: wordText(replace) })) }
    : { target, content })).toString("base64"));
  const timer = setTimeout(() => {
    late = true;
    // Word is a separate program, so stopping the helper alone would leave it hidden and waiting.
    const word = Number(/^word:(\d+)/m.exec(output)?.[1]);
    if (word) try { process.kill(word); } catch { /* already gone */ }
    child.kill();
  }, WORD_TIMEOUT);
  const status = await new Promise<number | null>((resolve) => { child.once("error", () => resolve(null)); child.once("close", resolve); });
  clearTimeout(timer);
  if (late) throw new Error("Microsoft Word took too long and was stopped. Nothing was saved. A shorter file may work.");
  if (status === 2) throw new Error("Microsoft Word is not installed or could not be started. I could not save the document.");
  const missing = change?.edits[Number(/^missing:(\d+)/m.exec(output)?.[1] ?? NaN)];
  if (missing) throw new Error(`Word could not find "${missing.find}" in the document, so nothing was saved. Try a shorter piece of that text.`);
  if (status !== 0) throw new Error(change ? "Microsoft Word could not open or save this document." : "Microsoft Word could not save the document.");
  return Number(/^replaced:(\d+)/m.exec(output)?.[1] ?? 0);
}

/** Refuses locked files and Word files that would load something from elsewhere when opened. */
function checkDocument(data: Buffer, extension: string): void {
  if (extension === ".pdf") {
    if (!data.subarray(0, 1024).includes("%PDF-")) throw new Error("This is not a real PDF file.");
    if (data.includes("/Encrypt")) throw new Error("This PDF is locked. Bakshi does not open locked files. Ask its owner for an open copy.");
    return;
  }
  if (data.subarray(0, 4).toString("hex") === "d0cf11e0") throw new Error("This Word file is locked with a password, or is in the old .doc format. Bakshi can't open it.");
  readZip(data);
}

async function checkWordLinks(data: Buffer): Promise<void> {
  for (const entry of readZip(data)) {
    if (!entry.name.endsWith(".rels")) continue;
    for (const [relation] of (await entry.read()).toString("utf8").matchAll(/<Relationship\b[^>]*>/g)) {
      if (/TargetMode\s*=\s*["']External/i.test(relation) && !/\/hyperlink["']/i.test(relation)) {
        throw new Error("This Word file loads something from outside when it opens, so Bakshi does not open it.");
      }
    }
  }
}

function stat(target: string) {
  try { return lstatSync(target); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

function requestedPath(value: string): string {
  if (typeof value !== "string" || !/^\.(?:docx|pdf)$/i.test(path.extname(value)) ||
    !path.basename(value, path.extname(value)).trim()) {
    throw new Error("Provide a file name ending in .docx or .pdf.");
  }
  if (path.isAbsolute(value)) return value;
  if (/[\\/:]/.test(value) || !process.env.USERPROFILE) throw new Error("Use an absolute local path or a file name in Documents\\Bakshi.");
  return path.join(process.env.USERPROFILE, "Documents", "Bakshi", value);
}

/** `asked` is what the owner's request named; it is looked up again after approval. */
interface PreparedChange { asked: string; source: string; stamp: string; edits: DocumentEdit[] }

/** Use D-123's real create-file validator and preview without applying a text write. */
export function createDocumentTool(files: ReturnType<typeof createFileTools>, write: DocumentWriter = writeWithWord, options: {
  /** A course file by its name; the owner gave Bakshi those himself. */
  courseFile?: (name: string) => string | undefined;
  read?: typeof readStudyFile;
} = {}) {
  const pending = new Map<string, { target: string; content: string; expires: number; change?: PreparedChange }>();
  const readPages = options.read ?? readStudyFile;

  function previewCreate(target: string, content: string) {
    const ready = files.prepare("create_file", { path: target, content });
    files.discard(ready.id);
    return ready.preview;
  }

  function checkedPath(requested: string): string {
    // Validate raw path components with D-123 without opening a pre-existing
    // binary document. The probe is only a preview, so it creates no file.
    const suffix = `.bakshi-check-${randomUUID()}`;
    return previewCreate(requested + suffix, "Document path check").file.slice(0, -suffix.length);
  }

  /** An existing Word or PDF file: a full path in an allowed folder, or just the name of a file there or in the course files. */
  function findSource(value: string): string {
    if (typeof value !== "string" || !/^\.(?:docx|pdf)$/i.test(path.extname(value))) throw new Error("Bakshi can open .pdf and .docx files. Give the file name with its ending.");
    let file: string | undefined;
    if (path.isAbsolute(value)) file = checkedPath(value);
    else {
      if (/[\\/:]/.test(value)) throw new Error("Use the file name alone, or its full path.");
      for (const folder of files.folders()) {
        const name = readdirSync(folder).find((entry) => entry.toLowerCase() === value.toLowerCase());
        if (name) { file = checkedPath(path.join(folder, name)); break; }
      }
      file ??= options.courseFile?.(value);
    }
    const info = file && stat(file);
    if (!file || !info) throw new Error(`No file called ${path.basename(value)} in the allowed folders or the course files.`);
    if (!info.isFile() || info.nlink !== 1 || path.relative(realpathSync.native(file), file) !== "") throw new Error("Linked or noncanonical paths are refused.");
    if (info.size > MAX_DOCUMENT) throw new Error("This file is too big. Bakshi can change documents up to 50 MB.");
    return file;
  }

  const stampOf = (file: string) => { const info = lstatSync(file); return [info.dev, info.ino, info.size, info.mtimeMs].join(":"); };

  /** The preview for a changed copy. The original is only ever read. */
  async function prepareChange(input: DocumentChangeInput) {
    const source = findSource(input?.source);
    const edits = input.edits.map(({ find, replace }) => ({ find: find.trim(), replace: replace.trim() }));
    if (edits.length > EDITS || edits.some(({ find, replace }) => !find || wordText(find).length > 255 || wordText(replace).length > 255 || /[\r\n\t]/.test(find + replace))) {
      throw new Error("Each change needs one line of text to find and one line to put there, up to 255 characters.");
    }
    if (!edits.length && path.extname(source).toLowerCase() === path.extname(input.target).toLowerCase()) throw new Error("Nothing would change. Say what to change, or choose the other format.");
    const stamp = stampOf(source);
    const data = await readFile(source);
    checkDocument(data, path.extname(source).toLowerCase());
    if (path.extname(source).toLowerCase() === ".docx") await checkWordLinks(data);
    const shown: string[] = [];
    if (edits.length) {
      const flat = (text: string) => text.replace(/\s+/g, " ");
      const text = flat((await readPages(source)).map((page) => page.text).join(" "));
      for (const { find, replace } of edits) {
        const words = flat(find);
        const parts = text.split(words);
        if (parts.length === 1) throw new Error(`"${find}" is not in ${path.basename(source)} written exactly like that. Read the document first and use its own words.`);
        // Every place changes, so every place is shown: "41" to "45" would also change "Line 41".
        shown.push(`Change: ${find}`, `    to: ${replace || "(nothing, the text is removed)"}`, `    in ${parts.length - 1} ${parts.length === 2 ? "place" : "places"}:`,
          ...parts.slice(0, Math.min(parts.length - 1, PLACES)).map((before, i) => `      ...${before.slice(-30)}[${words}]${parts[i + 1]!.slice(0, 30)}...`),
          ...(parts.length - 1 > PLACES ? [`      and ${parts.length - 1 - PLACES} more`] : []));
      }
    }
    return prepare({ path: input.target, content: [
      `${edits.length ? "Changed copy" : "Copy"} of ${source.replaceAll("\\", "/")}`, "The original file stays as it is.",
      ...shown,
      ...(path.extname(source).toLowerCase() === ".pdf" ? ["A PDF's layout can shift a little. Check the result."] : []),
    ].join("\n") }, { asked: input.source, source, stamp, edits });
  }

  function prepare(input: DocumentInput, change?: PreparedChange) {
    for (const [id, item] of pending) if (item.expires <= Date.now()) pending.delete(id);
    if (pending.size >= 32) throw new Error("Too many pending documents.");
    if (typeof input?.content !== "string" || !input.content.trim()) throw new Error("Provide the document text.");
    const original = checkedPath(requestedPath(input.path));
    const extension = path.extname(original);
    const stem = original.slice(0, -extension.length);
    let target = original;
    for (let number = 2; ; number++) {
      const existing = stat(target);
      if (!existing) break;
      if (existing.isSymbolicLink() || path.relative(realpathSync.native(target), target) !== "" ||
        (!existing.isDirectory() && (!existing.isFile() || existing.nlink !== 1))) {
        throw new Error("Linked or noncanonical paths are refused.");
      }
      if (number > 1000) throw new Error("Choose another document name.");
      target = `${stem} (${number})${extension}`;
    }
    const preview = previewCreate(target, input.content);
    const id = randomUUID();
    pending.set(id, { target: preview.file, content: input.content, expires: Date.now() + 5 * 60_000, change });
    return { id, preview };
  }

  function get(input: { id: string }) {
    const item = pending.get(input?.id);
    if (!item || item.expires <= Date.now()) throw new Error("Unknown or expired document preview.");
    return item;
  }

  /** Writes what was prepared, at exactly the path that was shown. */
  async function save(input: { id: string }): Promise<{ succeeded: true; path: string; replaced?: number }> {
    const item = get(input);
    pending.delete(input.id);
    const { target, content, change } = item;
    // Word can overwrite on SaveAs. Give it a fresh staging directory,
    // then publish the completed file exclusively at the approved path.
    const verifyDestination = () => {
      checkedPath(target);
      if (stat(target)) throw new Error("The approved document name is now occupied. Ask again for a new name.");
    };
    verifyDestination();
    const staging = mkdtempSync(path.join(path.dirname(target), ".bakshi-document-"));
    const staged = path.join(staging, `document${path.extname(target)}`);
    const copy = change && path.join(staging, `source${path.extname(change.source).toLowerCase()}`);
    const initial = lstatSync(staging);
    const sameStaging = () => {
      const current = stat(staging);
      return current?.isDirectory() && !current.isSymbolicLink() && current.dev === initial.dev && current.ino === initial.ino
        && path.relative(realpathSync.native(staging), staging) === "";
    };
    try {
      previewCreate(staged, content);
      if (change && copy) {
        // Word gets a copy, so it can never touch or lock the original.
        const data = await readFile(change.source);
        if (findSource(change.asked) !== change.source || stampOf(change.source) !== change.stamp) throw new Error("The document changed after you saw the preview. Ask again.");
        writeFileSync(copy, data, { flag: "wx" });
      }
      const replaced = await write(staged, content, change && copy ? { source: copy, edits: change.edits } : undefined);
      verifyDestination();
      if (!sameStaging()) throw new Error("The document staging folder changed.");
      const result = stat(staged);
      if (!result?.isFile() || result.nlink !== 1 || result.size === 0 ||
        path.relative(realpathSync.native(staged), staged) !== "") throw new Error("Word did not produce a verifiable document.");
      linkSync(staged, target); // Fails if another file appeared after verification.
      return { succeeded: true, path: target, ...(change?.edits.length && typeof replaced === "number" ? { replaced } : {}) };
    } finally {
      // Never follow a replacement link or recursively delete a directory.
      try {
        if (sameStaging()) {
          const output = stat(staged);
          if (output?.isFile() && !output.isSymbolicLink()) unlinkSync(staged);
          if (copy && stat(copy)?.isFile()) unlinkSync(copy);
          rmdirSync(staging);
        }
      } catch { /* Word may still hold a temporary file after a failure. */ }
    }
  }

  /** Every page of one document. */
  async function pagesOf(requested: string) {
    const source = findSource(requested);
    checkDocument(await readFile(source), path.extname(source).toLowerCase());
    return { source, pages: await readPages(source) };
  }

  function register(registry: ToolRegistry) {
    registry.register<{ source: string; page: number }, unknown>({
      name: "documents.read", description: "Read the text of one Word or PDF document in an allowed folder or the course files.", risk: "read",
      permissionScope: (input) => `documents:read:${createHash("sha256").update(String(input?.source)).digest("hex")}`,
      timeoutMs: 65_000,
      async execute(input) {
        const { source, pages } = await pagesOf(input.source);
        const from = Math.min(Math.max(input.page, 1), Math.max(pages.length, 1));
        return { name: path.basename(source), ofPages: pages.length, untrusted: true,
          pages: pages.slice(from - 1, from + 4).map(({ text, how }, i) => ({ page: from + i, text, ...(how === "scan" ? { scan: true } : {}) })) };
      },
    });
    for (const name of ["save_document", "change_document"] as const) registry.register<{ id: string }, { succeeded: true; path: string; replaced?: number }>({
      name, description: "Save a locally prepared Word or PDF document.", risk: "consequential_write",
      permissionScope: name === "save_document" ? "documents:save" : "documents:change",
      approvalSummary(input) {
        const { target, change } = get(input);
        if (!change) return `Save document to ${target}. Review the text and file path before approving.`;
        const changes = change.edits.length === 1 ? " with 1 change" : change.edits.length ? ` with ${change.edits.length} changes` : "";
        return `Make ${target} from ${path.basename(change.source)}${changes}. The original stays as it is. Review the exact change in the Bakshi card before approving.`;
      },
      timeoutMs: WORD_TIMEOUT + 5_000,
      execute: save,
    });
  }

  return { register, prepare: (input: DocumentInput) => prepare(input), prepareChange, save, pagesOf, discard: (id: string) => pending.delete(id), approvalInput: (id: string) => ({ id }) };
}

