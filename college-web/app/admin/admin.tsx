"use client";

import { useEffect, useState, type FormEvent } from "react";
import { call, said } from "../call.ts";

interface Overview {
  off: boolean; spent: number; budget: number; free: boolean;
  students: Array<{ id: string; name: string; owner: boolean; off: boolean; messages: number; pdfs: number; searches: number; cost: number; last: string | null }>;
  problems: Array<{ place: string; what: string; times: number; at: number }>;
  feedback: Array<{ name: string; kind: string; text: string; contact: string; at: number }>;
}
const money = (value: number) => `$${(value / 1e6).toFixed(2)}`;

export default function Admin() {
  const [view, setView] = useState<Overview>();
  const [link, setLink] = useState<{ about: string; url: string }>();
  const [note, setNote] = useState("");

  useEffect(() => { call<Overview>("/api/admin").then(setView, problem => setNote(said(problem))); }, []);

  async function act(body: object, about?: string) {
    setNote("");
    try {
      const answer = await call<Overview & { code?: string }>("/api/admin", { method: "POST", body });
      if (answer.code) setLink({ about: about!, url: `${location.origin}/join#${answer.code}` });
      else setView(answer);
    } catch (problem) { setNote(said(problem)); }
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act({ action: "invite" }, "Invite for one friend");
  }

  if (!view) return <main className="admin"><p role="status">{note || "Loading…"}</p></main>;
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
        <h2>Invite a friend</h2>
        <form onSubmit={invite}><button className="main" type="submit">Make an invite link</button></form>
        {link && <div className="link"><p>{link.about}. It works once, for 7 days. Send it only to them.</p><input readOnly value={link.url} aria-label="Link" onFocus={event => event.currentTarget.select()} />
          <button type="button" onClick={() => navigator.clipboard.writeText(link.url).then(() => setNote(""), () => setNote("Select the link and copy it by hand."))}>Copy</button></div>}
      </section>

      <section>
        <h2>Students</h2>
        <div className="scroll"><table>
          <thead><tr><th>Name</th><th>Questions</th><th>PDFs</th><th>Searches</th><th>Cost</th><th>Last day</th><th><span className="hidden">Actions</span></th></tr></thead>
          <tbody>{view.students.map(student => (
            <tr key={student.id}><td>{student.name}{student.off && " (off)"}</td><td>{student.messages}</td><td>{student.pdfs}</td><td>{student.searches}</td><td>{money(student.cost)}</td><td>{student.last ?? "never"}</td>
              <td className="row"><button type="button" onClick={() => act({ action: "password", student: student.id }, `New password for ${student.name}`)}>New password</button>
                {!student.owner && <button type="button" onClick={() => act({ action: "student", student: student.id, off: !student.off })}>{student.off ? "Switch on" : "Switch off"}</button>}</td></tr>
          ))}</tbody>
        </table></div>
        <p className="quiet">You see how much they use. Their chats, files and PDFs are not shown here.</p>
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
