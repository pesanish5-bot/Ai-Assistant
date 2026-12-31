import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readStudyFile } from "./integrations/studyReader.ts";

/** The lists of NIRF, the ranking of India's Ministry of Education. */
const LISTS = { overall: "Overall", university: "University", college: "College", engineering: "Engineering", management: "Management", pharmacy: "Pharmacy", medical: "Medical", dental: "Dental", law: "Law", architecture: "Architecture", agriculture: "Agriculture" } as const;
export type CollegeField = keyof typeof LISTS;
export const COLLEGE_FIELDS = Object.keys(LISTS) as CollegeField[];
export interface CollegeQuestion { field: CollegeField; state: string; names: string[] }
interface College { name: string; city: string; state: string; score: string; rank: string; file?: string }
export interface MedianPay { degree: string; graduated: string; rupeesAYear: number }

const HOST = "https://www.nirfindia.org";
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;/g, "'").replace(/&\w+;/g, " ").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, 160);

export function readRanking(html: string): College[] {
  const seen = new Set<string>();
  return html.split(/<tr>\s*<td>\s*(?=IR-)/i).slice(1).flatMap(row => {
    // Tables with single scores follow the ranking on some pages; the first row of a college is the one.
    const id = /^[\w-]+/.exec(row)![0];
    if (seen.has(id)) return [];
    seen.add(id);
    const name = plain(/^[^<]*<\/td>\s*<td[^>]*>([^<]*)/i.exec(row)?.[1] ?? "");
    const cells = [...row.slice(row.indexOf("</table>") + 1).split(/<\/tr>/i)[0]!.matchAll(/<td[^>]*>([^<]*)<\/td>/gi)].map(([, text]) => plain(text!));
    const [city, state, score, rank] = cells.slice(-4);
    const file = new RegExp(`${HOST.replace(/\W/g, "\\$&")}/[\\w/.-]+\\.pdf`).exec(row)?.[0];
    return name && rank && /^\d/.test(rank) ? [{ name, city: city!, state: state!, score: score!, rank, ...(file ? { file } : {}) }] : [];
  });
}

/** Only a salary that stands in one line with its year; a broken line is left out, never guessed. */
export function readMedianPay(text: string): MedianPay[] {
  let degree = "";
  return text.split("\n").flatMap(line => {
    const heading = /((?:UG|PG)[^:]{0,40}?)\s*:\s*Placement/i.exec(line);
    if (heading) degree = plain(heading[1]!.replace(/[[\]]|Program\(s\)/g, " "));
    else if (/Ph\.?\s?D|Financial Resources/i.test(line)) degree = "";
    const pay = /^(.*?\D)(\d{5,7})\s*\(/.exec(line), year = pay && [...pay[1]!.matchAll(/20\d\d-\d\d/g)].at(-1)?.[0], amount = Number(pay?.[2]);
    return degree && year && amount >= 50_000 ? [{ degree, graduated: year, rupeesAYear: amount }] : [];
  });
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(word => !["of", "the", "and", "for", "at"].includes(word)) ?? [];

/** Public pages of one official site; only the name of a list is asked for, nothing about the user. */
export class Colleges {
  private readonly lists = new Map<string, { at: number; year: number; url: string; colleges: College[] }>();
  private readonly get: typeof fetch;
  private readonly now: () => Date;
  constructor(options: { fetch?: typeof fetch; now?: () => Date } = {}) { this.get = options.fetch ?? fetch; this.now = options.now ?? (() => new Date()); }

  async find({ field, state, names }: CollegeQuestion): Promise<unknown> {
    const list = await this.list(field);
    const place = words(state).join(" ");
    const there = list.colleges.filter(college => words(college.state).join(" ").includes(place));
    const base = { source: `NIRF ${list.year}, Ministry of Education, India`, link: list.url, checkedOn: this.now().toISOString().slice(0, 10), listed: list.colleges.length };
    if (!names.length) return { ...base, colleges: there.slice(0, 10).map(({ file: _, ...college }) => college), note: there.length ? "Median pay is there too, but only when you ask with names." : "None from this state is in this list." };
    const notListed: string[] = [];
    const wanted = new Set(names.flatMap(name => {
      const asked = words(name), found = asked.length ? there.filter(college => { const has = words(`${college.name} ${college.city}`); return asked.every(word => has.includes(word)); }).slice(0, 3) : [];
      if (!found.length) notListed.push(name);
      return found;
    }));
    const colleges = await Promise.all([...wanted].slice(0, 4).map(async ({ file, ...college }) => {
      const pay = file ? await this.pay(file).catch(() => undefined) : undefined;
      return { ...college, ...(pay?.length ? { medianPay: pay, ownNumbers: file } : { medianPay: "could not be read; name no amount" }) };
    }));
    return { ...base, colleges, ...(notListed.length ? { notListed, note: "Not in this list says nothing bad: many colleges are not ranked or did not take part." } : {}) };
  }

  private async list(field: CollegeField) {
    const known = this.lists.get(field);
    if (known && this.now().getTime() - known.at < 86_400_000) return known;
    // The list of a year comes out in autumn; before that its page is empty.
    const current = this.now().getFullYear();
    for (const year of [current, current - 1, current - 2]) {
      const url = `${HOST}/Rankings/${year}/${LISTS[field]}Ranking.html`;
      const colleges = readRanking((await this.bytes(url, "text/html")).toString("utf8"));
      if (!colleges.length) continue;
      const list = { at: this.now().getTime(), year, url, colleges };
      this.lists.set(field, list);
      return list;
    }
    throw new Error("The official ranking page could not be read now.");
  }

  private async pay(url: string): Promise<MedianPay[]> {
    const file = path.join(tmpdir(), `bakshi-college-${randomUUID()}.pdf`);
    try {
      await writeFile(file, await this.bytes(url, "application/pdf"));
      return readMedianPay((await readStudyFile(file)).map(({ text }) => text).join("\n"));
    } finally { await rm(file, { force: true }); }
  }

  private async bytes(url: string, accept: string): Promise<Buffer> {
    const answer = await this.get(url, { headers: { accept, "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (answer.status === 404) return Buffer.alloc(0);
    if (!answer.ok) throw new Error("The official ranking page did not answer.");
    const body = Buffer.from(await answer.arrayBuffer());
    if (body.length > 5_000_000) throw new Error("The official ranking page is too big.");
    return body;
  }
}
