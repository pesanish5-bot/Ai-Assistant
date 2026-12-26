import { alertKey, pushAddress, ring } from "../../../lib/alerts.ts";
import { contactOf } from "../../../lib/contact.ts";
import { ai } from "../../../lib/model.ts";
import { asStudent, BadRequest, json, problem, readJson, site, words } from "../../../lib/site.ts";

export const runtime = "nodejs";

const overview = () => ({ ...site().db.overview(), free: ai()?.free === true, alertKey: alertKey() });

/** For the owner only. Shows how much is used, never a chat, a file name or a PDF. */
export const GET = (request: Request) => asStudent(request, ({ owner }) => owner ? json(overview()) : problem("Not found.", 404));

export const POST = (request: Request) => asStudent(request, async ({ owner }) => {
  if (!owner) return problem("Not found.", 404);
  const { db } = site();
  const body = await readJson(request);
  const student = words(body.student, 40);
  const known = db.overview().students.find(({ id }) => id === student);
  switch (body.action) {
    case "invite": {
      const typed = words(body.contact, 254);
      const contact = typed && contactOf(typed);
      if (contact === undefined) throw new BadRequest("Check the WhatsApp number or email, or leave it empty.");
      const id = typeof body.ask === "number" ? body.ask : db.ask({ name: words(body.name, 40) || "Friend", contact })?.id;
      const code = id === undefined ? undefined : db.inviteAsk(id);
      if (code) return json({ code, ...overview() });
      break;
    }
    case "alert": {
      const address = pushAddress(body.address);
      if (!address) throw new BadRequest("Alerts from this browser are not supported. Try Chrome or Edge.");
      if (body.off === true) db.dropAlert(address);
      else { db.addAlert(address); void ring(request.headers.get("host") ?? "localhost", [address]); }
      return json(overview());
    }
    case "refuse": if (typeof body.ask === "number") { db.dropAsk(body.ask); return json(overview()); } break;
    case "password": if (known) return json({ code: db.invite("New password", known.id) }); break;
    case "student": if (known && db.switchStudent(known.id, body.off === true)) return json(overview()); break;
    case "site": db.switchSite(body.off === true); return json(overview());
  }
  throw new BadRequest("That didn't work. Reload the page and try again.");
});
