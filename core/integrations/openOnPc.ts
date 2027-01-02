import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ToolRegistry } from "../tools.ts";
import { powershellSingleQuoted } from "./computerActions.ts";
import { assertPublicHttpsUrl, assertResolvesToPublicAddress } from "./web.ts";
import { warmPowerShellRunner } from "./windowsHelper.ts";

/** One thing to open: an installed app, or a page in one of the owner's own browsers. */
export interface DesktopItem { name: string; url: string; /** A file on this PC that the caller checked; never from the model. */ file?: string }
export interface DesktopRequest { items: DesktopItem[]; split: boolean }
interface ReadyItem { label: string; url: string; id: string }
/** What the owner approves: exact Start menu ids and full addresses, never the model's loose names. */
export interface ReadyRequest { items: ReadyItem[]; split: boolean }
export interface DesktopResult { succeeded: boolean; say: string; opened: string[]; failed: string[]; note: string }
type Runner = (file: string, args: string[], options?: object) => Promise<{ stdout: string }>;

const BROWSERS = {
  brave: { label: "Brave", process: "brave", exe: "BraveSoftware\\Brave-Browser\\Application\\brave.exe" },
  edge: { label: "Microsoft Edge", process: "msedge", exe: "Microsoft\\Edge\\Application\\msedge.exe" },
  chrome: { label: "Google Chrome", process: "chrome", exe: "Google\\Chrome\\Application\\chrome.exe" },
} as const;
type BrowserId = keyof typeof BROWSERS;
const ALIASES: Record<string, string> = { "vs code": "visual studio code", vscode: "visual studio code", code: "visual studio code", explorer: "file explorer", files: "file explorer", "my files": "file explorer" };
/** Things in the Start menu that change or remove something as soon as they start. */
const NEVER = /uninstall|reset settings|recovery|defragment|disk cleanup|registry editor|migrate|import .*settings/i;
/** A search on these is what the owner asked for; any other query could carry private words out, so it asks each time. */
const SEARCH_PAGES: Record<string, RegExp> = {
  "music.youtube.com": /^\/search$/, "www.youtube.com": /^\/results$/, "www.google.com": /^\/search$/, "open.spotify.com": /^\/search\//,
};

/** Opening these starts a reader or an editor, never the file itself. */
export const OPENABLE = /\.(?:txt|md|csv|pdf|docx|pptx|xlsx|png|jpe?g)$/i;

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const list = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The Start menu entry meant by a spoken name: the same name, else the shortest one that has all its words. */
export function findApp(name: string, apps: ReadonlyArray<{ Name: string; AppID: string }>): { Name: string; AppID: string } | undefined {
  const asked = ALIASES[plain(name)] ?? plain(name);
  if (!asked) return undefined;
  const usable = apps.filter(({ Name, AppID }) => !NEVER.test(Name) && !/^https?:/i.test(AppID));
  const words = asked.split(" ");
  return usable.find(app => plain(app.Name) === asked)
    ?? usable.filter(app => { const has = plain(app.Name).split(" "); return words.every(word => has.includes(word)); }).sort((a, b) => a.Name.length - b.Name.length)[0];
}

/** Opens things on the owner's own desktop. It cannot see or press anything inside them. */
export class Desktop {
  private readonly dataDir: string;
  private readonly run: Runner;
  private readonly exists: (file: string) => boolean;
  private readonly resolver?: Parameters<typeof assertResolvesToPublicAddress>[1];
  private apps?: { at: number; list: Array<{ Name: string; AppID: string }> };

  constructor(options: { dataDir: string; run?: Runner; exists?: (file: string) => boolean; resolver?: Parameters<typeof assertResolvesToPublicAddress>[1] }) {
    this.dataDir = options.dataDir;
    this.run = options.run ?? warmPowerShellRunner;
    this.exists = options.exists ?? existsSync;
    this.resolver = options.resolver;
  }

  private get file(): string { return path.join(this.dataDir, "state", "desktop-allowed.json"); }

  private allowed(): string[] {
    try {
      const { allowed } = JSON.parse(readFileSync(this.file, "utf8")) as { allowed?: unknown };
      return Array.isArray(allowed) ? allowed.filter(item => typeof item === "string") : [];
    } catch { return []; }
  }

  private async powershell(script: string, timeout: number): Promise<string> {
    return (await this.run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout })).stdout;
  }

  private async startMenu() {
    if (!this.apps || Date.now() - this.apps.at > 5 * 60_000) {
      const found = JSON.parse(await this.powershell("ConvertTo-Json -Compress @(Get-StartApps | Select-Object Name, AppID)", 15_000)) as Array<{ Name: string; AppID: string }>;
      this.apps = { at: Date.now(), list: found };
    }
    return this.apps.list;
  }

  private exe(id: BrowserId): string | undefined {
    return [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
      .filter(root => root !== undefined).map(root => path.join(root, BROWSERS[id].exe)).find(this.exists);
  }

  /** Turns loose names into the exact things to open, and tells whether the owner allowed all of them before. */
  async prepare(request: DesktopRequest): Promise<{ input: ReadyRequest; known: boolean }> {
    if (request.items.length < 1 || request.items.length > 4) throw new Error("One to four things can be opened at once.");
    const items: ReadyItem[] = [];
    for (const { name, url, file } of request.items) {
      if (file) {
        if (!OPENABLE.test(file) || !this.exists(file)) throw new Error(`${path.basename(file)} cannot be opened.`);
        items.push({ label: path.basename(file), url: "", id: `file:${file}` });
        continue;
      }
      const browser = (Object.keys(BROWSERS) as BrowserId[]).find(id => plain(name).split(" ").includes(id));
      if (browser) {
        if (!this.exe(browser)) throw new Error(`${BROWSERS[browser].label} is not installed on this PC.`);
        const page = url.trim() ? assertPublicHttpsUrl(url.trim()) : undefined;
        if (page) await assertResolvesToPublicAddress(page.hostname, this.resolver);
        items.push({ label: BROWSERS[browser].label, url: page?.href ?? "", id: `browser:${browser}` });
        continue;
      }
      if (url.trim()) throw new Error("A web page opens only in Brave, Edge or Chrome. Name one of them.");
      const app = findApp(name, await this.startMenu());
      if (!app) throw new Error(`No installed app called "${name.slice(0, 60)}" was found in the Start menu.`);
      items.push({ label: app.Name, url: "", id: `app:${app.AppID}` });
    }
    const input = { items, split: request.split && items.length > 1 };
    const allowed = this.allowed();
    return { input, known: items.every(item => { const key = keyOf(item); return key !== null && allowed.includes(key); }) };
  }

  async open({ items, split }: ReadyRequest): Promise<DesktopResult> {
    const work = await Promise.all(items.map(async ({ id, label, url }) => {
      const [kind, value] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
      if (kind === "browser" && Object.hasOwn(BROWSERS, value)) {
        const exe = this.exe(value as BrowserId);
        if (exe) return { exe, process: BROWSERS[value as BrowserId].process, label, url: url && assertPublicHttpsUrl(url).href, app: "", file: "" };
      } else if (kind === "file" && OPENABLE.test(value) && this.exists(value)) {
        return { exe: "", process: "", label: path.parse(value).name, url: "", app: "", file: value };
      } else if (kind === "app" && (await this.startMenu()).some(({ Name, AppID }) => AppID === value && Name === label && !NEVER.test(Name))) {
        return { exe: "", process: "", label, url: "", app: value, file: "" };
      }
      throw new Error(`${label} cannot be opened.`);
    }));
    const output = await this.powershell(openScript(work, split), 60_000);
    const done = JSON.parse(output.trim().split("\n").at(-1) ?? "") as Array<{ ok: boolean }>;
    const names = items.map(({ label, url }) => url ? `${new URL(url).hostname.replace(/^www\./, "")} in your ${label}` : label);
    const opened = names.filter((_, i) => done[i]?.ok === true);
    const failed = names.filter((_, i) => done[i]?.ok !== true);
    const say = [
      ...(opened.length ? [`Opened ${list(opened)}${split && opened.length > 1 ? ", side by side" : ""}.`] : []),
      ...(failed.length ? [`I started ${list(failed)}, but no window came up.`] : []),
    ].join(" ");
    return { succeeded: failed.length === 0, say, opened, failed,
      note: "You only opened these. You cannot see or press anything inside them, so never say that a song plays or a page is signed in." };
  }

  registerTool(tools: ToolRegistry): void {
    tools.register<ReadyRequest, DesktopResult>({
      name: "computer.desktop.open", risk: "consequential_write", permissionScope: "computer:desktop:open",
      description: "Open installed apps, or pages in the owner's own browser, and remember that these are allowed.",
      approvalSummary: ({ items, split }) => `Open ${items.map(({ label, url }) => url ? `${url.slice(0, 300)} in your own ${label}, where you may be signed in` : label).join("; ")}`
        + `${split ? "; and put them side by side on your main screen" : ""}. These stay allowed, so I won't ask again for the same ones.`,
      timeoutMs: 75_000,
      execute: async input => {
        const allowed = this.allowed();
        const fresh = input.items.map(keyOf).filter(key => key !== null && !allowed.includes(key));
        if (fresh.length) {
          mkdirSync(path.dirname(this.file), { recursive: true });
          writeFileSync(`${this.file}.tmp`, JSON.stringify({ allowed: [...new Set([...allowed, ...fresh])] }), "utf8");
          renameSync(`${this.file}.tmp`, this.file);
        }
        return this.open(input);
      },
    });
  }
}

/** What one yes covers: an app, or one site in one browser. Null: this address asks every time. */
function keyOf({ id, url }: ReadyItem): string | null {
  if (id.startsWith("file:")) return null;
  if (!url) return id;
  const { hostname, pathname, search, hash } = new URL(url);
  return (search || hash) && !SEARCH_PAGES[hostname]?.test(pathname) ? null : `${id}:${hostname}`;
}

const WINDOWS_SOURCE = String.raw`
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public class BakshiTile {
  public IntPtr H; public uint Pid; public string Title;
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MONITOR { public int Size; public RECT All, Work; public int Flags; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder t, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(POINT p, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITOR i);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int s);
  public static List<BakshiTile> All() {
    var found = new List<BakshiTile>();
    EnumWindows((h, l) => {
      int cloaked; if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero || (GetWindowLong(h, -20) & 0x80) != 0) return true;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      var t = new StringBuilder(512); GetWindowText(h, t, 512); if (t.Length == 0) return true;
      uint p; GetWindowThreadProcessId(h, out p); found.Add(new BakshiTile { H = h, Pid = p, Title = t.ToString() }); return true;
    }, IntPtr.Zero);
    return found;
  }
  // Windows may refuse a background program the front; on top for a moment works without taking the keyboard.
  public static void Raise(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x13); SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x13); SetForegroundWindow(h);
  }
  public static void Place(IntPtr h, int i, int n) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var m = new MONITOR(); m.Size = Marshal.SizeOf(m); GetMonitorInfo(MonitorFromPoint(new POINT(), 1), ref m);
    int w = (m.Work.R - m.Work.L) / 2, t = m.Work.B - m.Work.T, half = t / 2;
    bool right = n == 3 ? i > 0 : i % 2 == 1, low = n == 3 ? i == 2 : i > 1, full = n == 2 || (n == 3 && i == 0);
    int x = m.Work.L + (right ? w : 0), y = m.Work.T + (low ? half : 0), high = full ? t : half;
    if (IsIconic(h) || IsZoomed(h)) ShowWindow(h, 9);
    SetWindowPos(h, IntPtr.Zero, x, y, w, high, 0x14);
    RECT o, f; // Windows draws an unseen edge around most windows; without this there are gaps between them.
    if (GetWindowRect(h, out o) && DwmGetWindowAttribute(h, 9, out f, 16) == 0)
      SetWindowPos(h, IntPtr.Zero, x - (f.L - o.L), y - (f.T - o.T), w + (f.L - o.L) + (o.R - f.R), high + (f.T - o.T) + (o.B - f.B), 0x14);
  }
}`;

function openScript(items: Array<{ exe: string; process: string; label: string; url: string; app: string; file: string }>, split: boolean): string {
  return `$ErrorActionPreference = 'Stop'
if (-not ('BakshiTile' -as [type])) { Add-Type -TypeDefinition ${powershellSingleQuoted(WINDOWS_SOURCE)} }
$items = ConvertFrom-Json ${powershellSingleQuoted(JSON.stringify(items))}
$split = $${split}
$browsers = 'brave', 'msedge', 'chrome'
# Bakshi's own browser is Edge too, with its own profile: it is never one of the owner's windows.
$own = @(Get-CimInstance Win32_Process -Filter "name='msedge.exe'" | Where-Object { $_.CommandLine -like '*browser-profile*' } | ForEach-Object { $_.ProcessId })
$used = New-Object System.Collections.Generic.HashSet[IntPtr]
$names = @{}
function Get-Name($w) { if (-not $names.ContainsKey($w.Pid)) { $names[$w.Pid] = try { (Get-Process -Id $w.Pid).ProcessName } catch { '' } }; $names[$w.Pid] }
function Get-Free { [BakshiTile]::All() | Where-Object { -not $used.Contains($_.H) -and $_.Title -notmatch '^Bakshi (HUD|Island|Mini)\\b' -and $own -notcontains $_.Pid } }
function Test-Mine($w, $item) {
  $name = Get-Name $w
  if ($item.process) { return $name -eq $item.process }
  # A file shows its name in the window title, also as a page in a browser.
  if ($item.file) { return $w.Title.IndexOf($item.label, [StringComparison]::OrdinalIgnoreCase) -ge 0 }
  if ($browsers -contains $name) { return $false }
  return $w.Title -eq $item.label -or $w.Title.EndsWith(' ' + $item.label) -or $name -eq ($item.label -replace '\\W', '')
}
$had = @(Get-Free | ForEach-Object { $_.H })
# Start everything first, so that slow apps start together.
$jobs = @(foreach ($item in @($items)) {
  $mine = Get-Free | Where-Object { $had -contains $_.H -and (Test-Mine $_ $item) } | Select-Object -First 1
  $window = if (-not $item.url) { $mine }
  if ($window) { [void]$used.Add($window.H) }
  elseif ($item.exe) {
    $list = @(); if ($split) { $list += '--new-window' }; if ($item.url) { $list += '"' + $item.url + '"' }
    if ($list.Count) { Start-Process -FilePath $item.exe -ArgumentList $list } else { Start-Process -FilePath $item.exe }
  }
  elseif ($item.file) { Start-Process -FilePath $item.file }
  elseif ($item.app -match '^[a-z]+://') { Start-Process -FilePath $item.app }
  else { Start-Process -FilePath explorer.exe -ArgumentList ('"shell:AppsFolder\\' + $item.app + '"') }
  # A page goes into the browser window that is already open, unless every page needs its own place.
  @{ item = $item; window = $window; fresh = -not $item.file -and ($split -or -not $mine) }
})
for ($i = 0; $i -lt 60 -and ($jobs | Where-Object { -not $_.window }); $i++) {
  Start-Sleep -Milliseconds 200
  foreach ($job in $jobs) {
    if ($job.window) { continue }
    $now = @(Get-Free)
    $job.window = $now | Where-Object { (-not $job.fresh -or $had -notcontains $_.H) -and (Test-Mine $_ $job.item) } | Select-Object -First 1
    # Some apps name their window after a file or a person: then any new window that stays counts.
    if (-not $job.window -and $job.item.app -and $i -gt 20) { $job.window = $now | Where-Object { $had -notcontains $_.H -and $browsers -notcontains (Get-Name $_) } | Select-Object -First 1 }
    if ($job.window) { [void]$used.Add($job.window.H) }
  }
}
$done = @($jobs | ForEach-Object { @{ ok = [bool]$_.window; h = $_.window.H } })
$shown = @($done | Where-Object { $_.ok })
for ($i = 0; $i -lt $shown.Count; $i++) {
  if ($split -and $shown.Count -gt 1) { [BakshiTile]::Place($shown[$i].h, $i, $shown.Count) }
  [BakshiTile]::Raise($shown[$i].h)
}
ConvertTo-Json -Compress @($done | ForEach-Object { @{ ok = $_.ok } })`;
}
