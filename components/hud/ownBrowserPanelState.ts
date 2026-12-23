import type { BrowserSite } from "../../core/integrations/browser.ts";

export interface OwnBrowserState {
  enabled: boolean;
  isOpen: boolean;
  sites: BrowserSite[];
}

/** Only local settings and window status belong in this panel. */
export function parseOwnBrowserState(value: unknown): OwnBrowserState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (typeof body.enabled !== "boolean" || typeof body.isOpen !== "boolean" || !Array.isArray(body.sites)) return null;
  const sites: BrowserSite[] = [];
  for (const entry of body.sites) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const site = entry as Record<string, unknown>;
    if (typeof site.id !== "string" || typeof site.label !== "string" || !Array.isArray(site.domains)
      || !site.domains.every(domain => typeof domain === "string")) return null;
    sites.push({ id: site.id, label: site.label, domains: site.domains,
      ...(typeof site.login === "boolean" ? { login: site.login } : {}), ...(typeof site.play === "boolean" ? { play: site.play } : {}), ...(typeof site.jobs === "boolean" ? { jobs: site.jobs } : {}),
      ...(site.daily === true ? { daily: true } : {}) });
  }
  return { enabled: body.enabled, isOpen: body.isOpen, sites };
}

const FIRST_SITES = [
  { label: "YouTube Music", domain: "music.youtube.com" },
  { label: "WhatsApp", domain: "web.whatsapp.com" },
  { label: "Gmail", domain: "mail.google.com" },
];

export function suggestedBrowserSites(state: OwnBrowserState) {
  if (!state.enabled) return [];
  return FIRST_SITES.filter(suggestion => !state.sites.some(site => site.domains.includes(suggestion.domain)));
}
