import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { linkSync, lstatSync, mkdtempSync, realpathSync, rmdirSync, unlinkSync } from "node:fs";
import path from "node:path";
import type { createFileTools } from "./files.ts";
import type { ToolRegistry } from "../tools.ts";

export interface DocumentInput { path: string; content: string }
export type DocumentWriter = (target: string, content: string) => void;

const WORD_SAVE = `
$ErrorActionPreference = 'Stop'
$request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
$word = $null
$document = $null
try {
    try { $word = New-Object -ComObject Word.Application } catch { exit 2 }
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $word.AutomationSecurity = 3
    $document = $word.Documents.Add()
    $document.Content.Text = $request.content.Replace([string][char]13 + [char]10, [string][char]13).Replace([char]10, [char]13)
    $parent = [IO.Path]::GetDirectoryName($request.target)
    while ($parent) {
        if ([IO.File]::GetAttributes($parent) -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked path' }
        $parent = [IO.Path]::GetDirectoryName($parent)
    }
    if (Test-Path -LiteralPath $request.target) { throw 'Output already exists' }
    if ([IO.Path]::GetExtension($request.target) -eq '.pdf') {
        $document.ExportAsFixedFormat($request.target, 17)
    } else {
        $document.SaveAs2($request.target, 16, $false, [Type]::Missing, $false)
    }
} finally {
    try {
        if ($null -ne $document) {
            try { $document.Close(0) } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($document) }
        }
    } finally {
        if ($null -ne $word) {
            try { $word.Quit(0) } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word) }
        }
    }
}
`;

function writeWithWord(target: string, content: string): void {
  if (process.platform !== "win32") throw new Error("Saving Word or PDF documents requires Microsoft Word on Windows.");
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand",
    Buffer.from(WORD_SAVE, "utf16le").toString("base64")], {
    input: Buffer.from(JSON.stringify({ target, content })).toString("base64"),
    windowsHide: true, timeout: 60_000,
  });
  if (result.status === 2) throw new Error("Microsoft Word is not installed or could not be started. I could not save the document.");
  if (result.error || result.status !== 0) throw new Error("Microsoft Word could not save the document.");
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

/** Use D-123's real create-file validator and preview without applying a text write. */
export function createDocumentTool(files: ReturnType<typeof createFileTools>, write: DocumentWriter = writeWithWord) {
  const pending = new Map<string, { target: string; content: string; expires: number }>();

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

  function prepare(input: DocumentInput) {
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
    pending.set(id, { target: preview.file, content: input.content, expires: Date.now() + 5 * 60_000 });
    return { id, preview };
  }

  function get(input: { id: string }) {
    const item = pending.get(input?.id);
    if (!item || item.expires <= Date.now()) throw new Error("Unknown or expired document preview.");
    return item;
  }

  function register(registry: ToolRegistry) {
    registry.register<{ id: string }, { succeeded: true; path: string }>({
      name: "save_document", description: "Save a locally prepared Word or PDF document.", risk: "consequential_write",
      permissionScope: "documents:save",
      approvalSummary(input) { return `Save document to ${get(input).target}. Review the text and file path before approving.`; },
      timeoutMs: 65_000,
      async execute(input) {
        const item = get(input);
        pending.delete(input.id);
        const { target, content } = item;
        // Word can overwrite on SaveAs. Give it a fresh staging directory,
        // then publish the completed file exclusively at the approved path.
        const verifyDestination = () => {
          checkedPath(target);
          if (stat(target)) throw new Error("The approved document name is now occupied. Ask again for a new name.");
        };
        verifyDestination();
        const staging = mkdtempSync(path.join(path.dirname(target), ".bakshi-document-"));
        const staged = path.join(staging, `document${path.extname(target)}`);
        const initial = lstatSync(staging);
        const sameStaging = () => {
          const current = stat(staging);
          return current?.isDirectory() && !current.isSymbolicLink() && current.dev === initial.dev && current.ino === initial.ino
            && path.relative(realpathSync.native(staging), staging) === "";
        };
        try {
          previewCreate(staged, content);
          write(staged, content);
          verifyDestination();
          if (!sameStaging()) throw new Error("The document staging folder changed.");
          const result = stat(staged);
          if (!result?.isFile() || result.nlink !== 1 || result.size === 0 ||
            path.relative(realpathSync.native(staged), staged) !== "") throw new Error("Word did not produce a verifiable document.");
          linkSync(staged, target); // Fails if another file appeared after verification.
          return { succeeded: true, path: target };
        } finally {
          // Never follow a replacement link or recursively delete a directory.
          try {
            if (sameStaging()) {
              const output = stat(staged);
              if (output?.isFile() && !output.isSymbolicLink()) unlinkSync(staged);
              rmdirSync(staging);
            }
          } catch { /* Word may still hold a temporary file after a failure. */ }
        }
      },
    });
  }

  return { register, prepare, discard: (id: string) => pending.delete(id), approvalInput: (id: string) => ({ id }) };
}

