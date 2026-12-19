import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { browserAllowlistPath, parseBrowserAllowlist, type BrowserSite } from "../../../core/integrations/browser.ts";
import { authorizeRuntimeRequest } from "../../../core/localHttp.ts";
import { getBakshiRuntime, type BakshiRuntime } from "../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function browserState(bakshi: BakshiRuntime) {
  let sites: BrowserSite[] = [];
  try { sites = parseBrowserAllowlist(readRawSites(browserAllowlistPath(bakshi.config.dataDir))); }
  catch { /* An unreadable allowlist is empty, as in loadBrowserAllowlist. */ }
  return {
    enabled: bakshi.ownBrowser.enabled,
    sites,
    isOpen: bakshi.ownBrowser.isOpen,
  };
}

function readRawSites(file: string): unknown {
  let text: string;
  try { text = readFileSync(file, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { sites: [] };
    throw error;
  }
  return JSON.parse(text.replace(/^\uFEFF/, ""));
}

function readSitesForEdit(file: string): BrowserSite[] {
  const raw = readRawSites(file) as { sites?: unknown } | null;
  const sites = parseBrowserAllowlist(raw);
  if (!Array.isArray(raw?.sites) || sites.length !== raw.sites.length) {
    throw new Error("The existing browser allowlist needs repair.");
  }
  return sites;
}

// Keep the read/modify/replace synchronous, so two HUD requests in the same
// runtime cannot overwrite each other's edits. The old file stays intact until rename.
function writeSites(file: string, sites: BrowserSite[]) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify({ sites }, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function newSite(domain: string, label: string, sites: BrowserSite[]): BrowserSite | undefined {
  const normalized = domain.trim().toLowerCase();
  if (/\.(?:localhost|local|localdomain|internal)$|(?:^|\.)home\.arpa$/.test(normalized)) return;
  const base = `site-${normalized.replace(/^\*\./, "").replaceAll(".", "-")}`.slice(0, 36);
  let id = base;
  for (let suffix = 2; sites.some(site => site.id === id); suffix++) id = `${base}-${suffix}`;
  return parseBrowserAllowlist({ sites: [{ id, label: label.trim() || normalized, domains: [normalized] }] })[0];
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  return hudSettingsResponse(browserState(getBakshiRuntime()));
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  if (!(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return hudSettingsResponse({ error: "Change browser settings from the Bakshi HUD or an authorized device." }, 401);
  }
  const body = await readHudSettingsJson(request, 1024);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return hudSettingsResponse({ error: "Expected a browser action." }, 400);
  }
  const input = body as Record<string, unknown>;
  const keys = Object.keys(input).sort().join();
  const bakshi = getBakshiRuntime();
  if (!bakshi.ownBrowser.enabled) {
    return hudSettingsResponse({ error: "Set BAKSHI_OWN_BROWSER=on to enable Bakshi's own browser." }, 409);
  }
  const file = browserAllowlistPath(bakshi.config.dataDir);
  try {
    if (input.action === "add" && typeof input.domain === "string"
      && (keys === "action,domain" || (keys === "action,domain,label" && typeof input.label === "string"))) {
      const sites = readSitesForEdit(file);
      const site = newSite(input.domain, typeof input.label === "string" ? input.label : "", sites);
      if (!site) return hudSettingsResponse({ error: "Enter a public domain, such as example.com or *.example.com." }, 400);
      if (sites.some(existing => existing.domains.includes(site.domains[0]))) {
        return hudSettingsResponse({ error: "That domain is already listed." }, 409);
      }
      const updated = [...sites, site];
      if (parseBrowserAllowlist({ sites: updated }).length !== updated.length) {
        return hudSettingsResponse({ error: "The browser site list is full." }, 409);
      }
      writeSites(file, updated);
    } else if (input.action === "remove" && keys === "action,id" && typeof input.id === "string") {
      const sites = readSitesForEdit(file);
      if (!sites.some(site => site.id === input.id)) return hudSettingsResponse({ error: "That site is not listed." }, 404);
      writeSites(file, sites.filter(site => site.id !== input.id));
    } else if (input.action === "sign-in" && keys === "action,domain,id" && typeof input.id === "string" && typeof input.domain === "string") {
      const sites = readSitesForEdit(file);
      const site = sites.find(site => site.id === input.id);
      if (!site?.domains.includes(input.domain)) return hudSettingsResponse({ error: "Choose a listed domain to sign in." }, 400);
      if (bakshi.ownBrowser.isOpen) return hudSettingsResponse({ error: "Stop the current browser window first." }, 409);
      await bakshi.ownBrowser.open({ url: `https://${input.domain.replace(/^\*\./, "")}/` }, true);
    } else if (input.action === "stop" && keys === "action") {
      // Abort a browser step even if it is waiting for click approval. Manual
      // sign-in and standalone browser tools do not own the current PC plan.
      if (bakshi.ownBrowser.isRunningPlanStep) bakshi.pcPlans.stop();
      await bakshi.ownBrowser.close();
    } else {
      return hudSettingsResponse({ error: "Expected a valid browser action." }, 400);
    }
    return hudSettingsResponse(browserState(bakshi));
  } catch {
    // Never forward browser output, page URLs, or filesystem errors to the HUD.
    return hudSettingsResponse({ error: "Bakshi could not complete the browser action. Please try again." }, 409);
  }
}
