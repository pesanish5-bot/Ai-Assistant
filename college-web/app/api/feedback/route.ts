import { asStudent, BadRequest, json, readJson, site, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

export const POST = (request: Request) => asStudent(request, async ({ name }) => {
  const text = words((await readJson(request)).text, 2_000);
  if (!text) throw new BadRequest("Write a few words first.");
  site().db.saveFeedback(name, text);
  return json({ ok: true });
});
