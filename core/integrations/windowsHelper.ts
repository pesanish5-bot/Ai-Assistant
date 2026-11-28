import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

/**
 * One long-lived Windows PowerShell process for the computer-use tools
 * (screenshot, window text, UI actions). Starting powershell.exe costs ~1 s
 * and each `Add-Type` compile ~0.6 s on this PC; a warm helper answers the
 * same scripts in ~20 ms. Only Node holds the helper's stdin pipe. Each
 * request runs in a fresh runspace (`exit` ends just that script) with a
 * timeout; a timed-out or broken helper is killed and restarted on next use.
 */
export const HELPER_SCRIPT = [
  "$ErrorActionPreference = 'Continue'",
  "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
  "while ($true) {",
  "  $line = [Console]::In.ReadLine()",
  "  if ($null -eq $line) { break }",
  "  try { $req = $line | ConvertFrom-Json } catch { continue }",
  "  $ps = [powershell]::Create()",
  "  try {",
  "    [void]$ps.AddScript([string]$req.script)",
  "    $async = $ps.BeginInvoke()",
  "    if (-not $async.AsyncWaitHandle.WaitOne([int]$req.timeoutMs)) { $ps.Stop(); $out = @{ id = $req.id; ok = $false; error = 'timeout' } }",
  "    else {",
  "      $result = $ps.EndInvoke($async)",
  "      $text = ($result | ForEach-Object { [string]$_ }) -join \"`n\"",
  "      $out = @{ id = $req.id; ok = $true; stdout = $text }",
  "    }",
  "  } catch { $out = @{ id = $req.id; ok = $false; error = 'failed' } }",
  "  finally { $ps.Dispose() }",
  "  [Console]::Out.WriteLine((ConvertTo-Json $out -Compress))",
  "  [Console]::Out.Flush()",
  "}",
].join("\n");

interface Pending {
  resolve: (stdout: string) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class WarmPowerShell {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 0;
  private readonly pending = new Map<number, Pending>();
  /** Requests run one at a time, in order. */
  private queue: Promise<unknown> = Promise.resolve();

  private start(): ChildProcessWithoutNullStreams {
    if (this.child && this.child.exitCode === null && !this.child.killed) return this.child;
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", HELPER_SCRIPT], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.setDefaultEncoding("utf8");
    child.stderr.resume(); // never shown; drained so the helper cannot block
    createInterface({ input: child.stdout }).on("line", (line) => {
      let message: { id?: unknown; ok?: unknown; stdout?: unknown; error?: unknown };
      try { message = JSON.parse(line) as typeof message; } catch { return; }
      const pending = typeof message.id === "number" ? this.pending.get(message.id) : undefined;
      if (!pending) return;
      this.pending.delete(message.id as number);
      clearTimeout(pending.timer);
      if (message.ok === true) pending.resolve(typeof message.stdout === "string" ? message.stdout : "");
      else if (message.error === "timeout") pending.reject(new Error("The PowerShell helper timed out."));
      else pending.reject(new Error("The PowerShell helper script failed."));
    });
    // An idle helper must never keep Node (tests, scripts) running; pending
    // requests keep the process alive through their timers.
    child.unref();
    for (const stream of [child.stdin, child.stdout, child.stderr]) {
      (stream as unknown as { unref?: () => void }).unref?.();
    }
    const fail = () => {
      if (this.child === child) this.child = null;
      for (const [id, pending] of this.pending) {
        this.pending.delete(id);
        clearTimeout(pending.timer);
        pending.reject(new Error("The PowerShell helper stopped."));
      }
    };
    child.on("exit", fail);
    child.on("error", fail);
    this.child = child;
    return child;
  }

  /** Starts the helper ahead of the first request (best effort). */
  warm(): void {
    try { this.start(); } catch { /* the first request will retry */ }
  }

  run(script: string, timeoutMs: number): Promise<string> {
    const task = this.queue.then(() => this.send(script, timeoutMs));
    this.queue = task.catch(() => undefined);
    return task;
  }

  private send(script: string, timeoutMs: number): Promise<string> {
    const child = this.start();
    const id = ++this.nextId;
    const limit = Math.max(100, Math.min(timeoutMs, 120_000));
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // A stuck script may hold UI Automation or the screen: start afresh next time.
        if (this.child === child) this.child = null;
        child.kill();
        reject(new Error("The PowerShell helper timed out."));
      }, limit + 2_000);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, script, timeoutMs: limit })}\n`);
    });
  }

  close(): void {
    const child = this.child;
    this.child = null;
    if (child) { child.stdin.end(); child.kill(); }
  }
}

const shared = new WarmPowerShell();

/** Starts the shared helper early so the first computer-use action is fast. */
export function warmWindowsHelper(): void {
  // Not under `node --test`: test runtimes never use the real helper.
  if (process.platform === "win32" && !process.env.NODE_TEST_CONTEXT) shared.warm();
}

/**
 * Drop-in for the `execFile`-style runners: runs a `powershell.exe ... -Command <script>`
 * call in the shared warm helper. Anything else is refused.
 */
export async function warmPowerShellRunner(
  file: string,
  args: string[],
  options?: object,
): Promise<{ stdout: string; stderr: string }> {
  const index = args.indexOf("-Command");
  if (!/^powershell(\.exe)?$/i.test(file) || index === -1 || typeof args[index + 1] !== "string") {
    throw new Error("The warm helper only runs PowerShell -Command scripts.");
  }
  const timeout = typeof (options as { timeout?: unknown } | undefined)?.timeout === "number"
    ? (options as { timeout: number }).timeout
    : 15_000;
  return { stdout: await shared.run(args[index + 1], timeout), stderr: "" };
}
