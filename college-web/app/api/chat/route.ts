import { cleanPhoto } from "../../../../student-web/lib/photo-clean.ts";
import { ModelProviderError } from "../../../../core/llm.ts";
import { withoutClaims } from "../../../../core/remember.ts";
import { mistake } from "../../../lib/check.ts";
import { plainMath, squares } from "../../../../core/plainMath.ts";
import { asksForQuestion, asksWhatMatters, fairOverview, fairPlan, fairTable, NEXT_ONE, QUESTION_ONLY, saysNext, startsPlan, rushed, unclear, unfinishedOverview } from "../../../../core/studyLesson.ts";
import { LimitReached } from "../../../lib/db.ts";
import { classList, deskOf } from "../../../lib/desk.ts";
import { ONE_AT_A_TIME, shown, split } from "../../../lib/memory.ts";
import { ai, askModel, picture } from "../../../lib/model.ts";
import { asStudent, BadRequest, logProblem, problem, readJson, site, words } from "../../../lib/site.ts";
import { recent, teacher } from "../../../lib/teacher.ts";
import { linkIn, readPage } from "../../../lib/web.ts";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_QUESTION = 8_000;
const MAX_BODY = 3 * 1024 * 1024;
/** Answers being written for one student at once: two open tabs are fine, forty questions in one second would take everybody's turn. */
const AT_ONCE = 2;

function photoFrom(value: unknown): Buffer | undefined {
  if (value === undefined) return undefined;
  const jpeg = typeof value === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? cleanPhoto("image/jpeg", Buffer.from(value, "base64")) : undefined;
  if (!jpeg) throw new BadRequest("This photo could not be read. Take it again or choose another one.");
  return jpeg;
}

/** Answers line by line as JSON: {text} while it is written, {again} when it starts anew because something in it was wrong, then {done} or {error}. The answer is saved even when the page is closed meanwhile. */
export const POST = (request: Request) => asStudent(request, async ({ id: student }) => {
  const body = await readJson(request, MAX_BODY);
  const question = words(body.text, MAX_QUESTION + 1);
  const photo = photoFrom(body.photo);
  if (!question && !photo) throw new BadRequest("Write a question first.");
  if (question.length > MAX_QUESTION) throw new BadRequest("This message is too long. Add long texts as a file.");
  const { db } = site();
  const chat = typeof body.chat === "string" ? body.chat : undefined;
  const before = chat ? db.messages(student, chat) : [];
  if (!before) return problem("This chat isn't here any more.", 404);
  const desk = deskOf(student);
  // A yes or no to one of the two warnings, or "forget the rule about …": no model, and it takes no question from the day.
  let sure = photo || !chat ? undefined : desk.askTwice.hear(chat, question);
  if (!sure && !photo) {
    const losses = desk.memory.forgetting(question);
    if (losses.length) sure = desk.askTwice.start(chat, losses);
  }
  if (sure) {
    const saved = db.saveTurn(student, chat, question, sure, []);
    desk.askTwice.named(saved);
    return new Response(`${JSON.stringify({ done: { chat: saved, text: sure, sources: [], left: db.leftToday(student) } })}\n`, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" } });
  }
  const facts = ai();
  if (!facts) return problem("Bakshi isn't connected yet. Please tell the person who invited you.", 503);

  const search = facts.search && body.search === true;
  const [{ files }, shared, sheets, pages] = await Promise.all([desk.list(), classList(), desk.lesson(question, before.slice(-8).reverse().map(({ text }) => text)), desk.pagesAbout(question.length < 60 ? `${before.at(-2)?.text ?? ""} ${question}` : question)]);
  const { answering } = site();
  if ((answering.get(student) ?? 0) >= AT_ONCE) return problem("Bakshi is still writing your last answers. Send this one when they are finished.", 429);
  db.take(student, "messages");
  if (search) {
    try { db.take(student, "searches"); } catch (error) { db.giveBack(student, "messages"); throw error; }
  }
  const today = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full" }).format(new Date());
  const asked = question || "Solve or explain what is on this photo.";
  const link = linkIn(question);
  let text = [asked, pages && `<pages>\n${pages.replace(/<\/(?:pages|sheets|papers)>/g, "")}\n</pages>`, sheets].filter(Boolean).join("\n\n");

  // Read before the answer: what the student changes or clears meanwhile is not undone by it.
  const { memory } = desk;
  const asking = Date.now();
  const earlier = chat ? db.lastSaid(student, chat, memory.changed) : "";

  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    async start(controller) {
      answering.set(student, (answering.get(student) ?? 0) + 1);
      let open = true;
      const send = (line: object) => { if (open) try { controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { open = false; } };
      let raw = "";
      let sent = 0;
      const show = (part: string) => {
        raw += part;
        const now = shown(raw);
        if (now.length > sent) { send({ text: now.slice(sent) }); sent = now.length; }
      };
      try {
        const page = link ? await readPage(link) : undefined;
        const unread = page && "problem" in page ? page.problem : "";
        const read = page && !("problem" in page) ? page : undefined;
        if (read) text += `\n\n<website>\n${read.title}\n${read.text.replace(/<\/website>/gi, "")}\n</website>`;
        if (unread) text += "\n\n(The page at this address could not be read. Say nothing about what is on it.)";
        const oneAtATime = ONE_AT_A_TIME.every(rule => memory.startingRules.includes(rule));
        const system = teacher(files.map(file => file.name), shared, today, facts.search, body.spoken === true, memory.note(), memory.startingRules) + (oneAtATime && asksForQuestion(question) ? `\n${QUESTION_ONLY}` : oneAtATime && saysNext(question, before.at(-1)?.text) ? `\n${NEXT_ONE}` : "");
        const begins = startsPlan(question, before.at(-1)?.text);
        const write = (more = "") => askModel({ student, search: search && !more, system: system + (begins ? `\n${begins}` : "") + more, onText: show,
          messages: [...recent(before).map(({ role, text: said }) => ({ role, content: said })), { role: "user", content: photo ? [picture(photo), { type: "text", text }] : text }] });
        // Google's stream sometimes closes in the middle of a page (2026-12-29): then once more from the start, and not when nothing came at all.
        let answer = await write().catch(error => {
          if (!(error instanceof ModelProviderError) || !sent) throw error;
          logProblem("/api/chat broke off", error);
          raw = "";
          sent = 0;
          send({ again: true });
          return write();
        });
        let { text: clean, notes } = split(squares(answer.text));
        const check = (said: string) => {
          const found = mistake(said, name => desk.cited(name), before.map(({ text }) => text).reverse());
          const early = found || !oneAtATime ? undefined : rushed(question, plainMath(said), before.filter(({ role }) => role === "assistant").map(({ text }) => plainMath(text)));
          const again = found ? undefined : unfinishedOverview(said, sheets) ?? early ?? unclear(said, question);
          return found ?? (again ? { again, note: "" } : undefined);
        };
        let wrong = check(clean);
        if (wrong && !answer.cut) {
          // One more try, in place of the first. When it does not come, the first stays with the note under it.
          raw = "";
          sent = 0;
          send({ again: true });
          try {
            const second = await write(`\n${wrong.again}`);
            const better = split(squares(second.text));
            if (better.text.trim()) {
              answer = { ...second, sources: answer.sources };
              clean = better.text;
              // What the student told us stands in the first answer's notes when the second leaves it out.
              notes = better.notes || notes;
              wrong = check(clean);
            }
          } catch (error) { if (!(error instanceof LimitReached)) logProblem("/api/chat again", error); }
        }
        if (read) answer = { ...answer, sources: [{ title: read.title, url: read.url }, ...answer.sources] };
        clean = asksWhatMatters(question) ? fairTable(clean) : sheets.includes("<outline>") ? fairOverview(clean, sheets) : fairPlan(clean);
        const said = clean.trim() || "Okay. What do you want to work on first?";
        // Not after the chat was deleted, or the memory changed by hand, while the answer was written. A plan is part of the answer, so this comes first; a mistake here never loses the answer.
        let kept: string[] = [];
        let missed = notes !== "" && memory.changed > asking;
        let plan = "";
        let warning = "";
        try {
          // Also without notes: he forgets them now and then, and what they asked to remember is kept all the same.
          if (!missed && memory.changed <= asking && (!chat || db.messages(student, chat))) {
            const learned = memory.learn(notes, question, earlier, earlier && before.at(-1)?.text);
            ({ kept, missed } = learned);
            if (learned.losses) warning = `\n\n**${desk.askTwice.start(chat, learned.losses)}**`;
            if (learned.plan) plan = `\n\n${memory.table()}`;
          }
        } catch (error) { logProblem("/api/chat memory", error); }
        const own = warning ? withoutClaims(said) : said;
        const full = `${unread ? `> I couldn't read that page: ${unread}.\n\n` : ""}${wrong?.right ? wrong.right(own) : own}${wrong?.note ? `\n\n> ${wrong.note}` : ""}${plan}${answer.cut ? "\n\n> This answer was cut off. Write “go on” for the rest." : ""}${warning}`;
        const saved = db.saveTurn(student, chat, photo ? `${asked}\n\n[Photo attached]` : asked, full, answer.sources);
        if (warning) desk.askTwice.named(saved);
        send({ done: { chat: saved, text: full, sources: answer.sources, left: db.leftToday(student), ...(kept.length ? { kept } : {}), ...(missed ? { missed } : {}) } });
      } catch (error) {
        // A question without an answer does not count.
        db.giveBack(student, "messages");
        if (search) db.giveBack(student, "searches");
        if (!(error instanceof LimitReached)) logProblem("/api/chat", error);
        send({ error: error instanceof LimitReached ? error.message : (error as { code?: string }).code === "rate_limit" ? "Many people are asking right now. Try again in a minute." : "The answer didn't come through. Your question is still here: try sending it again." });
      } finally {
        const others = answering.get(student)! - 1;
        if (others) answering.set(student, others); else answering.delete(student);
        if (open) try { controller.close(); } catch { /* The page was closed. */ }
      }
    },
  }), { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
});
