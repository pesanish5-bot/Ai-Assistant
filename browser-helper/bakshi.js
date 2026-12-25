"use strict";
// Shared by the background worker and the popup: the one address this extension talks to, on this PC.
const BAKSHI = "http://localhost:3000/api/browser-helper";

const siteOf = host => ({ origins: [`https://${host}/*`] });

/** The sites the owner allowed in this browser. */
async function allowedHosts() {
  const { origins = [] } = await chrome.permissions.getAll();
  return origins.map(origin => /^https:\/\/([^/*]+)\/\*$/.exec(origin)?.[1]).filter(Boolean);
}

async function dropSites(hosts) {
  for (const host of hosts) await chrome.permissions.remove(siteOf(host)).catch(() => false);
}

async function call(body) {
  const { secret } = await chrome.storage.local.get("secret");
  const response = await fetch(BAKSHI, {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(28_000), // Longer than Bakshi keeps a question for work open.
    headers: { "Content-Type": "application/json", ...(secret ? { Authorization: `Bearer ${secret}` } : {}) },
    body: JSON.stringify(body),
  });
  const answer = await response.json().catch(() => ({}));
  if (response.ok) return answer;
  if (response.status === 401 && answer.unpaired === true && secret) {
    // Disconnected in Bakshi: nothing of the old connection stays.
    await chrome.storage.local.remove("secret");
    await dropSites(await allowedHosts());
  }
  throw new Error(typeof answer.error === "string" ? answer.error : "Bakshi did not answer.");
}
