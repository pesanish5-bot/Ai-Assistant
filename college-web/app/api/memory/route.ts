import { deskOf } from "../../../lib/desk.ts";
import { NotSaved } from "../../../lib/memory.ts";
import { asStudent, json, problem, readJson, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

/** Everything Bakshi remembers about this student, and the plan made from it. */
export const GET = (request: Request) => asStudent(request, ({ id }) => json(deskOf(id).memory.view()));

/** One change by hand. */
export const POST = (request: Request) => asStudent(request, async ({ id }) => {
  // Before the body is read: an account deleted meanwhile gets no new folder.
  const { memory } = deskOf(id);
  const body = await readJson(request);
  const field = (name: string, most = 80) => words(body[name], most).replace(/\s+/g, " ");
  try { memory.set({ kind: field("kind"), subject: field("subject"), exam: field("exam"), topic: field("topic"), date: field("date"), value: field("value", 300), mark: field("mark"), was: field("was", 300) }); }
  catch (error) { if (error instanceof NotSaved) return problem(error.message, 400); throw error; }
  return json(memory.view());
});

/** Forgets all of it. Chats, files and PDFs stay. */
export const DELETE = (request: Request) => asStudent(request, ({ id }) => { const { memory } = deskOf(id); memory.clear(); return json(memory.view()); });
