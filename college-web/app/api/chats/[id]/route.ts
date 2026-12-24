import { asStudent, json, problem, site } from "../../../../lib/site.ts";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) => asStudent(request, async student => {
  const messages = site().db.messages(student.id, (await params).id);
  return messages ? json({ messages }) : problem("This chat isn't here any more.", 404);
});

export const DELETE = (request: Request, { params }: Context) => asStudent(request, async student =>
  site().db.deleteChat(student.id, (await params).id) ? json({ ok: true }) : problem("This chat isn't here any more.", 404));
