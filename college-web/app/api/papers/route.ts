import { PAPER_KINDS, type PaperKind } from "../../../../core/studyPapers.ts";
import { configured } from "../../../lib/claude.ts";
import { deskOf } from "../../../lib/desk.ts";
import { asStudent, BadRequest, json, problem, readJson, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

export const GET = (request: Request) => asStudent(request, ({ id }) => json(deskOf(id).view()));

export const POST = (request: Request) => asStudent(request, async ({ id }) => {
  const body = await readJson(request);
  const kind = PAPER_KINDS.find(entry => entry === body.kind) as PaperKind | undefined;
  const subject = words(body.subject, 60);
  if (!kind || !subject) throw new BadRequest("Choose what to make and write the subject.");
  if (!configured()) return problem("Bakshi isn't connected yet. Please tell the person who invited you.", 503);
  const desk = deskOf(id);
  const wanted = Array.isArray(body.files) ? body.files : [];
  // Only names from the student's own list are used.
  const files = (await desk.list()).files.filter(file => wanted.includes(file.id)).map(({ name }) => name);
  const count = Number(body.count);
  const error = desk.make({ kind, subject, files, topics: words(body.topics, 400).split(/[,\n;]/).map(topic => topic.trim()).filter(Boolean).slice(0, 12),
    justAdded: false, separate: false, count: Number.isInteger(count) && count > 0 ? Math.min(count, 40) : 0, wishes: words(body.wishes, 500) });
  return error ? problem(error, 409) : json(desk.view());
});

/** Stops what is being made now and everything waiting. */
export const DELETE = (request: Request) => asStudent(request, ({ id }) => { deskOf(id).papers.stop(); return json({ ok: true }); });
