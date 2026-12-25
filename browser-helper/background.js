"use strict";
importScripts("bakshi.js");

// The secret is for this worker and the popup, never for the part that runs inside a page.
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

let listening = false;
/** Counts every Stop; work that began before the last one ends. */
let stops = 0;
/** Tabs Bakshi is working in at this moment. */
const busy = new Set();

/** Asks Bakshi for work, over and over. Bakshi can never call the browser by itself. */
async function listen() {
  if (listening) return;
  listening = true;
  let failures = 0;
  try {
    while ((await chrome.storage.local.get("secret")).secret) {
      try {
        const { command, drop } = await call({ type: "poll", granted: await allowedHosts() });
        failures = 0;
        await dropSites(drop ?? []);
        if (command) void perform(command);
      } catch {
        // Bakshi is closed or restarting. A few quick tries, then the alarm goes on.
        if (++failures > 4) return;
        await new Promise(resolve => setTimeout(resolve, 3_000));
      }
    }
  } finally { listening = false; }
}

async function perform(command) {
  if (command.type === "stop") return stopPages();
  if (Date.now() > command.until) return;
  let result;
  try { result = command.type === "tabs" ? await tabs() : command.type === "page" ? await page(command) : { error: "unknown" }; }
  catch { result = { error: "failed" }; }
  await call({ type: "result", id: command.id, result }).catch(() => undefined);
}

function stopPages() {
  stops++;
  for (const tabId of busy) void chrome.scripting.executeScript({ target: { tabId }, func: () => globalThis.__bakshi?.stop() }).catch(() => undefined);
}

/** Open tabs of allowed sites only: the browser shows this extension no address of any other tab. */
async function tabs() {
  const hosts = await allowedHosts();
  if (!hosts.length) return { tabs: [] };
  const all = await chrome.tabs.query({});
  const isHud = tab => tab?.url?.startsWith("http://localhost:3000/");
  const { id: focused } = await chrome.windows.getLastFocused().catch(() => ({}));
  let front = all.find(tab => tab.active && tab.windowId === focused);
  // Talking to Bakshi in his own window: the page meant is the one used before that.
  if (isHud(front)) front = all.filter(tab => !isHud(tab)).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
  const open = await chrome.tabs.query({ url: hosts.map(host => `https://${host}/*`) });
  return { tabs: open.filter(tab => !tab.incognito).map(tab => ({
    tabId: tab.id, host: new URL(tab.url).hostname, active: tab.active, front: tab.id === front?.id, lastUsed: tab.lastAccessed ?? 0,
  })) };
}

/** Still the site Bakshi means, still allowed by the owner. */
async function stillThere(tabId, host) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url || new URL(tab.url).origin !== `https://${host}`) return null;
  return await chrome.permissions.contains(siteOf(host)) ? tab : null;
}

async function page({ tabId, host, request }) {
  const begun = stops;
  let tab = await stillThere(tabId, host);
  if (!tab) return { error: "gone" };
  if (!tab.active) tab = await chrome.tabs.update(tabId, { active: true });
  busy.add(tabId);
  await chrome.action.setBadgeText({ tabId, text: "ON" }).catch(() => undefined);
  try {
    if (tab.status === "loading" && request.op === "look") await settled(tabId);
    if (!await stillThere(tabId, host)) return { error: "gone" };
    await chrome.scripting.executeScript({ target: { tabId }, files: ["page.js"] });
    if (stops !== begun) return { error: "stopped" };
    let answer;
    try {
      [answer] = await chrome.scripting.executeScript({ target: { tabId }, func: asked => globalThis.__bakshi.run(asked), args: [{ ...request, host }] });
    } catch { /* The page went away under the click. */ }
    if (answer?.result) {
      const { openTab } = answer.result;
      if (openTab) {
        if (stops !== begun) return { error: "stopped" };
        await chrome.tabs.create({ url: openTab, openerTabId: tabId, windowId: tab.windowId });
        return { done: "moved" };
      }
      return answer.result;
    }
    if (request.op !== "press") return { error: "gone" };
    await settled(tabId);
    return { done: "moved" };
  } finally {
    busy.delete(tabId);
    setTimeout(() => { if (!busy.has(tabId)) void chrome.action.setBadgeText({ tabId, text: "" }).catch(() => undefined); }, 2_500);
  }
}

/** Waits until a page has loaded, but not for ever. */
async function settled(tabId) {
  for (const end = Date.now() + 8_000; Date.now() < end;) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || tab.status === "complete") return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
}

// The owner's Allow click. The popup may already be closed by the browser's own question, so it is told from here.
chrome.permissions.onAdded.addListener(({ origins = [] }) => void (async () => {
  for (const origin of origins) {
    const host = /^https:\/\/([^/*]+)\/\*$/.exec(origin)?.[1];
    if (!host) { await chrome.permissions.remove({ origins: [origin] }).catch(() => false); continue; } // "All sites" is never accepted.
    await call({ type: "allow", host }).catch(() => dropSites([host]));
  }
  void listen();
})());

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.type === "listen") void listen();
  if (message?.type === "stop") { stopPages(); void call({ type: "stop" }).catch(() => undefined); }
});

// A browser puts this worker to sleep after 30 idle seconds; the alarm wakes it and finds Bakshi again after a restart.
chrome.alarms.onAlarm.addListener(() => void listen());
void chrome.alarms.create("listen", { periodInMinutes: 0.5 });
chrome.runtime.onStartup.addListener(() => void listen());
chrome.runtime.onInstalled.addListener(() => void listen());
void listen();
