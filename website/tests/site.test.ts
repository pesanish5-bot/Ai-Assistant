import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const origin = "https://bakshi.test";
const byteLimit = 500_000;
const files = new Set(readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/")));

type Tag = {
  name: string;
  closing: boolean;
  attributes: Map<string, string>;
  start: number;
  end: number;
};

// Scan the site's static markup without matching tags in comments or raw text.
const markup = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi;
const rawTextTags = new Set(["script", "style", "title", "textarea"]);

function readPage(path: string) {
  const html = readFileSync(join(root, path), "utf8");
  const tags: Tag[] = [];
  const pattern = new RegExp(markup);
  for (let match = pattern.exec(html); match; match = pattern.exec(html)) {
    if (!match[2]) continue;
    const name = match[2].toLowerCase();
    const closing = match[1] === "/";
    const attributes = new Map<string, string>();
    for (const attribute of match[3].matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      const key = attribute[1].toLowerCase();
      if (!attributes.has(key)) {
        attributes.set(key, attribute[2] ?? attribute[3] ?? attribute[4] ?? "");
      }
    }
    tags.push({ name, closing, attributes, start: match.index, end: pattern.lastIndex });
    if (!closing && rawTextTags.has(name)) {
      const endTag = new RegExp(`</${name}\\s*>`, "gi");
      endTag.lastIndex = pattern.lastIndex;
      pattern.lastIndex = endTag.exec(html)?.index ?? html.length;
    }
  }
  return { html, tags };
}

const pages = new Map([...files].filter((file) => /\.html$/i.test(file)).sort()
  .map((path) => [path, readPage(path)] as const));

function localTarget(page: string, reference: string) {
  assert.ok(reference.trim(), "Missing link or asset URL");
  const pageUrl = `${origin}/${page.split("/").map(encodeURIComponent).join("/")}`;
  const url = new URL(reference, pageUrl);
  assert.equal(url.origin, origin, `Expected a local file for ${reference}`);
  const path = decodeURIComponent(url.pathname.slice(1));
  const index = path ? `${path.replace(/\/$/, "")}/index.html` : "index.html";
  const target = files.has(path) ? path : index;
  assert.ok(files.has(target), `Missing file for ${reference}`);
  return { target, fragment: decodeURIComponent(url.hash.slice(1)) };
}

function controlType(tag: Tag) {
  return tag.attributes.get("type")?.toLowerCase();
}

test("public website has HTML pages to check", () => {
  assert.ok(pages.size > 0);
});

for (const [path, { html, tags }] of pages) {
  const elements = tags.filter((tag) => !tag.closing);

  test(`${path} declares a language and viewport and has one h1`, () => {
    assert.ok(elements.find((tag) => tag.name === "html")?.attributes.get("lang")?.trim(), "Missing page language");
    assert.ok(elements.some(({ name, attributes }) => name === "meta"
      && attributes.get("name")?.toLowerCase() === "viewport" && attributes.get("content")?.trim()), "Missing viewport");
    assert.equal(elements.filter((tag) => tag.name === "h1").length, 1, "Expected exactly one h1");
  });

  test(`${path} links to existing files and anchors and loads no script sources`, () => {
    for (const { name, attributes } of elements) {
      assert.ok(name !== "script" || !attributes.has("src"), "Script sources are not allowed");
      const href = attributes.get("href");
      if (!["a", "area", "link"].includes(name) || href === undefined) continue;
      const { target, fragment } = localTarget(path, href);
      const linkedPage = pages.get(target);
      if (fragment && linkedPage) {
        assert.ok(linkedPage.tags.some((tag) => !tag.closing && (tag.attributes.get("id") === fragment
          || (tag.name === "a" && tag.attributes.get("name") === fragment))), `Missing anchor for ${href}`);
      }
    }
  });

  test(`${path} has alt text and stays under 500 KB with its images and stylesheets`, () => {
    const assets = new Set([path]);
    for (const tag of elements) {
      const { name, attributes } = tag;
      if (name === "link" && attributes.get("rel")?.toLowerCase().split(/\s+/).includes("stylesheet")) {
        assets.add(localTarget(path, attributes.get("href") ?? "").target);
      }
      const image = name === "img" || (name === "input" && controlType(tag) === "image");
      if (!image && name !== "source") continue;
      const src = image ? attributes.get("src") : undefined;
      const variants = [...(attributes.get("srcset") ?? "").matchAll(/(?:^|,)\s*([^\s,]+)/g)]
        .map((match) => match[1]);
      if (image) {
        assert.ok(attributes.get("alt")?.trim(), "Missing image alt text");
        assert.ok(src || variants.length, "Missing image source");
      }
      for (const reference of src === undefined ? variants : [src, ...variants]) {
        assets.add(localTarget(path, reference).target);
      }
    }
    const bytes = [...assets].reduce((sum, file) => sum + statSync(join(root, file)).size, 0);
    assert.ok(bytes < byteLimit, `Page and assets total ${bytes} bytes (must be under ${byteLimit})`);
  });

  test(`${path} has labels for its form fields`, () => {
    const fields = elements.filter((tag) => ["input", "select", "textarea", "button"].includes(tag.name)
      && !(tag.name === "input" && controlType(tag) === "hidden"));
    const labeled = new Set<Tag>();
    for (const [index, tag] of tags.entries()) {
      if (tag.closing || (tag.name !== "label" && tag.name !== "button")) continue;
      const end = tags.slice(index + 1).find((next) => next.closing && next.name === tag.name)?.start;
      if (end === undefined || !html.slice(tag.end, end).replace(markup, "").trim()) continue;
      if (tag.name === "button") {
        labeled.add(tag);
        continue;
      }
      const target = tag.attributes.get("for");
      const field = fields.find((input) => target !== undefined
        ? Boolean(target) && input.attributes.get("id") === target
        : input.start > tag.start && input.start < end);
      if (field) labeled.add(field);
    }
    for (const field of fields) {
      const type = controlType(field);
      const buttonText = field.attributes.get("value")?.trim();
      const inputButton = field.name === "input" && (type === "image"
        || (type === "button" && buttonText)
        || ((type === "submit" || type === "reset") && (buttonText ?? true)));
      const name = field.attributes.get("name") ?? field.attributes.get("id") ?? field.name;
      assert.ok(labeled.has(field) || inputButton, `Missing label for ${name}`);
    }
  });
}
