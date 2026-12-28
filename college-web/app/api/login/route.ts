import { Busy, samePassword } from "../../../lib/password.ts";
import { addressOf, BadRequest, foreign, json, logProblem, problem, readJson, sessionCookie, site, tooMany, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

/** Per name from one network, so a stranger elsewhere cannot lock a student out; and per name, and per network, whatever they try. */
const TRIES = 10;
const TRIES_IN_ALL = 200;
const PAUSE = 15 * 60_000;

export async function POST(request: Request) {
  if (foreign(request)) return problem("Open Bakshi's own page to do this.", 403);
  try {
    const body = await readJson(request);
    const { db, tries } = site();
    const name = words(body.name, 40).replace(/\s+/g, " ");
    const from = addressOf(request);
    const key = `login ${name.toLowerCase()} ${from}`;
    // Counted before the slow check, so many guesses at once do not slip through.
    if (tooMany(key, TRIES, PAUSE) || tooMany(`login ${name.toLowerCase()}`, TRIES_IN_ALL, PAUSE) || tooMany(`login from ${from}`, TRIES_IN_ALL, PAUSE)) return problem("Too many wrong tries. Wait 15 minutes, or ask for a new-password link.", 429);
    const account = db.secretOf(name);
    if (!await samePassword(typeof body.password === "string" ? body.password.slice(0, 200) : "", account?.secret, from)) return problem("The name or password isn't right.", 401);
    tries.delete(key);
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(db.signIn(account!.id)) });
  } catch (error) {
    if (error instanceof BadRequest) return problem(error.message, error.status);
    if (error instanceof Busy) return problem("Many people are signing in right now. Try again in a few seconds.", 503);
    logProblem("/api/login", error);
    return problem("Something went wrong on our side. Please try again.", 500);
  }
}
