import { deskOf } from "../../../../lib/desk.ts";
import { asStudent, json, problem } from "../../../../lib/site.ts";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) => asStudent(request, async student => {
  const file = deskOf(student.id).papers.file((await params).id);
  if (!file) return problem("This PDF isn't here any more.", 404);
  const way = new URL(request.url).searchParams.has("download") ? "attachment" : "inline";
  return new Response(new Uint8Array(file.pdf), { headers: { "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": `${way}; filename="Bakshi.pdf"; filename*=UTF-8''${encodeURIComponent(file.name)}` } });
});

export const DELETE = (request: Request, { params }: Context) => asStudent(request, async student =>
  deskOf(student.id).papers.remove((await params).id) ? json({ ok: true }) : problem("This PDF isn't here any more.", 404));
