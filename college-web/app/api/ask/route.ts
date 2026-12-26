import { ring } from "../../../lib/alerts.ts";
import { contactOf } from "../../../lib/contact.ts";
import { BadRequest, foreign, json, logProblem, problem, readJson, site, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

/** A college shares one address, so this is far more than one person needs. */
const PER_HOUR = 20;

/** Someone without an account asks for an invite. Nothing here tells whether a contact is already known. */
export async function POST(request: Request) {
  if (foreign(request)) return problem("Open Bakshi's own page to do this.", 403);
  try {
    const body = await readJson(request, 8 * 1024);
    // A field people cannot see: only programs fill it in.
    if (words(body.website, 10)) return json({ ok: true });
    const name = words(body.name, 40).replace(/\s+/g, " ");
    if (name.length < 2) return problem("Write your name.", 400);
    const contact = contactOf(words(body.contact, 254));
    if (!contact) return problem("Check your WhatsApp number or email. A number from outside India starts with + and the country code.", 400);
    if (body.adult !== true) return problem("This test is only for people who are 18 or older.", 400);
    if (body.agree !== true) return problem("Tick that Bakshi may keep your details, so we can write to you.", 400);
    const { db, asks } = site();
    // The proxy in front (Caddy) puts the real address last. It is only counted here and never saved.
    const from = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
    for (const [other, { until }] of asks) if (until < Date.now()) asks.delete(other);
    const sent = asks.get(from) ?? { count: 0, until: Date.now() + 3_600_000 };
    if (sent.count >= PER_HOUR) return problem("Too many requests from this network. Try again in an hour.", 429);
    asks.set(from, { ...sent, count: sent.count + 1 });
    const kept = db.ask({ name, contact, study: words(body.study, 120), heard: words(body.heard, 80) });
    if (!kept) return problem("The list is full right now. Please try again in a few days.", 429);
    // Not waited for, so the answer takes as long for a contact that is known.
    if (kept.fresh) void ring(request.headers.get("host") ?? "localhost");
    return json({ ok: true });
  } catch (error) {
    if (error instanceof BadRequest) return problem(error.message, error.status);
    logProblem("/api/ask", error);
    return problem("Something went wrong on our side. Please try again.", 500);
  }
}
