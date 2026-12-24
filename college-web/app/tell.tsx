"use client";

import { useState, type FormEvent } from "react";
import { call, said } from "./call.ts";

const KINDS = [["feedback", "Feedback", "What works well, and what doesn't?"], ["idea", "An idea", "What should Bakshi be able to do? How would it help you?"], ["join", "Work with us", "What would you like to do with us: build, design, test, tell others?"]] as const;

/** How friends make Bakshi better: they tell us, and we build it. */
export default function Tell() {
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("feedback");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true); setError(""); setNote("");
    try {
      await call("/api/feedback", { method: "POST", body: { kind, text: fields.get("text"), contact: fields.get("contact") } });
      form.reset();
      setNote("Thank you. It was sent, and we read every one.");
    } catch (problem) { setError(said(problem)); }
    setBusy(false);
  }
  return (
    <section aria-labelledby="tell">
      <h2 id="tell">Tell us</h2>
      <p className="quiet">Bakshi gets better through you. The person who invited you reads this with your name. They can't see your chats, so describe what happened.</p>
      <form onSubmit={send}>
        <fieldset className="row"><legend className="hidden">What is it about?</legend>{KINDS.map(([id, title]) => <label className="tick" key={id}><input type="radio" name="kind" checked={kind === id} onChange={() => setKind(id)} /><span>{title}</span></label>)}</fieldset>
        <label>{KINDS.find(([id]) => id === kind)![2]}<textarea name="text" required rows={5} maxLength={2000} /></label>
        <label>How can we reach you?<input name="contact" maxLength={120} required={kind === "join"} aria-describedby="contact-hint" /><small id="contact-hint">{kind === "join" ? "Phone, email or Instagram." : "Only if you want an answer: phone, email or Instagram."}</small></label>
        <button className="main" type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
        {note && <p role="status">{note}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
