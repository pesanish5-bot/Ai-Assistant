"use client";

import { useEffect, useState, type FormEvent } from "react";
import { call, said } from "./call.ts";
import Orb from "./orb.tsx";

export default function AccountForm({ mode: page, company, free }: { mode: "login" | "join"; company?: string; free?: boolean }) {
  const [mode, setMode] = useState(page);
  const [code, setCode] = useState("");
  const [known, setKnown] = useState<string>();
  const [state, setState] = useState<"checking" | "ready" | "failed">(page === "login" ? "ready" : "checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (page === "login") return;
    // After the #, so the code never reaches a server log.
    const found = decodeURIComponent(location.hash.slice(1));
    setCode(found);
    call<{ name?: string; closed?: boolean; inside?: boolean }>("/api/join", { method: "POST", body: { code: found } }).then(({ name, closed, inside }) => {
      if (inside) return location.replace("/");
      if (closed) setMode("login");
      setKnown(name);
      setState("ready");
    }, problem => { setError(said(problem)); setState("failed"); });
  }, [page]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await call(`/api/${mode}`, { method: "POST", body: { code, name: fields.get("name"), password: fields.get("password"), adult: fields.get("adult") === "on" } });
      location.assign("/");
    } catch (problem) { setError(said(problem)); setBusy(false); }
  }

  const joining = mode === "join" && !known;
  return (
    <div className="room" data-view="sheet" data-mood={error ? "error" : busy ? "thinking" : "idle"}>
    <Orb mood={error ? "error" : busy ? "thinking" : "idle"} />
    <main className="sheet door">
      <h1>{mode === "login" ? "Welcome back" : known ? `New password for ${known}` : "You're invited to study with Bakshi"}</h1>
      {mode !== page && <p>This invite link was already used or is too old. If you made your account with it, just sign in with the name and password you chose. You don't need a new link.</p>}
      {state === "checking" && <p role="status">Checking your link…</p>}
      {state === "ready" && (
        <form onSubmit={submit}>
          {!known && <label>Name<input name="name" autoComplete="username" required minLength={2} maxLength={30} autoCapitalize="none" /></label>}
          <label>Password<input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "login" ? 1 : 10} maxLength={200} />
            {mode === "join" && <small>At least 10 characters. Three or four words are easy to remember.</small>}</label>
          {joining && (
            <>
              <div className="plain">
                <p>Your chats, files and PDFs are saved on Bakshi's server and only shown to you. To answer, your question and fitting pages from your files are sent to {company}, the company that makes the AI model.</p>
                <p>Bakshi remembers what you tell him about your studies, so a new chat goes on where you stopped: course and semester, subjects, exam dates, topics, marks you share and how you like to learn. A short version of this is sent to {company} with every question. You can see, change and delete all of it under “Exams” in the menu.</p>
                <p>If you talk instead of typing, the maker of your browser or device (Google, Microsoft or Apple) turns your voice into text. Only the text comes to Bakshi.</p>
                {free && <p><strong>This test uses Google's free plan. Google may use what is sent to improve its products, and people at Google may read it.</strong> So leave out names, phone numbers, health, family and anything personal, also in photos. Tell Bakshi your marks only if that is fine with you.</p>}
                <p>The person who runs this test sees how much you use, not what you write. As the server is theirs, please don't upload anything secret. You can delete everything at any time; safety copies are gone three days later.</p>
              </div>
              <label className="tick"><input name="adult" type="checkbox" required /><span>I am 18 or older and that's fine with me.</span></label>
            </>
          )}
          <button className="main" type="submit" disabled={busy}>{busy ? "One moment…" : mode === "login" ? "Sign in" : known ? "Save password" : "Create my account"}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {mode === "login" && <p className="quiet">Bakshi is invite-only for now. Forgot your password? Ask the person who invited you for a new link.</p>}
    </main>
    </div>
  );
}
