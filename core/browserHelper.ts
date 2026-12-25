import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { assertPublicHttpsUrl, assertResolvesToPublicAddress, type WebResolver } from "./integrations/web.ts";

/**
 * The line to the extension in browser-helper/, which the owner loads in their own browser.
 * This PC only. The extension asks for work (a long poll), so nothing here ever calls into a browser.
 */
export const HELPER_BROWSERS = ["Brave", "Edge", "Chrome"] as const;
export type HelperBrowser = (typeof HELPER_BROWSERS)[number];

interface PairedBrowser {
  id: string;
  label: HelperBrowser;
  /** The extension that was paired; the same secret from anywhere else is refused. */
  origin: string;
  hash: string;
  pairedAt: number;
  /** `read`: the owner clicked that page text of this site may go to the AI model. */
  sites: Array<{ host: string; read?: boolean }>;
  /** Taken away in the HUD; the browser drops its own permission when it asks for work next. */
  removed: string[];
}
interface Line {
  seenAt: number;
  granted: string[];
  queue: HelperCommand[];
  wake?: (command: HelperCommand | null) => void;
}
export interface HelperCommand { id: string; type: "tabs" | "page" | "stop"; until: number; [key: string]: unknown }

export interface HelperView {
  browsers: Array<{ id: string; label: HelperBrowser; pairedAt: number; connected: boolean; sites: Array<{ host: string; read: boolean }> }>;
}

export class HelperRefused extends Error {}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const EXTENSION = /^chrome-extension:\/\/[a-p]{32}$/;
/** Without letters and digits that look alike. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const PAIRING_MS = 5 * 60_000;
const PAIRING_TRIES = 5;
/** Shorter than the 30 s after which a browser puts an idle extension to sleep. */
const POLL_MS = 20_000;
/** A working extension asks again at once; this leaves room for one slow round. */
const ALIVE_MS = POLL_MS + 15_000;
const COMMAND_MS = 15_000;
const MAX_SITES = 60;

/** Banks, payment and money services: Bakshi never works there, whatever the owner clicks. */
const MONEY_HOST = /bank|pay|(?:^|[.-])(?:upi|sbi|gpay|wallet|billdesk|razorpay|stripe|venmo|wise|revolut|klarna|chase|citi|hsbc|barclays|kotak|visa|mastercard|americanexpress|coinbase|binance|zerodha|groww|upstox|cred)(?=[.-])/;
/** The part of an ordinary site where money or a card is asked for. */
export const MONEY_PATH = /(?:^|[/_.-])(?:checkout|payments?|pay|billing|netbanking|wallet)(?=$|[/_.?-])/i;

/** Null when Bakshi may work on this host, else the reason in plain words. */
export function refusedHost(host: string): string | null {
  let name: string;
  try { name = assertPublicHttpsUrl(`https://${host}/`).hostname; } catch { return "That is not a public website."; }
  if (name !== host || isIP(name.replace(/^\[|\]$/g, "")) || !name.includes(".") || /\.(?:local|localdomain|internal|home\.arpa)$/.test(name)) return "That is not a public website.";
  return MONEY_HOST.test(name) ? "Bakshi never works on bank or payment sites." : null;
}

/**
 * The extension's own door. core/localHttp.ts stays as strict as it is: it refuses every caller with
 * another origin, so this one is separate, and it accepts nothing but an extension on this PC.
 * A web page cannot send such an origin. Returns the origin, or null.
 */
export function helperOrigin(request: Request): string | null {
  const origin = request.headers.get("origin") ?? "";
  if (!EXTENSION.test(origin)) return null;
  try {
    const hosts = [new URL(request.url).hostname, ...(request.headers.has("host") ? [new URL(`http://${request.headers.get("host")}`).hostname] : [])];
    return hosts.every(host => LOOPBACK.has(host)) ? origin : null;
  } catch { return null; }
}

const hashOf = (secret: string) => createHash("sha256").update(`bakshi-browser-helper-v1:${secret}`, "utf8").digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class BrowserHelper {
  private readonly file: string;
  private readonly now: () => number;
  private readonly pollMs: number;
  private readonly resolver?: WebResolver;
  private readonly lines = new Map<string, Line>();
  private readonly waiting = new Map<string, { browser: string; done: (result: unknown) => void }>();
  private pairing?: { code: string; until: number; tries: number };
  /** Set by the owner's tab: Stop on the page itself. */
  onStop: () => void = () => {};

  constructor(options: { dataDir: string; now?: () => number; pollMs?: number; resolver?: WebResolver }) {
    this.file = path.join(options.dataDir, "state", "browser-helper.json");
    this.now = options.now ?? Date.now;
    this.pollMs = options.pollMs ?? POLL_MS;
    this.resolver = options.resolver;
  }

  private load(): PairedBrowser[] {
    if (!existsSync(this.file)) return [];
    try {
      const { browsers } = JSON.parse(readFileSync(this.file, "utf8")) as { browsers?: PairedBrowser[] };
      return (Array.isArray(browsers) ? browsers : []).filter(({ id, label, origin, hash, sites, removed }) =>
        typeof id === "string" && HELPER_BROWSERS.includes(label) && EXTENSION.test(origin) && typeof hash === "string" && Array.isArray(sites) && Array.isArray(removed));
    } catch { return []; } // Damaged: nobody is paired.
  }

  private save(browsers: PairedBrowser[]): void {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, `${JSON.stringify({ browsers }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }

  private change(id: string, edit: (browser: PairedBrowser) => PairedBrowser): boolean {
    const browsers = this.load();
    if (!browsers.some(browser => browser.id === id)) return false;
    this.save(browsers.map(browser => browser.id === id ? edit(browser) : browser));
    return true;
  }

  /** The owner's own click in the HUD. The code goes into the answer to that click and nowhere else. */
  startPairing(): { code: string; seconds: number } {
    const code = Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
    this.pairing = { code, until: this.now() + PAIRING_MS, tries: 0 };
    return { code, seconds: PAIRING_MS / 1_000 };
  }

  pair(origin: string, code: unknown, label: unknown): { secret: string } {
    const open = this.pairing;
    if (!open || this.now() > open.until) throw new HelperRefused("Press Connect my browser in Bakshi first, and use the new code.");
    const typed = typeof code === "string" ? code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
    if (!same(hashOf(typed), hashOf(open.code))) {
      if (++open.tries >= PAIRING_TRIES) this.pairing = undefined;
      throw new HelperRefused("That code is not right.");
    }
    this.pairing = undefined;
    const name = HELPER_BROWSERS.find(browser => browser === label) ?? "Chrome";
    const secret = randomBytes(32).toString("base64url");
    // The same folder gives the extension the same id in every browser, so the name tells them apart.
    const others = this.load().filter(browser => {
      const again = browser.origin === origin && browser.label === name;
      if (again) this.hangUp(browser.id);
      return !again;
    });
    this.save([...others, { id: randomUUID(), label: name, origin, hash: hashOf(secret), pairedAt: this.now(), sites: [], removed: [] }]);
    return { secret };
  }

  /** The paired browser this call comes from. Both the secret and the extension it was given to must fit. */
  verify(origin: string, secret: string | null): string | null {
    if (!secret || secret.length > 200) return null;
    const hash = hashOf(secret);
    return this.load().find(browser => browser.origin === origin && same(browser.hash, hash))?.id ?? null;
  }

  private line(id: string): Line {
    let line = this.lines.get(id);
    if (!line) this.lines.set(id, line = { seenAt: 0, granted: [], queue: [] });
    return line;
  }

  /** Waits for work. `drop` are sites whose permission the browser should give back. */
  async poll(id: string, granted: unknown, signal: AbortSignal): Promise<{ command: HelperCommand | null; drop: string[] }> {
    const line = this.line(id);
    line.seenAt = this.now();
    line.granted = (Array.isArray(granted) ? granted : []).filter((host): host is string => typeof host === "string").slice(0, 200);
    line.wake?.(null); // An older question of a restarted extension.
    line.wake = undefined;
    const drop = line.granted.filter(host => this.load().find(browser => browser.id === id)?.removed.includes(host));
    let command = line.queue.shift() ?? null;
    if (!command && !drop.length && !signal.aborted) {
      command = await new Promise<HelperCommand | null>(resolve => {
        const end = (work: HelperCommand | null) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", gone);
          if (line.wake === end) line.wake = undefined;
          resolve(work);
        };
        const gone = () => end(null);
        const timer = setTimeout(gone, this.pollMs);
        signal.addEventListener("abort", gone, { once: true });
        line.wake = end;
      });
    }
    line.seenAt = this.now();
    return { command, drop };
  }

  result(id: string, command: unknown, result: unknown): boolean {
    const open = typeof command === "string" ? this.waiting.get(command) : undefined;
    if (!open || open.browser !== id) return false;
    this.line(id).seenAt = this.now();
    open.done(result);
    return true;
  }

  /** The owner's Allow click in the extension, on the site they have in front of them. */
  async allow(id: string, host: unknown): Promise<void> {
    const name = typeof host === "string" ? host.toLowerCase() : "";
    const refused = refusedHost(name);
    if (refused) throw new HelperRefused(refused);
    try { await assertResolvesToPublicAddress(name, this.resolver); } catch { throw new HelperRefused("That is not a public website."); }
    this.change(id, browser => {
      if (!browser.sites.some(site => site.host === name) && browser.sites.length >= MAX_SITES) throw new HelperRefused("The list of allowed sites is full.");
      return { ...browser, removed: browser.removed.filter(gone => gone !== name), sites: [...browser.sites.filter(site => site.host !== name), browser.sites.find(site => site.host === name) ?? { host: name }] };
    });
  }

  isAllowed(id: string, host: string): boolean {
    return this.load().some(browser => browser.id === id && browser.sites.some(site => site.host === host)) && refusedHost(host) === null;
  }

  mayRead(id: string, host: string): boolean {
    return this.isAllowed(id, host) && this.load().some(browser => browser.id === id && browser.sites.some(site => site.host === host && site.read === true));
  }

  /** Only after the owner's click on the question that says where the text goes. */
  setRead(id: string, host: string, read: boolean): boolean {
    return this.isAllowed(id, host) && this.change(id, browser => ({ ...browser, sites: browser.sites.map(site => site.host === host ? { host, ...(read ? { read } : {}) } : site) }));
  }

  removeSite(id: string, host: string): boolean {
    if (!this.load().some(browser => browser.id === id && browser.sites.some(site => site.host === host))) return false;
    this.change(id, browser => ({ ...browser, sites: browser.sites.filter(site => site.host !== host), removed: [...new Set([...browser.removed, host])].slice(-MAX_SITES) }));
    this.lines.get(id)?.wake?.(null); // It asks again at once and hears what to drop.
    return true;
  }

  /** The secret stops working at once; the extension forgets it when it asks next. */
  disconnect(id: string): boolean {
    const browsers = this.load();
    if (!browsers.some(browser => browser.id === id)) return false;
    this.save(browsers.filter(browser => browser.id !== id));
    this.hangUp(id);
    return true;
  }

  private hangUp(id: string): void {
    this.lines.get(id)?.wake?.(null);
    this.lines.delete(id);
    for (const { browser, done } of [...this.waiting.values()]) if (browser === id) done(null);
  }

  private isConnected(id: string): boolean {
    const line = this.lines.get(id);
    return !!line && (!!line.wake || this.now() - line.seenAt < ALIVE_MS);
  }

  get paired(): boolean { return this.load().length > 0; }
  /** Browsers that can be asked something now. */
  get connected(): Array<{ id: string; label: HelperBrowser }> {
    return this.load().filter(({ id }) => this.isConnected(id)).map(({ id, label }) => ({ id, label }));
  }

  view(): HelperView {
    return { browsers: this.load().map(({ id, label, pairedAt, sites }) => {
      const connected = this.isConnected(id);
      const granted = this.lines.get(id)?.granted ?? [];
      // A permission taken back in the browser itself counts at once.
      return { id, label, pairedAt, connected, sites: sites.filter(({ host }) => !connected || granted.includes(host)).map(({ host, read }) => ({ host, read: read === true })) };
    }) };
  }

  /** One piece of work and its answer. Stop, a time-out or a lost browser rejects, and late answers go nowhere. */
  async send(id: string, type: "tabs" | "page", body: Record<string, unknown>, signal: AbortSignal, timeoutMs = COMMAND_MS): Promise<unknown> {
    signal.throwIfAborted();
    if (!this.isConnected(id)) throw new Error("The browser is not connected.");
    const command: HelperCommand = { ...body, id: randomUUID(), type, until: Date.now() + timeoutMs };
    const line = this.line(id);
    return new Promise((resolve, reject) => {
      const end = (finish: () => void) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stopped);
        this.waiting.delete(command.id);
        line.queue = line.queue.filter(queued => queued !== command);
        finish();
      };
      const stopped = () => end(() => reject(signal.reason));
      const timer = setTimeout(() => end(() => reject(new Error("The browser did not answer."))), timeoutMs);
      signal.addEventListener("abort", stopped, { once: true });
      this.waiting.set(command.id, { browser: id, done: result => end(() => result === null ? reject(new Error("The browser did not answer.")) : resolve(result)) });
      this.push(line, command);
    });
  }

  private push(line: Line, command: HelperCommand): void {
    if (line.wake) line.wake(command);
    else line.queue.push(command);
  }

  /** Tells every browser to stop what it is in the middle of. */
  stopAll(): void {
    for (const { id } of this.connected) this.push(this.line(id), { id: randomUUID(), type: "stop", until: Date.now() + COMMAND_MS });
  }
}
