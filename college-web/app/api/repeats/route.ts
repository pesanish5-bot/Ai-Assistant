import { deskOf } from "../../../lib/desk.ts";
import { asStudent, json } from "../../../lib/site.ts";

export const runtime = "nodejs";

export const GET = (request: Request) => asStudent(request, async ({ id }) => json({ subjects: await deskOf(id).repeats() }));
