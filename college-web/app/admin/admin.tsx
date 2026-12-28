"use client";

import { useEffect, useState, type FormEvent } from "react";
import { contactOf, messageLink } from "../../lib/contact.ts";
import { call, said } from "../call.ts";
import Alert from "./alert.tsx";

interface Overview {
  back: { joined: number; asked: number; next: number; nextOf: number; week: number; weekOf: number };
  off: boolean; spent: number; budget: number; free: boolean; alertKey: string;
  asks: Array<{ id: number; name: string; contact: string; study: string; heard: string; at: number; invited: number | null }>;
  students: Array<{ contact: string; asked: number | null; invited: number | null; joined: number; id: string; name: string; owner: boolean; off: boolean; messages: number; pdfs: number; searches: number; cost: number; last: string | null }>;
  problems: Array<{ place: string; what: string; times: number; at: number }>;
  feedback: Array<{ name: string; kind: string; text: string; contact: string; at: number }>;
}
const day = (at: number | null) => at ? new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
/** A link works for a week. */
const ranOut = (invited: number) => Date.now() > invited + 7 * 86_400_000;
const money = (value: number) => `$${(value / 1e6).toFixed(2)}`;

export default function Admin() {
  const [view, setView] = useState<Overview>();
  const [link, setLink] = useState<{ about: string; url: string; name: string; contact: string; join: boolean }>();
  const [note, setNote] = useState("");

  useEffect(() => { call<Overview>("/api/admin").then(setView, problem => setNote(said(problem))); }, []);

  async function act(body: object, about?: string, to: { name: string; contact: string; join?: boolean } = { name: "", contact: "" }) {
    setNote("");
    setLink(undefined);
    try {
      const answer = await call<Overview & { code?: string }>("/api/admin", { method: "POST", body });
      if (answer.code) setLink({ about: about!, url: `${location.origin}/join#${answer.code}`, name: to.name, contact: to.contact, join: to.join === true });
      if (answer.students) setView(answer);
      return true;
    } catch (problem) { setNote(said(problem)); return false; }
  }
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get("name")).trim();
    const contact = contactOf(String(fields.get("contact"))) ?? "";
    if (await act({ action: "invite", name, contact: fields.get("contact") }, `Invite for ${name}`, { name, contact, join: true })) form.reset();
  }
  const inviteAgain = ({ id, name, contact }: Overview["asks"][number]) => act({ action: "invite", ask: id }, `Invite for ${name}`, { name, contact, join: true });

  if (!view) return <main className="admin"><p role="status">{note || "Loading…"}</p></main>;
  const waiting = view.asks.filter(({ invited }) => !invited);
  const invited = view.asks.filter(entry => entry.invited);
  const words = link && (link.join ? `Hi ${link.name}! Here is your invite to Bakshi: ${link.url}\n\nThe link works once, for 7 days, to make your account. After that, sign in at ${location.origin} with the name and password you chose.\n\nIt's a test, so please tell me what's bad.` : `Hi! Here is your link for a new Bakshi password: ${link.url}\nIt works once, for 7 days.`);
  const share = Math.min(100, view.budget ? view.spent / view.budget * 100 : 100);
  return (
    <main className="admin">
      <header><h1>Friends' test</h1><a href="/">Back to studying</a></header>
      {note && <p className="error" role="alert">{note}</p>}

      <section>
        <h2>{view.free ? "Google's free plan: nothing is spent" : `${money(view.spent)} of ${money(view.budget)} spent`}</h2>
        {!view.free && <div className="meter" role="img" aria-label={`${Math.round(share)} percent of the budget is spent`}><span style={{ width: `${share}%` }} /></div>}
        <p className="quiet">{view.free ? "All friends share one free limit a day. When it is used up, answers pause until about 1:30 pm." : `At ${money(view.budget)} nothing more is asked of the AI.`} Chats, files and finished PDFs stay open.</p>
        <button type="button" onClick={() => act({ action: "site", off: !view.off })}>{view.off ? "Open Bakshi again" : "Pause Bakshi for everyone"}</button>
      </section>

      <section>
        <h2>Who wants in{waiting.length > 0 && ` (${waiting.length})`}</h2>
        <Alert alertKey={view.alertKey} />
        {waiting.length ? <ul className="asks">{waiting.map(entry => (
          <li key={entry.id}>
            <div><strong>{entry.name}</strong><span>{entry.contact}</span><span>{entry.study}</span>{entry.heard && <span className="quiet">Heard from: {entry.heard}</span>}<span className="quiet">Asked {day(entry.at)}</span></div>
            <div className="row"><button className="main" type="button" onClick={() => inviteAgain(entry)}>Invite</button><button type="button" onClick={() => confirm(`Say no to ${entry.name}? Their details are deleted.`) && act({ action: "refuse", ask: entry.id })}>No</button></div>
          </li>
        ))}</ul> : <p className="quiet">Nobody is waiting. Share your website&apos;s address, and requests appear here.</p>}
        {link && <div className="link" role="status"><h3>{link.about}</h3><p>It works once, for 7 days. Send it only to them.</p>
          <div className="row">{link.contact && <a className="button go" href={messageLink(link.contact, words!)} target="_blank" rel="noreferrer">{link.contact.startsWith("+") ? "Open WhatsApp" : "Open mail"}</a>}
            <button type="button" onClick={() => navigator.clipboard.writeText(words!).then(() => setNote("Copied."), () => setNote("Select the link and copy it by hand."))}>Copy the message</button></div>
          <input readOnly value={link.url} aria-label="Link" onFocus={event => event.currentTarget.select()} /></div>}
        <details><summary>Invite someone yourself</summary>
          <form onSubmit={invite}><label>Name<input name="name" required minLength={2} maxLength={40} /></label><label>WhatsApp number or email (optional)<input name="contact" maxLength={254} autoCapitalize="none" /></label><button type="submit">Make an invite link</button></form>
        </details>
      </section>

      <section>
        <h2>Who has an invite</h2>
        <div className="scroll"><table>
          <thead><tr><th>Name</th><th>Contact</th><th>Asked</th><th>Invited</th><th>Joined</th><th>Last used</th><th>Questions</th><th>PDFs</th>{!view.free && <><th>Searches</th><th>Cost</th></>}<th><span className="hidden">Actions</span></th></tr></thead>
          <tbody>
            {view.students.map(student => (
              <tr key={student.id}><td>{student.name}{student.owner ? " (you)" : student.off ? " (off)" : ""}</td><td>{student.contact}</td><td>{day(student.asked)}</td><td>{day(student.invited)}</td><td>{day(student.joined)}</td><td>{student.last ? day(Date.parse(student.last)) : "never"}</td><td>{student.messages}</td><td>{student.pdfs}</td>{!view.free && <><td>{student.searches}</td><td>{money(student.cost)}</td></>}
                <td className="row"><button type="button" onClick={() => act({ action: "password", student: student.id }, `New password for ${student.name}`, { name: student.name, contact: student.contact })}>New password</button>
                  {!student.owner && <button type="button" onClick={() => act({ action: "student", student: student.id, off: !student.off })}>{student.off ? "Switch on" : "Switch off"}</button>}</td></tr>
            ))}
            {invited.map(entry => (
              <tr key={entry.id}><td>{entry.name}</td><td>{entry.contact}</td><td>{day(entry.at)}</td><td>{day(entry.invited)}</td><td>{ranOut(entry.invited!) ? "link too old" : "not yet"}</td><td /><td /><td />{!view.free && <><td /><td /></>}
                <td className="row"><button type="button" onClick={() => inviteAgain(entry)}>New link</button><button type="button" onClick={() => confirm(`Take back the invite for ${entry.name}? The link stops working and their details are deleted.`) && act({ action: "refuse", ask: entry.id })}>Take back</button></td></tr>
            ))}
          </tbody>
        </table></div>
        <p className="quiet">You see how much they use. Their chats, files and PDFs are not shown here.</p>
      </section>

      <section>
        <h2>Do they come back?</h2>
        <ul>
          <li>{view.back.asked} of {view.back.joined} who joined asked something.</li>
          <li>{view.back.nextOf ? `${view.back.next} of ${view.back.nextOf} came back the next day.` : "Came back the next day: too early to say."}</li>
          <li>{view.back.weekOf ? `${view.back.week} of ${view.back.weekOf} came back within a week.` : "Came back within a week: too early to say."}</li>
        </ul>
        <p className="quiet">Counted from the days on which they asked something, without you. Fewer questions can also mean that Bakshi helped, so ask them.</p>
      </section>

      <section>
        <h2>Problems this week</h2>
        {view.problems.length ? <ul>{view.problems.map(({ place, what, times, at }) => <li key={place + what}>{place}: {what}, {times} {times === 1 ? "time" : "times"}, last {new Date(at).toLocaleString("en-IN")}</li>)}</ul> : <p className="quiet">None.</p>}
      </section>

      <section>
        <h2>What friends tell you</h2>
        {view.feedback.length ? view.feedback.map(({ name, kind, text, contact, at }) => <blockquote key={at}><p><strong>{kind === "idea" ? "Idea" : kind === "join" ? "Wants to work with you" : "Feedback"}:</strong> {text}</p><footer>{name}{contact && ` (${contact})`}, {new Date(at).toLocaleDateString("en-IN")}</footer></blockquote>) : <p className="quiet">Nothing yet.</p>}
      </section>
    </main>
  );
}
