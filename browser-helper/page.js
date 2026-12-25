"use strict";
// Runs inside a page of an allowed site, only while Bakshi does something there. It reads the page's
// structure and does the one step it is told; what may be pressed is decided in Bakshi, not here.
globalThis.__bakshi ??= (() => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const clean = (text, limit = 200) => (text ?? "").normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, limit);
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];

  /** One spelling for equal facts: the browser hands them on with their fields in another order. */
  const spell = value => JSON.stringify(value, (key, part) => part && typeof part === "object" && !Array.isArray(part)
    ? Object.fromEntries(Object.keys(part).sort().map(name => [name, part[name]])) : part);

  /** Where things stand on pages that do not say it in their structure alone. */
  const HINTS = {
    "web.whatsapp.com": {
      rows: ["#pane-side [role=listitem]", "#pane-side [role=row]", "#pane-side [data-testid=cell-frame-container]"],
      title: "span[title]", list: "#pane-side", place: "#main header span[dir=auto]", message: "#main footer [contenteditable=true]", content: "#main",
    },
  };
  const hint = () => HINTS[location.hostname];

  const SECRET_AUTOCOMPLETE = /password|one-time-code|\bcc-/i;
  const SECRET_LABEL = /pass\s?(?:word|code|phrase|key)|\bpwd\b|\bpin\b|\bo\.?t\.?p\b|one.?time|verification code|security code|\bcvv?2?\b|\bcvc\b|card.?(?:number|no\b)|\biban\b|account number|\bupi\b|aadhaa?r|\bpan (?:number|no)\b|पासवर्ड|ओटीपी|पिन|পাসওয়ার্ড|পাসওয়ার্ড|ওটিপি|পিন/iu;
  const CONTROL = "a[href], button, summary, input[type=submit], input[type=button], input[type=image], input[type=reset], input[type=checkbox], input[type=radio], [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=checkbox], [role=radio], [role=switch]";
  const BOX = "textarea, input:not([type]), input[type=text], input[type=search], input[type=email], input[type=tel], input[type=url], input[type=number], input[type=password], [contenteditable=true], [contenteditable=''], [contenteditable=plaintext-only]";
  const ROW = "[role=listitem], [role=row], [role=option], [role=treeitem], [role=article], article, li, tr";
  const LIST = "[role=list], [role=listbox], [role=grid], [role=table], [role=feed], [role=tree], ul, ol, table, main, [role=main]";
  const ASIDE = "nav, header, footer, aside, [role=navigation], [role=banner], [role=contentinfo], [role=complementary]";

  let refs = new Map();
  let stops = 0;
  let sign = null;
  let signTimer;

  const visible = element => {
    if (!element?.isConnected || element === sign?.host) return false;
    const box = element.getBoundingClientRect();
    return box.width >= 2 && box.height >= 2 && element.checkVisibility({ checkVisibilityCSS: true, checkOpacity: false });
  };

  function role(element) {
    const own = element.getAttribute("role");
    if (own) return own.split(" ")[0].toLowerCase();
    if (element.matches("a[href]")) return "link";
    if (element.matches("input[type=checkbox], input[type=radio]")) return element.type;
    return element.matches(BOX) ? "textbox" : element.matches(CONTROL) ? "button" : "";
  }

  /** The name a screen reader would say. */
  function name(element) {
    const labelled = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent ?? "").join(" ");
    const button = element.matches("input[type=submit], input[type=button], input[type=reset]");
    return clean(labelled) || clean(element.getAttribute("aria-label")) || clean([...element.labels ?? []].map(label => label.innerText).join(" ")) || (button && clean(element.value || element.type))
      || clean(element.getAttribute("placeholder")) || clean(element.getAttribute("aria-placeholder")) || (element.matches(BOX) ? "" : clean(element.innerText))
      || clean(element.getAttribute("title")) || clean(element.getAttribute("alt")) || clean(element.querySelector("[aria-label]")?.getAttribute("aria-label")) || clean(element.querySelector("img[alt]")?.alt)
      || clean(element.querySelector("svg title")?.textContent) || clean(element.querySelector("[data-icon]")?.getAttribute("data-icon")?.replace(/[-_]/g, " ")) || clean(element.getAttribute("name"));
  }

  /** Passwords, codes and card numbers. Their contents are never touched, not even to see whether they are empty. */
  function secret(element) {
    if (element.type === "password" || SECRET_AUTOCOMPLETE.test(element.getAttribute("autocomplete") ?? "")) return true;
    return [name(element), element.getAttribute("name"), element.id, element.getAttribute("placeholder"), element.getAttribute("aria-label")]
      .some(text => text && SECRET_LABEL.test(text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ")));
  }
  const contents = box => box.isContentEditable ? box.innerText.replace(/[\u200b-\u200d\ufeff]/g, "").trim() : box.value;

  /** A window in front of the page takes the place of the page. */
  function scope() {
    const dialogs = all("dialog[open], [aria-modal=true]").filter(visible);
    return dialogs.at(-1) ?? document;
  }

  /** The visible kind only; the small badge in a corner checks nothing yet. */
  const robotCheck = () => /^(?:just a moment|attention required)/i.test(document.title) || all("iframe[src]").some(frame => {
    const box = frame.getBoundingClientRect();
    return visible(frame) && box.width >= 60 && box.height >= 50 && !/[?&]size=invisible/.test(frame.src)
      && /\/recaptcha\/(?:api2|enterprise)\/(?:anchor|bframe)|hcaptcha\.com|challenges\.cloudflare\.com|arkoselabs\.com|funcaptcha\.com/.test(frame.src);
  });

  function place() {
    const at = hint()?.place && all(hint().place).find(visible);
    if (hint()?.place) return at ? clean(at.innerText) : "";
    const front = scope();
    return (front !== document && name(front).slice(0, 80)) || clean(document.title.replace(/^\(\d+\+?\)\s*/, ""), 120);
  }

  /** What would go out with a press of this control: every filled box around it. */
  function surroundings(element) {
    const boxes = root => all(BOX, root).filter(visible);
    const message = hint()?.message && all(hint().message).find(visible);
    let root = element.form ?? element.closest("form, dialog, [role=dialog]");
    for (let up = element.parentElement; !root && up; up = up.parentElement) if (boxes(up).length) root = up;
    root ??= scope();
    const found = [...new Set([...boxes(root), ...(message ? [message] : [])])];
    const written = found.filter(box => !secret(box) && contents(box).trim());
    const filled = written.map(box => ({ label: name(box) || "Text", text: contents(box) }));
    // Something written goes out with it, and the page may name the person only in the words around the box.
    const goesOut = written.some(box => box.type !== "search" && !box.closest("[role=search]"));
    for (const choice of all("select, input[type=checkbox]:checked, input[type=radio]:checked, [role=checkbox][aria-checked=true], [role=radio][aria-checked=true]", root)) {
      if (visible(choice) || choice.labels?.length) filled.push({ label: name(choice) || "Choice", text: choice.matches("select") ? clean(choice.selectedOptions[0]?.text) : "✓" });
    }
    return { filled, secret: found.some(secret), around: !goesOut || message || root === document || root === document.body ? "" : clean(root.innerText, 4_000) };
  }

  /** Everything the decision in Bakshi rests on. Compared word for word right before the press. */
  function facts(element) {
    const label = name(element);
    const text = clean(element.innerText);
    return {
      role: role(element), name: label, ...(text && text !== label && !element.matches(ROW) ? { text } : {}),
      ...(element.matches("a[href]") ? { href: element.href } : {}),
      ...(element.matches("button, input") && element.form && !["button", "reset", "checkbox", "radio"].includes(element.type) ? { submits: true } : {}),
      ...(element.closest("form") && !element.closest("form[role=search], [role=search]") ? { inForm: true } : {}),
      ...(element.hasAttribute("aria-haspopup") || element.hasAttribute("aria-expanded") || element.matches("summary") ? { opens: true } : {}),
    };
  }

  function rowName(row) {
    const titled = hint()?.title ? row.querySelector(hint().title) : null;
    if (titled) return clean(titled.getAttribute("title") || titled.innerText);
    const heading = all("h1, h2, h3, h4, [role=heading]", row).find(visible);
    return clean(heading?.innerText) || clean(row.getAttribute("aria-label")) || clean(all("a[href]", row).filter(visible).find(link => clean(link.innerText))?.innerText) || clean(row.innerText?.split("\n").find(line => line.trim()));
  }
  function rowFacts(row) {
    const target = rowTarget(row);
    return { role: role(row) || "row", name: rowName(row), row: true, ...(target.matches("a[href]") ? { href: target.href } : {}), ...(target.closest("form") ? { inForm: true } : {}) };
  }
  function rowTarget(row) {
    if (hint()?.title) return row.querySelector(hint().title) ?? row;
    if (row.matches("a[href]")) return row;
    return all("h1 a[href], h2 a[href], h3 a[href], h4 a[href], [role=heading] a[href]", row).find(visible)
      ?? all("a[href]", row).filter(visible).sort((a, b) => clean(b.innerText).length - clean(a.innerText).length)[0] ?? row;
  }
  const selected = row => row.matches("[aria-selected=true], [aria-current=true], [aria-current=page]") || !!row.querySelector("[aria-selected=true]");

  const remember = (element, make) => { const ref = `r${refs.size + 1}`; refs.set(ref, { element, make }); return { ref, facts: make(element) }; };
  const top = element => { const box = element.getBoundingClientRect(); return box.top * 10_000 + box.left; };

  /** Lists, the most important one first. Rows in the order the eye sees them: long lists reuse their rows in any order. */
  function lists(root) {
    const hinted = (hint()?.rows ?? []).map(selector => all(selector, root).filter(visible)).find(rows => rows.length);
    let rows = hinted ?? all(ROW, root).filter(visible);
    rows = rows.filter(row => !rows.some(other => other !== row && row.contains(other) && row.getBoundingClientRect().height - other.getBoundingClientRect().height < 4));
    const groups = new Map();
    for (const row of rows) {
      const list = hinted ? document.querySelector(hint().list) : row.parentElement?.closest(LIST) ?? row.parentElement;
      groups.set(list, [...groups.get(list) ?? [], row]);
    }
    const area = items => items.reduce((sum, item) => { const box = item.getBoundingClientRect(); return sum + box.width * box.height; }, 0);
    const weight = (list, items) => area(items) * (list?.closest?.(ASIDE) ? 0.02 : list?.closest?.("main, [role=main]") ? 3 : 1);
    const found = [...groups].map(([list, items]) => ({ kind: "rows", weight: weight(list, items), items }));
    const headings = all("h2 a[href], h3 a[href], h4 a[href], [role=heading] a[href], a[href]:has(h2, h3, h4, [role=heading])", root).filter(link => visible(link) && !link.closest(ASIDE));
    if (headings.length > 1) found.push({ kind: "headings", weight: Infinity, items: headings });
    return found.sort((a, b) => b.weight - a.weight).slice(0, 12).map(({ kind, items }) => ({
      kind, items: items.sort((a, b) => top(a) - top(b)).slice(0, 120)
        .map(item => ({ ...remember(item, kind === "rows" ? rowFacts : facts), selected: selected(item) })).filter(item => item.facts.name),
    })).filter(({ items }) => items.length);
  }

  function look() {
    refs = new Map();
    const root = scope();
    const boxes = all(BOX, root).filter(visible);
    return {
      url: location.href, ready: document.readyState !== "loading", place: place(), robot: robotCheck(), chats: !!hint()?.rows,
      lists: lists(root),
      controls: all(CONTROL, root).filter(visible).slice(0, 600).map(element => remember(element, facts)).filter(({ facts: { name: label } }) => label),
      boxes: boxes.filter(box => !secret(box) && !box.disabled && !box.readOnly).map(box => ({
        ...remember(box, facts), empty: !contents(box).trim(), message: !!hint()?.message && box.matches(hint().message),
        search: box.type === "search" || role(box) === "searchbox" || !!box.closest("[role=search]"), focused: box === document.activeElement,
      })),
    };
  }

  /** The list of chats: back to its top, or one screen further. */
  async function turnList(to) {
    const list = hint()?.list && document.querySelector(hint().list);
    if (!list) return true;
    const before = list.scrollTop;
    list.scrollTop = to === "top" ? 0 : before + Math.max(100, list.clientHeight * 0.8);
    if (list.scrollTop !== before) await wait(350); // The page fills in the new rows.
    return Math.abs(list.scrollTop - before) < 2;
  }

  /** The remembered element, only while it is still exactly what was looked at. */
  function same({ ref, facts: expected }) {
    const known = refs.get(ref);
    return known && visible(known.element) && spell(known.make(known.element)) === spell(expected) ? known.element : null;
  }

  function click(element) {
    const box = element.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, view: window, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, button: 0 };
    const pointer = { ...at, pointerId: 1, isPrimary: true, pointerType: "mouse" };
    element.dispatchEvent(new PointerEvent("pointerover", pointer));
    element.dispatchEvent(new MouseEvent("mouseover", at));
    element.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
    element.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1, detail: 1 }));
    element.dispatchEvent(new PointerEvent("pointerup", pointer));
    element.dispatchEvent(new MouseEvent("mouseup", { ...at, detail: 1 }));
    if (typeof element.click === "function") element.click();
    else element.dispatchEvent(new MouseEvent("click", { ...at, detail: 1 }));
  }

  /** `strict`: the owner just saw this on the card, so what goes out must still be the same too. */
  async function press({ target, strict }, running) {
    let element = same(target);
    if (!element) return { done: "changed-before" };
    element.scrollIntoView({ block: "nearest", behavior: "instant" });
    await wait(60);
    running();
    element = same(target);
    if (!element || strict && spell(strict) !== spell({ url: location.href, place: place(), ...surroundings(element) })) return { done: "changed-before" };
    if (robotCheck()) return { done: "robot" };
    const row = target.facts.row ? element : null;
    const goal = row ? rowTarget(row) : element;
    if (goal.matches("a[href]") && /^_(?!self|top|parent)|^[^_]/.test(goal.target)) return { openTab: goal.href };
    const before = { url: location.href, place: place(), selected: !!row && selected(row) };
    if (row && before.selected && before.place === target.facts.name) return { done: "already" };
    let changes = 0;
    const watch = new MutationObserver(list => { changes += list.filter(({ target: node }) => node !== sign?.host).length; });
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    click(goal);
    let done = "nothing";
    for (const end = Date.now() + 2_500; Date.now() < end;) {
      await wait(100);
      if (location.href !== before.url) { done = "moved"; break; }
      if (row && (place() !== before.place && place() === target.facts.name || row.isConnected && !before.selected && selected(row) && rowName(row) === target.facts.name)) { done = "opened"; break; }
      if (changes && done !== "changed") done = "changed";
      if (changes && !row && Date.now() > end - 1_700) break;
    }
    watch.disconnect();
    const message = hint()?.message && all(hint().message).find(visible);
    return { done, ...(message ? { emptied: !contents(message) } : {}) };
  }

  async function type({ target, text }, running) {
    const box = same(target);
    if (!box || secret(box)) return { done: "changed-before" };
    if (contents(box).trim()) return { done: "full" };
    box.scrollIntoView({ block: "nearest", behavior: "instant" });
    box.focus();
    await wait(60);
    running();
    if (!same(target) || document.activeElement !== box || contents(box).trim()) return { done: "changed-before" };
    // The way a keyboard does it, so that the page notices. No Enter, ever.
    if (!document.execCommand("insertText", false, text) && !box.isContentEditable) {
      Object.getOwnPropertyDescriptor(box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set.call(box, text);
      box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
    await wait(250);
    return { done: clean(contents(box), 5_000) === clean(text, 5_000) ? "typed" : "unsure" };
  }

  async function scroll({ up }) {
    const size = element => { const box = element.getBoundingClientRect(); return Math.max(0, Math.min(box.right, innerWidth) - Math.max(box.left, 0)) * Math.max(0, Math.min(box.bottom, innerHeight) - Math.max(box.top, 0)); };
    const page = document.scrollingElement ?? document.documentElement;
    const inside = all("*", scope()).filter(element => element.scrollHeight > element.clientHeight + 20 && element.clientHeight > 100 && /auto|scroll|overlay/.test(getComputedStyle(element).overflowY) && visible(element))
      .sort((a, b) => size(b) - size(a))[0];
    // The page itself moves unless a larger part of the window scrolls on its own.
    const target = page.scrollHeight > innerHeight + 20 && (!inside || size(inside) < innerWidth * innerHeight * 0.6) ? page : inside ?? page;
    const before = target.scrollTop;
    target.scrollBy({ top: (up ? -0.8 : 0.8) * Math.min(target.clientHeight, innerHeight), behavior: "instant" });
    await wait(150);
    return { done: Math.abs(target.scrollTop - before) > 1 ? "scrolled" : "end" };
  }

  function read() {
    const part = hint()?.content;
    const root = part ? document.querySelector(part) : scope() === document ? all("main, [role=main]").find(visible) ?? document.body : scope();
    const text = (root?.innerText ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    // Of a chat the newest part counts, which stands at the end.
    return { url: location.href, robot: robotCheck(), text: part ? text.slice(-12_000) : text.slice(0, 12_000), cut: text.length > 12_000 };
  }

  /** The owner always sees where Bakshi is at work, and can stop him there. */
  function showSign() {
    clearTimeout(signTimer);
    if (sign?.host.isConnected) return;
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none";
    const shadow = host.attachShadow({ mode: "closed" });
    const frame = document.createElement("div");
    frame.style.cssText = "position:absolute;inset:0;border:4px solid #f97316;box-sizing:border-box";
    const bar = document.createElement("div");
    bar.style.cssText = "position:absolute;top:0;left:50%;transform:translateX(-50%);display:flex;gap:12px;align-items:center;padding:6px 12px;border-radius:0 0 8px 8px;background:#f97316;color:#000;font:600 14px system-ui,sans-serif";
    const stop = document.createElement("button");
    stop.textContent = "Stop";
    stop.style.cssText = "pointer-events:auto;cursor:pointer;padding:4px 12px;border:0;border-radius:5px;background:#000;color:#fff;font:inherit";
    stop.addEventListener("click", event => { if (event.isTrusted) { stops++; void chrome.runtime.sendMessage({ type: "stop" }).catch(() => undefined); bar.firstChild.textContent = "Bakshi stopped"; } });
    bar.append("Bakshi is working on this page", stop);
    shadow.append(frame, bar);
    document.documentElement.append(host);
    sign = { host };
  }
  function hideSign() {
    clearTimeout(signTimer);
    signTimer = setTimeout(() => { sign?.host.remove(); sign = null; }, 2_000);
  }

  return {
    stop() { stops++; },
    async run(request) {
      const begun = stops;
      const running = () => { if (stops !== begun) throw new Error("stopped"); };
      if (location.origin !== `https://${request.host}`) return { error: "gone" };
      showSign();
      try {
        if (request.op === "look") {
          const ended = request.list ? await turnList(request.list) : true;
          return { ...look(), ended };
        }
        if (request.op === "inspect") {
          const element = same(request.target);
          return element ? { url: location.href, place: place(), ...surroundings(element) } : { done: "changed-before" };
        }
        if (request.op === "press") return await press(request, running);
        if (request.op === "type") return await type(request, running);
        if (request.op === "scroll") return await scroll(request);
        return request.op === "read" ? read() : { error: "unknown" };
      } catch (error) { return { error: error?.message === "stopped" ? "stopped" : "failed" }; }
      finally { hideSign(); }
    },
  };
})();
