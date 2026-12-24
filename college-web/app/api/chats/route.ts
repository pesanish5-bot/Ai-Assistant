import { asStudent, json, site } from "../../../lib/site.ts";

export const runtime = "nodejs";

export const GET = (request: Request) => asStudent(request, ({ id }) => json({ chats: site().db.chats(id), left: site().db.leftToday(id) }));
