import path from "node:path";

function amount(name: string, fallback: number): number {
  const text = process.env[name]?.trim();
  if (!text) return fallback;
  const value = Number(text);
  // A typing mistake must close the tap, never open it.
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

export const dataDir = () => process.env.COLLEGE_DATA_DIR?.trim() || path.join(process.cwd(), "data");
export const dollars = (value: number) => Math.round(value * 1e6);

/** Money is counted in millionths of a dollar. Read each time, so a changed setting needs only a restart. */
export const limits = () => ({
  site: dollars(amount("SITE_BUDGET_DOLLARS", 5)),
  day: dollars(amount("STUDENT_DAY_DOLLARS", 0.4)),
  messages: amount("STUDENT_MESSAGES", 40),
  searches: amount("STUDENT_SEARCHES", 8),
  pdfs: amount("STUDENT_PDFS", 3),
  scans: amount("STUDENT_SCANS", 60),
});
export type Counted = "messages" | "searches" | "pdfs" | "scans";
