import { asStudent, BadRequest, json, problem, readJson, site, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

/** For the owner only. Shows how much is used, never a chat, a file name or a PDF. */
export const GET = (request: Request) => asStudent(request, ({ owner }) => owner ? json(site().db.overview()) : problem("Not found.", 404));

export const POST = (request: Request) => asStudent(request, async ({ owner }) => {
  if (!owner) return problem("Not found.", 404);
  const { db } = site();
  const body = await readJson(request);
  const student = words(body.student, 40);
  const known = db.overview().students.find(({ id }) => id === student);
  switch (body.action) {
    case "invite": return json({ code: db.invite(words(body.note, 60)) });
    case "password": if (known) return json({ code: db.invite("New password", known.id) }); break;
    case "student": if (known && db.switchStudent(known.id, body.off === true)) return json(db.overview()); break;
    case "site": db.switchSite(body.off === true); return json(db.overview());
  }
  throw new BadRequest("That didn't work. Reload the page and try again.");
});
