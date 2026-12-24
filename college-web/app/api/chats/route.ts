import { limits } from "../../../lib/config.ts";
import { asStudent, json, site } from "../../../lib/site.ts";

export const runtime = "nodejs";

export const GET = (request: Request) => asStudent(request, ({ id }) => {
  const { messages, searches, pdfs, scans } = limits();
  return json({ chats: site().db.chats(id), left: site().db.leftToday(id), most: { messages, searches, pdfs, scans } });
});
