import { loadConfig } from "../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { browserAllowlistPath, newSite, parseBrowserAllowlist, readRawSites, readSitesForEdit, writeSites, type BrowserSite } from "../../../core/integrations/browser.ts";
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
  if (input.action === "switch" && keys === "action,enabled" && typeof input.enabled === "boolean") {
    try {
      if (!input.enabled && bakshi.ownBrowser.isOpen) {
        if (bakshi.ownBrowser.isRunningPlanStep) bakshi.pcPlans.stop();
        await bakshi.ownBrowser.close();
      }
      bakshi.ownBrowser.setEnabled(input.enabled);
      return hudSettingsResponse(browserState(bakshi));
    } catch {
      return hudSettingsResponse({ error: "The browser switch could not be saved." }, 503);
    }
  }
  if (!bakshi.ownBrowser.enabled) {
    return hudSettingsResponse({ error: "Turn on Bakshi's own browser first." }, 409);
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
    } else if (input.action === "login" && keys === "action,allowed,daily,id" && typeof input.id === "string"
      && typeof input.allowed === "boolean" && typeof input.daily === "boolean") {
      // The owner's own click only; no tool of Bakshi's can reach this.
      const sites = readSitesForEdit(file);
      if (!sites.some(site => site.id === input.id)) return hudSettingsResponse({ error: "That site is not listed." }, 404);
      const { allowed, daily } = input;
      writeSites(file, sites.map(site => site.id === input.id ? { ...site, login: allowed, daily: allowed && daily } : site));
    } else if (input.action === "jobs" && keys === "action,allowed,id" && typeof input.id === "string" && typeof input.allowed === "boolean") {
      const sites = readSitesForEdit(file);
      if (!sites.some(site => site.id === input.id)) return hudSettingsResponse({ error: "That site is not listed." }, 404);
      const { allowed } = input;
      writeSites(file, sites.map(site => site.id === input.id ? { ...site, jobs: allowed } : site));
    } else if (input.action === "play" && keys === "action,allowed,id" && typeof input.id === "string" && typeof input.allowed === "boolean") {
      const sites = readSitesForEdit(file);
      if (!sites.some(site => site.id === input.id)) return hudSettingsResponse({ error: "That site is not listed." }, 404);
      const { allowed } = input;
      writeSites(file, sites.map(site => site.id === input.id ? { ...site, play: allowed } : site));
      const song = bakshi.ownBrowser.takeWaitingSong();
      // The song they had asked for; it shows in the HUD, so the click does not wait for it.
      if (allowed && song) void bakshi.ownBrowser.playMusic(song).catch(() => bakshi.logger.log("error", "youtube_music.play_failed"));
    } else if (input.action === "sign-in" && keys === "action,domain,id" && typeof input.id === "string" && typeof input.domain === "string") {
      const sites = readSitesForEdit(file);
      const site = sites.find(site => site.id === input.id);
      if (!site?.domains.includes(input.domain)) return hudSettingsResponse({ error: "Choose a listed domain to sign in." }, 400);
      if (bakshi.ownBrowser.isOpen) return hudSettingsResponse({ error: "Stop the current browser window first." }, 409);
      await bakshi.ownBrowser.open({ url: `https://${input.domain.replace(/^\*\./, "")}/` }, true);
    } else if (input.action === "window" && keys === "action") {
      await bakshi.ownBrowser.showWindow();
    } else if (input.action === "stop" && keys === "action") {
      // Abort a browser step even if it is waiting for click approval. Manual
      // sign-in and standalone browser tools do not own the current PC plan.
      if (bakshi.ownBrowser.isRunningPlanStep) bakshi.pcPlans.stop();
      bakshi.ownerTab.stop(); // Its question stands on the same card.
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
