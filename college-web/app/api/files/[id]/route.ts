import { deskOf } from "../../../../lib/desk.ts";
import { asStudent, json, problem } from "../../../../lib/site.ts";

export const runtime = "nodejs";

export const DELETE = (request: Request, { params }: { params: Promise<{ id: string }> }) => asStudent(request, async student =>
  await deskOf(student.id).removeFile((await params).id) ? json({ ok: true }) : problem("This file isn't here any more.", 404));
