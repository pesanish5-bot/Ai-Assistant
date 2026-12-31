export const OPENING_KINDS = ["internships", "hackathons"] as const;
export type OpeningKind = typeof OPENING_KINDS[number];
export interface OpeningQuestion { kind: OpeningKind; about: string }
export interface Opening { id: number; title: string; by: string; where: string; lastDay: string; pay: string; skills: string[]; link: string }

const text = (value: unknown, limit = 100) => typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}[\]()<>`*]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, limit) : "";
const record = (value: unknown) => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
const list = (value: unknown) => Array.isArray(value) ? value as unknown[] : [];

/** Whether a title is about one of these words; the search of the site is loose ("law" brings HR). */
export const fits = (title: string, about: readonly string[]): boolean => about.some(word => new RegExp(`(?<![\\p{L}\\d])${word.replace(/[^\p{L}\d ]/gu, "\\$&")}${word.length < 4 ? "(?![\\p{L}\\d])" : ""}`, "iu").test(title));

/** The public list of Unstop, which its robots.txt opens to programs. Only a field is sent, nothing about the user. */
export class Openings {
  private readonly get: typeof fetch;
  private readonly now: () => Date;
  constructor(options: { fetch?: typeof fetch; now?: () => Date } = {}) { this.get = options.fetch ?? fetch; this.now = options.now ?? (() => new Date()); }

  async find({ kind, about }: OpeningQuestion): Promise<Opening[]> {
    const url = `https://unstop.com/api/public/opportunity/search-result?opportunity=${kind}&per_page=30&oppstatus=open${about ? `&searchTerm=${encodeURIComponent(about)}` : ""}`;
    const answer = await this.get(url, { headers: { accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (!answer.ok) throw new Error("The list of openings did not answer.");
    const today = this.now().toLocaleDateString("en-CA");
    return list(record(record(await answer.json()).data).data).flatMap(raw => {
      const item = record(raw), job = record(item.jobDetail);
      const id = Number(item.id), title = text(item.title), link = typeof item.seo_url === "string" ? item.seo_url : "";
      const lastDay = text(record(item.regnRequirements).end_regn_dt ?? item.end_date).slice(0, 10);
      if (!id || !title || !/^https:\/\/unstop\.com\/[\w/%.-]+$/.test(link) || !(lastDay > today)) return [];
      const [low, high] = [job.min_salary, job.max_salary].map(Number);
      const pay = kind === "hackathons" ? "" : job.paid_unpaid === "unpaid" ? "unpaid" : job.paid_unpaid !== "paid" ? "pay not stated" : high ? `${low && low !== high ? `${low} to ` : ""}${high} rupees ${text(job.pay_in) || "in all"}` : "paid, amount not stated";
      const where = [job.type === "wfh" || item.region === "online" ? "from home" : "", ...list(job.locations).slice(0, 2).map(place => text(place, 40))].filter(Boolean).join(", ") || text(item.region) || "not stated";
      return [{ id, title, by: text(record(item.organisation).name), where, lastDay, pay, skills: list(item.required_skills).slice(0, 5).map(skill => text(record(skill).skill_name, 40)), link }];
    });
  }
}
