import { dataDir } from "./config.ts";
import { Db, LimitReached, type Student } from "./db.ts";
import type { Desk } from "./desk.ts";
import type { StudyFiles } from "../../core/studyFiles.ts";

interface Site { folder: string; db: Db; desks: Map<string, Desk>; tries: Map<string, { count: number; until: number }>; answering: Map<string, number>; shelf?: { made: number; files: StudyFiles } }
const KEY = Symbol.for("bakshi.college.site");
const shared = globalThis as { [KEY]?: Site };

/** One for the whole process: Next loads each route apart, and a second copy would not know what the first is making. */
export function site(): Site {
  const folder = dataDir();
  if (shared[KEY]?.folder !== folder) shared[KEY] = { folder, db: new Db(folder), desks: new Map(), tries: new Map(), answering: new Map() };
  return shared[KEY]!;
}

/** Counts one more try and says whether there were already `most` of them within `during`. Only in memory. */
export function tooMany(key: string, most: number, during: number): boolean {
  const { tries } = site();
  const now = Date.now();
  if (tries.size > 10_000) for (const [other, { until }] of tries) if (until < now) tries.delete(other);
  const kept = tries.get(key);
  const mine = kept && kept.until > now ? kept : { count: 0, until: now + during };
  if (mine.count >= most) return true;
  mine.count++;
  tries.set(key, mine);
  return false;
}
/** The proxy in front (Caddy) puts the real address last. It is only counted here and never saved. */
export const addressOf = (request: Request) => request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";

const COOKIE = "bakshi_college";
export function sessionCookie(code: string, seconds = 30 * 86_400): string {
  return `${COOKIE}=${code}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}
export const sessionCode = (headers: Headers) => new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{32})(?:;|$)`).exec(headers.get("cookie") ?? "")?.[1];

export function signedIn(headers: Headers): Student & { off: boolean } | undefined {
  const code = sessionCode(headers);
  return code ? site().db.bySession(code) : undefined;
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
export const problem = (error: string, status: number) => json({ error }, status);

/** A page of another site must not act with this student's cookie. */
export function foreign(request: Request): boolean {
  const from = request.headers.get("sec-fetch-site");
  if (from) return from !== "same-origin";
  const origin = request.headers.get("origin");
  return !origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host");
}

/** The only way into a private route: the student comes from the session, never from what the request says. */
export async function asStudent(request: Request, work: (student: Student) => Promise<Response> | Response): Promise<Response> {
  if (request.method !== "GET" && foreign(request)) return problem("Open Bakshi's own page to do this.", 403);
  const student = signedIn(request.headers);
  if (!student) return problem("Please sign in again.", 401);
  if (!student.owner && (student.off || site().db.off)) return problem("Bakshi is taking a break. Please try again later.", 403);
  // Far more than the pages ever ask for; it stops a program that uses someone's account.
  if (tooMany(`calls ${student.id}`, 300, 60_000)) return problem("That was a lot at once. Wait a minute and try again.", 429);
  try { return await work(student); }
  catch (error) {
    if (error instanceof LimitReached) return problem(error.message, 429);
    if (error instanceof BadRequest) return problem(error.message, error.status);
    logProblem(new URL(request.url).pathname, error);
    return problem("Something went wrong on our side. Please try again.", 500);
  }
}

/** Where and what kind, never a student's name, file or words. */
export function logProblem(where: string, error: unknown): void {
  const { name, code } = error as { name?: string; code?: unknown };
  const place = where.replace(/[a-f0-9]{8,}/g, "…");
  const what = [name ?? typeof error, ...(typeof code === "string" || typeof code === "number" ? [code] : [])].join(" ");
  console.error(JSON.stringify({ at: new Date().toISOString(), place, what }));
  try { site().db.saveProblem(place, what); } catch { /* The disk itself may be the problem; the line above is kept by the server. */ }
}

export class BadRequest extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

/** Reads at most `most` bytes, whatever the sender says about the size. */
export async function readJson(request: Request, most = 64 * 1024): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase() !== "application/json") throw new BadRequest("Send JSON.", 415);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > most) throw new BadRequest("This is too big to send.", 413);
    chunks.push(chunk);
  }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new BadRequest("This could not be read."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequest("This could not be read.");
  return value as Record<string, unknown>;
}

export function words(value: unknown, most: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, most) : "";
}
