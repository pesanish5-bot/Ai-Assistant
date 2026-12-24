import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import type { FrontEyes } from "../studyMode.ts";
import { buildWindowsHelper } from "./vision.ts";

const execFileAsync = promisify(execFile);

/** One window the owner may let Bakshi watch. */
export interface WatchTarget {
  hwnd: string;
  pid: number;
  app: string;
  title: string;
  width: number;
  height: number;
  /** For the approval card only. */
  thumbnail: Buffer;
}
/**
 * What the helper reports about every 2 seconds, or once when it ends.
 * hidden: minimised, or fully covered and not moving. A covered browser or Claude window stops
 * drawing, so its picture is an old one (tested 2026-12-24) and must not be trusted.
 */
export type WatchNews = "same" | "changed" | "hidden" | "stopped" | "gone" | "locked" | "broken";
/** title: of the page in the picture; the owner may have gone to another one since the yes. */
export interface WindowPicture { jpeg: Buffer; covered: boolean; title: string }
export interface OpenEye {
  /**
   * The window as it is now; null while a password box has the focus, or when it is minimised or empty.
   * covered: other windows hide all of it, so this may be how it looked when it was last visible.
   */
  picture(): Promise<WindowPicture | null>;
  close(): void;
}
export interface WindowEyes {
  pick(words: string): Promise<WatchTarget>;
  /** The sign says what he does, such as "Bakshi is watching Edge". */
  open(target: WatchTarget, sign: string, onNews: (news: WatchNews) => void): OpenEye;
}

/**
 * A small C# program, compiled once on this PC like the screenshot helper.
 * `pick` finds one window and takes its picture for the approval card.
 * `watch` compares that window with itself every 2 s, here, and hands out a
 * picture only when asked on stdin. Pictures never touch the disk. The sign
 * with Stop belongs to the same program, so he cannot watch without it; when
 * Bakshi ends, stdin closes and the watching ends too. It clicks and types nothing.
 * `front` is study mode: only the name of the window in front, never a picture.
 */
export const WINDOW_EYES_SOURCE = String.raw`
using System; using System.Collections.Generic; using System.Diagnostics; using System.Drawing;
using System.Drawing.Drawing2D; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices;
using System.Text; using System.Threading; using System.Windows.Automation; using System.Windows.Forms; using Microsoft.Win32;
static class BakshiWindowEyes {
  delegate bool EnumProc(IntPtr hwnd, IntPtr lparam);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr lparam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);
  [StructLayout(LayoutKind.Sequential)] struct PT { public int X, Y; }
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PT point);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
  [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint flags);

  static string Title(IntPtr hwnd) { var text = new StringBuilder(300); GetWindowText(hwnd, text, 300); return text.ToString(); }
  static uint Pid(IntPtr hwnd) { uint pid; GetWindowThreadProcessId(hwnd, out pid); return pid; }
  static string App(uint pid) { try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; } }
  static string B64(string text) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(text)); }

  /** Null when there is nothing to see: too small, or one flat colour (a protected window). */
  static Bitmap Shot(IntPtr hwnd) {
    RECT r; if (!GetWindowRect(hwnd, out r)) return null;
    int w = r.Right - r.Left, h = r.Bottom - r.Top;
    if (w < 80 || h < 60 || w > 16000 || h > 16000) return null;
    var bitmap = new Bitmap(w, h, PixelFormat.Format24bppRgb);
    bool ok;
    using (var g = Graphics.FromImage(bitmap)) { var hdc = g.GetHdc(); try { ok = PrintWindow(hwnd, hdc, 2); } finally { g.ReleaseHdc(hdc); } }
    if (!ok) { bitmap.Dispose(); return null; }
    return bitmap;
  }

  static byte[] Small(Bitmap source) {
    const int W = 96, H = 60; var cells = new byte[W * H];
    using (var small = new Bitmap(W, H, PixelFormat.Format24bppRgb)) {
      using (var g = Graphics.FromImage(small)) { g.InterpolationMode = InterpolationMode.HighQualityBilinear; g.DrawImage(source, 0, 0, W, H); }
      var data = small.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
      var row = new byte[data.Stride];
      for (int y = 0; y < H; y++) {
        Marshal.Copy(IntPtr.Add(data.Scan0, y * data.Stride), row, 0, data.Stride);
        for (int x = 0; x < W; x++) cells[y * W + x] = (byte)((row[x * 3] * 11 + row[x * 3 + 1] * 59 + row[x * 3 + 2] * 30) / 100);
      }
      small.UnlockBits(data);
    }
    return cells;
  }
  static bool Flat(byte[] cells) { byte low = 255, high = 0; foreach (var c in cells) { if (c < low) low = c; if (c > high) high = c; } return high - low < 3; }
  /** A blinking cursor touches one or two cells; a new line of text touches more. */
  static bool Differs(byte[] a, byte[] b) { int n = 0; for (int i = 0; i < a.Length; i++) if (Math.Abs(a[i] - b[i]) > 6) n++; return n > 3; }

  static string Jpeg(Bitmap source, int max, long quality, out int w, out int h) {
    double scale = Math.Min(1.0, (double)max / Math.Max(source.Width, source.Height));
    w = (int)Math.Max(1, Math.Round(source.Width * scale)); h = (int)Math.Max(1, Math.Round(source.Height * scale));
    ImageCodecInfo codec = null; foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") codec = c;
    using (var bitmap = new Bitmap(w, h)) using (var stream = new MemoryStream()) {
      using (var g = Graphics.FromImage(bitmap)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(source, 0, 0, w, h); }
      var parameters = new EncoderParameters(1); parameters.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
      bitmap.Save(stream, codec, parameters); return Convert.ToBase64String(stream.ToArray());
    }
  }

  static int Pick(string[] words) {
    IntPtr best = IntPtr.Zero; int bestScore = 0;
    EnumWindows((hwnd, lparam) => { // topmost first, so of equal matches the one in front wins
      if (!IsWindowVisible(hwnd) || IsIconic(hwnd) || (GetWindowLong(hwnd, -20) & 0x80) != 0) return true;
      int cloaked; if (DwmGetWindowAttribute(hwnd, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      RECT r; if (!GetWindowRect(hwnd, out r) || r.Right - r.Left < 200 || r.Bottom - r.Top < 120) return true;
      var title = Title(hwnd);
      if (title == "" || title == "Program Manager" || (title.StartsWith("Bakshi ") && title.Contains("[Local]"))) return true;
      int score = words.Length == 0 ? 1 : 0; var app = App(Pid(hwnd));
      foreach (var word in words) {
        if (app.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0) score += 3;
        if (title.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0) score += 2;
      }
      if (score > bestScore) { bestScore = score; best = hwnd; }
      return true;
    }, IntPtr.Zero);
    if (best == IntPtr.Zero) { Console.WriteLine("none"); return 0; }
    using (var shot = IsHungAppWindow(best) ? null : Shot(best)) {
      if (shot == null || Flat(Small(shot))) { Console.WriteLine("blank"); return 0; }
      int w, h, sw, sh; string thumb = Jpeg(shot, 480, 70, out w, out h); Jpeg(shot, 1600, 80, out sw, out sh);
      Console.WriteLine(string.Join(" ", new[] { "window", best.ToInt64().ToString(), Pid(best).ToString(), sw.ToString(), sh.ToString(), B64(App(Pid(best))), B64(Title(best)), thumb }));
    }
    return 0;
  }

  static readonly object Out = new object();
  static void Say(string text) { lock (Out) { Console.WriteLine(text); Console.Out.Flush(); } }
  static void End(string why) { if (why != null) Say(why); Environment.Exit(0); }

  /** True also when it cannot be told: then this picture is simply not sent. */
  static bool PasswordInFocus(IntPtr target) {
    if (GetForegroundWindow() != target) return false;
    bool secret = true;
    var check = new Thread(() => { try { secret = AutomationElement.FocusedElement.Current.IsPassword; } catch { } });
    check.IsBackground = true; check.Start();
    return !check.Join(2000) || secret;
  }

  /** No part of the window can be seen on any screen. */
  static bool Covered(IntPtr target) {
    RECT r; if (!GetWindowRect(target, out r)) return true;
    for (int y = 0; y < 32; y++) for (int x = 0; x < 48; x++) {
      var p = new PT { X = r.Left + 10 + (r.Right - r.Left - 20) * x / 47, Y = r.Top + 10 + (r.Bottom - r.Top - 20) * y / 31 };
      if (GetAncestor(WindowFromPoint(p), 2) == target) return false;
    }
    return true;
  }

  static void Watch(IntPtr target, uint pid) {
    byte[] before = null;
    while (true) {
      if (!IsWindow(target) || Pid(target) != pid) End("gone");
      if (IsIconic(target)) Say("hidden");
      else if (IsHungAppWindow(target)) Say("same");
      else using (var shot = Shot(target)) {
        bool changed = false;
        if (shot != null) { var now = Small(shot); changed = before != null && Differs(before, now); before = now; }
        Say(changed ? "changed" : Covered(target) ? "hidden" : "same");
      }
      Thread.Sleep(2000);
    }
  }

  static void Front() {
    while (true) {
      var front = GetForegroundWindow();
      if (front != IntPtr.Zero) Say("front " + B64(App(Pid(front))) + " " + B64(Title(front)));
      Thread.Sleep(2000);
    }
  }

  static void Answer(IntPtr target) {
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      if (line != "picture") continue;
      if (IsIconic(target) || IsHungAppWindow(target) || PasswordInFocus(target)) { Say("picture none"); continue; }
      var title = Title(target);
      using (var shot = Shot(target)) {
        if (shot == null || Flat(Small(shot)) || Title(target) != title) { Say("picture none"); continue; }
        int w, h; Say("picture " + (Covered(target) ? "covered " : "now ") + Jpeg(shot, 1600, 80, out w, out h) + " " + B64(title));
      }
    }
    End(null); // Bakshi is gone
  }

  class Sign : Form {
    readonly float dpi; readonly string label;
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x80 | 0x8; return p; } }
    static GraphicsPath Pill(Rectangle r) { var p = new GraphicsPath(); int d = r.Height; p.AddArc(r.X, r.Y, d, d, 90, 180); p.AddArc(r.Right - d, r.Y, d, d, 270, 180); p.CloseFigure(); return p; }
    public Sign(string text, int row) {
      using (var g = CreateGraphics()) dpi = g.DpiX / 96f;
      label = text.Length > 48 ? text.Substring(0, 47) + "\u2026" : text;
      Text = "Bakshi Watching [Local]"; AccessibleName = label; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true;
      AutoScaleMode = AutoScaleMode.None; BackColor = Color.FromArgb(5, 32, 40); DoubleBuffered = true; Font = new Font("Segoe UI", 10f);
      int wide = TextRenderer.MeasureText(label, Font).Width, height = S(44), stop = S(68);
      Size = new Size(S(38) + wide + S(12) + stop + S(6), height);
      var area = Screen.PrimaryScreen.WorkingArea; StartPosition = FormStartPosition.Manual; Location = new Point(area.Right - Width - S(16), area.Bottom - (Height + S(16)) * (row + 1));
      using (var p = Pill(new Rectangle(0, 0, Width, Height))) Region = new Region(p);
      var button = new Button { Text = "Stop", AccessibleName = "Stop: " + label, FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(255, 196, 102), ForeColor = Color.FromArgb(5, 32, 40),
        Font = new Font("Segoe UI Semibold", 10f), Size = new Size(stop, S(32)), Location = new Point(Width - stop - S(6), S(6)), Cursor = Cursors.Hand, TabStop = false };
      button.FlatAppearance.BorderSize = 0; using (var p = Pill(new Rectangle(0, 0, button.Width, button.Height))) button.Region = new Region(p);
      button.Click += (s, e) => End("stopped"); Controls.Add(button);
    }
    int S(int v) { return (int)Math.Round(v * dpi); }
    protected override void OnPaint(PaintEventArgs e) {
      e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
      using (var b = new SolidBrush(Color.FromArgb(255, 196, 102))) e.Graphics.FillEllipse(b, S(18), Height / 2 - S(5), S(10), S(10));
      TextRenderer.DrawText(e.Graphics, label, Font, new Rectangle(S(36), 0, Width, Height), Color.FromArgb(232, 246, 244), TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.NoPrefix);
    }
    protected override void OnFormClosing(FormClosingEventArgs e) { End("stopped"); }
  }

  [STAThread] static int Main(string[] args) {
    SetProcessDPIAware();
    if (args.Length >= 1 && args[0] == "pick") { var words = new string[args.Length - 1]; Array.Copy(args, 1, words, 0, words.Length); return Pick(words); }
    bool front = args.Length == 2 && args[0] == "front";
    if (!front && (args.Length != 4 || args[0] != "watch")) { Console.Error.WriteLine("usage: pick word... | watch hwnd pid sign | front sign"); return 2; }
    var target = front ? IntPtr.Zero : new IntPtr(long.Parse(args[1])); var pid = front ? 0 : uint.Parse(args[2]);
    SystemEvents.SessionSwitch += (s, e) => { if (e.Reason == SessionSwitchReason.SessionLock || e.Reason == SessionSwitchReason.ConsoleDisconnect) End("locked"); };
    if (!front) SetThreadExecutionState(0x80000003); // awake while he watches, or the PC locks and he sees nothing
    var sign = new Sign(args[args.Length - 1], front ? 1 : 0); // above the sign of a watch or a talk
    sign.Shown += (s, e) => {
      new Thread(() => { try { if (front) Front(); else Watch(target, pid); } catch { End("broken"); } }) { IsBackground = true }.Start();
      new Thread(() => { try { Answer(target); } catch { End("broken"); } }) { IsBackground = true }.Start();
    };
    Application.Run(sign);
    return 0;
  }
}`;

const helper = () => buildWindowsHelper("bakshi-eyes", WINDOW_EYES_SOURCE,
  ["System.Drawing.dll", "System.Windows.Forms.dll", "WPF\\WindowsBase.dll", "WPF\\UIAutomationClient.dll", "WPF\\UIAutomationTypes.dll"], true);

/** "my browser", "this window": words that name no window by themselves. */
const FILLER = /^(?:this|that|the|my|a|an|it|on|in|of|window|screen|app|application|program|tab|front|current|open|here|one)$/i;
const BROWSER = ["msedge", "chrome", "brave", "firefox", "opera"];

export function windowWords(words: string): string[] {
  const kept = (words.normalize("NFC").match(/[\p{L}\p{M}\p{N}.+#-]{2,}/gu) ?? []).filter((word) => !FILLER.test(word)).slice(0, 8);
  return kept.flatMap((word) => /^browser$/i.test(word) ? BROWSER : [word]);
}

const text = (value: string) => Buffer.from(value, "base64").toString("utf8").replace(/[\p{Cc}\p{Cf}]/gu, " ").trim();
const NAMES: Record<string, string> = {
  msedge: "Edge", winword: "Word", powerpnt: "PowerPoint", code: "VS Code", windowsterminal: "Terminal", applicationframehost: "Windows app",
};
const appName = (process: string) => NAMES[process.toLowerCase()] ?? process.charAt(0).toUpperCase() + process.slice(1);
const DEAD: ReadonlySet<string> = new Set(["stopped", "gone", "locked", "broken"]);

export const windowsEyes: WindowEyes = {
  async pick(words) {
    const { stdout } = await execFileAsync(await helper(), ["pick", ...windowWords(words)], { windowsHide: true, timeout: 15_000, maxBuffer: 2 * 1024 * 1024 });
    const [kind, hwnd, pid, width, height, app, title, thumbnail] = stdout.trim().split(" ");
    if (kind === "none") throw new Error("No open window fits that name. Ask which window they mean; a minimised one cannot be seen.");
    if (kind !== "window" || !thumbnail) throw new Error("That window cannot be seen by other programs, so it cannot be watched.");
    return { hwnd: hwnd!, pid: Number(pid), width: Number(width), height: Number(height), app: appName(text(app!)), title: text(title!), thumbnail: Buffer.from(thumbnail, "base64") };
  },

  open(target, sign, onNews) {
    let ended = false;
    let waiting: ((picture: WindowPicture | null) => void)[] = [];
    let child: ReturnType<typeof spawn> | undefined;
    const end = (news?: WatchNews) => {
      if (ended) return;
      ended = true;
      for (const resolve of waiting) resolve(null);
      waiting = [];
      child?.stdin?.end();
      child?.kill();
      if (news) onNews(news);
    };
    const started = helper().then((exe) => {
      if (ended) return;
      child = spawn(exe, ["watch", target.hwnd, String(target.pid), sign], { stdio: ["pipe", "pipe", "ignore"] });
      child.on("error", () => end("broken"));
      child.on("exit", () => end("broken"));
      child.stdin!.on("error", () => end("broken"));
      createInterface({ input: child.stdout! }).on("line", (line) => {
        if (ended) return;
        if (line.startsWith("picture ")) {
          const [, kind, data, title] = line.split(" ");
          waiting.shift()?.(data ? { jpeg: Buffer.from(data, "base64"), covered: kind === "covered", title: text(title ?? "") } : null);
        } else if (DEAD.has(line)) end(line as WatchNews);
        else if (line === "same" || line === "changed" || line === "hidden") onNews(line);
      });
    }).catch(() => end("broken"));
    return {
      picture: () => started.then(() => new Promise((resolve) => {
        if (ended || !child) { resolve(null); return; }
        waiting.push(resolve);
        child.stdin!.write("picture\n");
      })),
      close: () => end(),
    };
  },
};

/** Study mode: the name of the window in front, every 2 seconds. It never leaves this PC. */
export const frontEyes: FrontEyes = (sign, onNews) => {
  let ended = false;
  let child: ReturnType<typeof spawn> | undefined;
  const end = (news?: "stopped" | "locked" | "broken") => {
    if (ended) return;
    ended = true;
    child?.stdin?.end();
    child?.kill();
    if (news) onNews(news);
  };
  void helper().then((exe) => {
    if (ended) return;
    child = spawn(exe, ["front", sign], { stdio: ["pipe", "pipe", "ignore"] });
    child.on("error", () => end("broken"));
    child.on("exit", () => end("broken"));
    child.stdin!.on("error", () => end("broken"));
    createInterface({ input: child.stdout! }).on("line", (line) => {
      if (ended) return;
      if (line === "stopped" || line === "locked") return end(line);
      const [kind, app, title] = line.split(" ");
      if (kind === "front") onNews({ app: text(app ?? ""), title: text(title ?? "") });
      else end("broken");
    });
  }).catch(() => end("broken"));
  return { close: () => end() };
};
