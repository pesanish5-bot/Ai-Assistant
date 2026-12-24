import { ai } from "../../../lib/model.ts";
import { asStudent, BadRequest, json, problem, readJson, site, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

const overview = () => ({ ...site().db.overview(), free: ai()?.free === true });

/** For the owner only. Shows how much is used, never a chat, a file name or a PDF. */
export const GET = (request: Request) => asStudent(request, ({ owner }) => owner ? json(overview()) : problem("Not found.", 404));

export const POST = (request: Request) => asStudent(request, async ({ owner }) => {
  if (!owner) return problem("Not found.", 404);
  const { db } = site();
  const body = await readJson(request);
  const student = words(body.student, 40);
  const known = db.overview().students.find(({ id }) => id === student);
  switch (body.action) {
    case "invite": return json({ code: db.invite(words(body.note, 60)) });
    case "password": if (known) return json({ code: db.invite("New password", known.id) }); break;
    case "student": if (known && db.switchStudent(known.id, body.off === true)) return json(overview()); break;
    case "site": db.switchSite(body.off === true); return json(overview());
  }
  throw new BadRequest("That didn't work. Reload the page and try again.");
});
