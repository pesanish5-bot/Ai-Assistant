"use strict";
const show = (id, text) => { const element = document.getElementById(id); element.hidden = text === null; if (text !== null && element.tagName !== "FORM") element.textContent = text; return element; };
const note = text => show("note", text);

async function browserName() {
  if (await navigator.brave?.isBrave?.()) return "Brave";
  return navigator.userAgentData?.brands.some(({ brand }) => brand === "Microsoft Edge") ? "Edge" : "Chrome";
}

async function draw() {
  for (const id of ["pair", "allow", "remove"]) show(id, null);
  show("hint", "");
  if (!(await chrome.storage.local.get("secret")).secret) return askCode();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url = null;
  try { url = new URL(tab.url); } catch { /* A page without an address. */ }
  const host = url?.protocol === "https:" && !url.port ? url.hostname : "";
  let answer;
  try { answer = await call({ type: "check", host }); }
  catch (error) {
    if (!(await chrome.storage.local.get("secret")).secret) return askCode();
    return show("state", error instanceof TypeError ? "Bakshi is not running on this PC, or not at localhost:3000." : error.message);
  }
  chrome.runtime.sendMessage({ type: "listen" }).catch(() => undefined);
  show("state", "Connected to Bakshi on this PC.");
  if (!host || answer.refused) return show("hint", host ? answer.refused : "Bakshi does not work on this page.");
  const allowed = answer.allowed && await chrome.permissions.contains(siteOf(host));
  if (allowed) {
    show("remove", `Take back ${host}`).onclick = async () => {
      await call({ type: "disallow", host }).catch(() => undefined);
      await dropSites([host]);
      await draw();
    };
    show("hint", "Bakshi may click and type here when you ask him. He still needs your click in his own window before he sends, saves or deletes anything.");
    return;
  }
  // The browser's own question must open directly from this click.
  show("allow", `Allow Bakshi on ${host}`).onclick = () => {
    void chrome.permissions.request(siteOf(host)).then(async yes => {
      if (!yes) return;
      try { await call({ type: "allow", host }); note(""); }
      catch (error) { await dropSites([host]); note(error.message); }
      await draw();
    }, error => note(error.message));
  };
  show("hint", "Only this site, only in this browser, until you take it back.");
}

function askCode() {
  show("state", "Not connected. In Bakshi, open Menu, Browser and press “Connect my browser”. Type the code from there:");
  show("pair", "");
  document.getElementById("code").focus();
}

document.getElementById("pair").addEventListener("submit", async event => {
  event.preventDefault();
  note("");
  try {
    const { secret } = await call({ type: "pair", code: document.getElementById("code").value, browser: await browserName() });
    // A new connection starts without any site.
    await dropSites(await allowedHosts());
    await chrome.storage.local.set({ secret });
    chrome.runtime.sendMessage({ type: "listen" }).catch(() => undefined);
  } catch (error) { note(error instanceof TypeError ? "Bakshi is not running on this PC." : error.message); }
  await draw();
});

void draw();
