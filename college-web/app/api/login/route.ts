import { samePassword } from "../../../lib/password.ts";
import { BadRequest, foreign, json, logProblem, problem, readJson, sessionCookie, site, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

const TRIES = 10;
const PAUSE = 15 * 60_000;

export async function POST(request: Request) {
  if (foreign(request)) return problem("Open Bakshi's own page to do this.", 403);
  try {
    const body = await readJson(request);
    const { db, failures } = site();
    const name = words(body.name, 40).replace(/\s+/g, " ");
    const key = name.toLowerCase();
    for (const [other, { until }] of failures) if (until < Date.now()) failures.delete(other);
    // Counted before the slow check, so many guesses at once do not slip through.
    const tries = failures.get(key) ?? { count: 0, until: 0 };
    if (tries.count >= TRIES) return problem("Too many wrong tries. Wait 15 minutes, or ask for a new-password link.", 429);
    failures.set(key, { count: tries.count + 1, until: Date.now() + PAUSE });
    const account = db.secretOf(name);
    if (!await samePassword(typeof body.password === "string" ? body.password.slice(0, 200) : "", account?.secret)) return problem("The name or password isn't right.", 401);
    failures.delete(key);
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(db.signIn(account!.id)) });
  } catch (error) {
    if (error instanceof BadRequest) return problem(error.message, error.status);
    logProblem("/api/login", error);
    return problem("Something went wrong on our side. Please try again.", 500);
  }
}
