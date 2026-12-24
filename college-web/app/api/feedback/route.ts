import { asStudent, BadRequest, json, readJson, site, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

export const POST = (request: Request) => asStudent(request, async ({ name }) => {
  const body = await readJson(request);
  const text = words(body.text, 2_000);
  const kind = ["idea", "join"].find(entry => entry === body.kind) ?? "feedback";
  if (!text) throw new BadRequest("Write a few words first.");
  site().db.saveFeedback(name, kind, text, words(body.contact, 120));
  return json({ ok: true });
});
