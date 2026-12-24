import { classList, deskOf } from "../../../lib/desk.ts";
import { asStudent, BadRequest, json, words } from "../../../lib/site.ts";

export const runtime = "nodejs";
export const maxDuration = 300;

export const GET = (request: Request) => asStudent(request, async ({ id }) => json({ ...await deskOf(id).list(), shared: await classList() }));

/** The file itself is the body; its name comes beside it. */
export const POST = (request: Request) => asStudent(request, async ({ id }) => {
  const name = words(new URL(request.url).searchParams.get("name"), 200);
  if (!name || !request.body) throw new BadRequest("Choose a file first.");
  const desk = deskOf(id);
  await desk.add(name, request.body);
  return json({ ...await desk.list(), shared: await classList() });
});
