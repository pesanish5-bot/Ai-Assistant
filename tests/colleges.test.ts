import assert from "node:assert/strict";
import { test } from "node:test";
import { Colleges, readMedianPay, readRanking } from "../core/colleges.ts";

const row = (id: string, name: string, city: string, state: string, rank: number) => `<tr><td>${id}</td><td>${name}<div><a href="https://www.nirfindia.org/nirfpdfcdn/2025/pdf/Law/${id}.pdf">x</a><table><tbody><tr><td>95.70</td><td>90.74</td></tr></tbody></table></div></td><td>${city}</td><td>${state}</td><td>8${rank}.72</td><td>${rank}</td></tr>`;
const PAGE = `<table><tbody>${row("IR-L-1", "River Law School", "Pune", "Maharashtra", 1)}${row("IR-L-2", "Hill Institute of Law &amp; Justice", "Shimla", "Himachal Pradesh", 2)}</tbody></table><table><tr><td>IR-L-1</td><td>River Law School</td><td>Pune</td><td>Maharashtra</td><td>61.90</td><td>5</td></tr></table><script>1</script>`;

test("the ranking is read whole, the last row too, and each college once", () => {
  assert.deepEqual(readRanking(PAGE).map(({ name, city, rank }) => [name, city, rank]), [["River Law School", "Pune", "1"], ["Hill Institute of Law & Justice", "Shimla", "2"]]);
  assert.deepEqual(readRanking("Website Under Maintenance"), []);
});

test("a median pay needs its year in the same line; money spent by the college is not pay", () => {
  assert.deepEqual(readMedianPay([
    "UG [4 Years Program(s)]: Placement & higher studies for previous 3 years",
    "2018-19  488  414  2019-20  0  2021-22  388  1700000(Seventeen  78",
    "  639  496  1663440(Sixteen Lakh 96",
    "2020-21  877  929  2021-22  0  2023-24  714  0(Zero)",
    "Ph.D Student Details",
    "Library 2023-24  1660000 (Sixteen Lakhs",
  ].join("\n")), [{ degree: "UG 4 Years", graduated: "2021-22", rupeesAYear: 1_700_000 }]);
});

test("the newest list that exists is used, only its name leaves the PC, and an unknown college is said to be unknown", async () => {
  const asked: string[] = [];
  const colleges = new Colleges({ now: () => new Date("2027-02-01T10:00:00Z"), fetch: (async (url: string) => {
    asked.push(url);
    return url.endsWith(".pdf") ? new Response("", { status: 500 }) : new Response(url.includes("/2025/") ? PAGE : "Website Under Maintenance");
  }) as unknown as typeof fetch });
  const found = await colleges.find({ field: "law", state: "", names: ["River Law School", "Moon University"] }) as { source: string; notListed: string[]; colleges: Array<{ medianPay: unknown }> };
  assert.match(found.source, /NIRF 2025/);
  assert.deepEqual(found.notListed, ["Moon University"]);
  assert.match(String(found.colleges[0]!.medianPay), /name no amount/);
  assert.deepEqual(asked.map(url => url.replace("https://www.nirfindia.org", "")), ["/Rankings/2027/LawRanking.html", "/Rankings/2026/LawRanking.html", "/Rankings/2025/LawRanking.html", "/nirfpdfcdn/2025/pdf/Law/IR-L-1.pdf"]);
  const hills = await colleges.find({ field: "law", state: "Himachal Pradesh", names: [] }) as { colleges: Array<{ name: string }> };
  assert.deepEqual(hills.colleges.map(({ name }) => name), ["Hill Institute of Law & Justice"]);
  assert.equal(asked.length, 4, "the list is asked for once a day");
});
