import { Busy, hashPassword } from "../../../lib/password.ts";
import { addressOf, BadRequest, foreign, json, logProblem, problem, readJson, sessionCookie, signedIn, site, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

const NAME = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} ._-]{1,29}$/u;

/** With only a code: what this link is for. With a name and a password: the account. */
export async function POST(request: Request) {
  if (foreign(request)) return problem("Open Bakshi's own page to do this.", 403);
  try {
    const body = await readJson(request);
    const { db } = site();
    const code = words(body.code, 200);
    const invite = db.inviteFor(code) ?? (!db.hasOwner && process.env.OWNER_CODE && code === process.env.OWNER_CODE.trim() ? {} : undefined);
    if (body.password === undefined) {
      // Most who come back open their old invite again: that must lead them in, not to the person who invited them.
      return json(invite ?? { closed: true, inside: !!signedIn(request.headers) });
    }
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 10 || password.length > 200) return problem("Choose a password with at least 10 characters. Three or four words are fine.", 400);
    // Before the slow password work: without a real link nobody may keep the server busy.
    if (!invite) return problem("This link was already used or is too old. Ask for a new one.", 404);
    const known = invite.name;
    const name = known ?? words(body.name, 40).replace(/\s+/g, " ");
    if (!NAME.test(name)) return problem("Choose a name of 2 to 30 letters or numbers.", 400);
    if (!known && body.adult !== true) return problem("This test is only for people who are 18 or older.", 400);
    const student = db.join(code, name, await hashPassword(password, addressOf(request)), process.env.OWNER_CODE?.trim());
    if (student === "code") return problem("This link was already used or is too old. Ask for a new one.", 404);
    if (student === "name") return problem("That name is taken. Choose another one.", 409);
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(db.signIn(student.id)) });
  } catch (error) {
    if (error instanceof BadRequest) return problem(error.message, error.status);
    if (error instanceof Busy) return problem("Many people are signing in right now. Try again in a few seconds.", 503);
    logProblem("/api/join", error);
    return problem("Something went wrong on our side. Please try again.", 500);
  }
}
