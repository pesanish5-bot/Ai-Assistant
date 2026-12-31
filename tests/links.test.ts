import assert from "node:assert/strict";
import test from "node:test";
import { KnownLinks } from "../core/links.ts";
import { DIRECTIONS, stagesOf } from "../core/paths.ts";

const given = ["Pages: CS50x https://cs50.harvard.edu/x/; Pro Git https://git-scm.com/book/en/v2.", JSON.stringify({ link: "https://unstop.com/internships/web-development-internship-acme-1884673", year: "https://www.nirfindia.org/Rankings/2025/LawRanking.html" })];
const check = (text: string) => { const links = new KnownLinks(given); return [links.right(text), [...links.unknown]]; };

test("a misspelled link becomes the one he was given, with the sentence around it", () => {
  assert.deepEqual(check("See [CS50x](https://cs50.harvard.end/x/), (https://git-scn.com/book/en/v2)."), ["See [CS50x](https://cs50.harvard.edu/x/), (https://git-scm.com/book/en/v2).", []]);
  assert.deepEqual(check("[x](https://unstop.com/internships/web-developement-internship-acme-1884673)")[0], "[x](https://unstop.com/internships/web-development-internship-acme-1884673)");
});

test("the right ones stay as they are, also without www or the last slash, and the front page of a given site", () => {
  for (const text of ["https://cs50.harvard.edu/x", "**https://nirfindia.org/Rankings/2025/LawRanking.html**", "https://git-scm.com/", "no link at all"]) assert.deepEqual(check(text), [text, []]);
});

test("another number or page is not bent into a known one; it is named as from memory", () => {
  for (const [text, host] of [["https://www.nirfindia.org/Rankings/2024/LawRanking.html", "nirfindia.org"], ["https://unstop.com/internships/web-development-internship-acme-1884674", "unstop.com"], ["https://git-scm.com/docs", "git-scm.com"], ["https://react.dev/learn", "react.dev"]]) assert.deepEqual(check(text!), [text, [host]]);
});

test("code is left alone, and a draft does not judge a half written link", () => {
  const code = "Try:\n```js\nfetch('https://api.example.com/v1')\n```";
  assert.deepEqual(check(code), [code, []]);
  const links = new KnownLinks(given);
  assert.equal(links.right("Look: https://cs50.harvard.ed", true), "Look: https://cs50.harvard.ed");
  assert.equal(links.right("https://cs50.harvard.end/x/ and", true), "https://cs50.harvard.edu/x/ and");
});

test("in a stream a link is whole before it is shown, however it was cut", async () => {
  const text = "Which? Start with [CS50x](https://cs50.harvard.end/x/), then https://react.dev/learn.\n```html\n<a href=https://a.example/b>\n```\nThe path";
  for (const size of [1, 2, 3, 7, 400]) {
    const links = new KnownLinks(given), parts: string[] = [];
    for await (const part of links.stream((async function* () { for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size); })())) parts.push(part);
    assert.equal(parts.join(""), text.replace(".end", ".edu"), String(size));
    assert.ok(!parts.some(part => part.includes("harvard.end")));
    assert.deepEqual([...links.unknown], ["react.dev"], String(size));
  }
  let kept = "";
  await assert.rejects(async () => { for await (const part of new KnownLinks([]).stream((async function* () { yield "So h"; throw new Error("timeout"); })())) kept += part; });
  assert.equal(kept, "So h");
});

test("no checked page is ever taken for another checked page", () => {
  const pages = DIRECTIONS.flatMap(name => stagesOf(name).flatMap(({ pages }) => pages));
  const links = new KnownLinks(pages);
  for (const page of pages) assert.equal(links.right(page), page);
  assert.equal(links.unknown.size, 0);
});
