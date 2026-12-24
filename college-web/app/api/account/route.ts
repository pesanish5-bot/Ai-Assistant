import { deskOf } from "../../../lib/desk.ts";
import { asStudent, json, problem, sessionCookie, site } from "../../../lib/site.ts";

export const runtime = "nodejs";

/** Deletes the account with every chat, file and PDF. */
export const DELETE = (request: Request) => asStudent(request, async ({ id, owner }) => {
  if (owner) return problem("The owner's account can't be deleted here.", 400);
  const { db, desks } = site();
  await deskOf(id).close();
  db.deleteStudent(id);
  desks.delete(id);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
});
