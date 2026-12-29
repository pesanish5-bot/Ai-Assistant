"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { markdown } from "../../core/studyPage.ts";
import { preparePhoto } from "../../student-web/lib/photo.ts";
import { call, said } from "./call.ts";
import Again from "./again.tsx";
import Calendar, { ask as startWith } from "../../components/calendar/Calendar.tsx";
import Drawing from "../../components/drawing/Drawing.tsx";
import { drawValues } from "../../core/drawing.ts";
import { depths } from "../../lib/dive.ts";
import type { CalendarView } from "../../lib/calendarDays.ts";
import { FREE, type Task } from "../../core/dayPlan.ts";
import Files, { type ClassFiles, type DeskFile } from "./files.tsx";
import LeftToday, { type Left } from "./left.tsx";
import Orb, { type Hands } from "./orb.tsx";
import { Brain, Browser, Features, Voice } from "./panels.tsx";
import Papers from "./papers.tsx";
import Plan from "./plan.tsx";
import { useStay } from "./stay.ts";
import Tell from "./tell.tsx";
import { LANGUAGES, useVoice } from "./voice.ts";

interface Source { title: string; url: string }
/** `kept` and `missed`: what this answer changed in the memory; shown once, not kept with the chat. */
interface Message { role: "user" | "assistant"; text: string; sources?: Source[]; kept?: string[]; missed?: boolean }
interface Chat { id: string; title: string; updated: number }
type Line = { text?: string; again?: true; error?: string; done?: { chat?: string; text: string; sources: Source[]; left: Left; kept?: string[]; missed?: boolean } };

const STARTS = [
  ["Teach me a topic", "Teach me this topic from the beginning, for my exam: "],
  ["Solve a question", "Solve this question step by step, as I should write it in the exam: "],
  ["Plan the days before my exam", "Help me plan my days until the exam. My subjects and dates are: "],
] as const;

/** The bubbles that grow out of the orb, clockwise from the upper left. The first five are the PC's, in its order. */
const CELLS = [
  ["today", "Today", "M12 7v5l3.2 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z"],
  ["voice", "Voice", "M4 10.5v3M8 7v10M12 4v16M16 8v8M20 10.5v3"],
  ["brain", "Brain", "M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM12 9.2V4M14.4 13.4l4.6 2.7M9.6 13.4 5 16.1M12 4h.01M19 16.1h.01M5 16.1h.01"],
  ["features", "Features", "M13 3.5 5.5 13.5H11l-1 7 7.5-10H12z"],
  ["browser", "Browser", "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17"],
  ["chats", "Chats", "M4.5 5.5h15v10h-8l-4 3.5v-3.5h-3z"],
  ["plan", "Exams", "M2.5 9.5L12 5l9.5 4.5L12 14zM6.5 11.7V16c3 2.3 8 2.3 11 0v-4.3"],
  ["days", "Calendar", "M5 6h14v13.5H5zM5 10h14M9 3.5V7M15 3.5V7M9 14.5l2 2 4-3.5"],
  ["files", "Files", "M6 3.5h8l4 4v13H6zM14 3.5v4h4"],
  ["tell", "Tell us", "M12 19.5c-5-3.6-8-6.4-8-9.8A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 8 2.1c0 3.4-3 6.2-8 9.8z"],
  ["account", "Account", "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5"],
] as const;
/** "again" opens from the start page and from Exams. */
type Open = "" | "menu" | "again" | (typeof CELLS)[number][0];

// Everything in the text is escaped by markdown(); only its own tags come out.
const Answer = memo(function Answer({ text, sources }: { text: string; sources?: Source[] }) {
  const parts = useMemo(() => text.split(/```draw\s*([\s\S]*?)(?:```|$)/).map((part, i) => i % 2 ? part : part.split(/```show\s*([\s\S]*?)(?:```|$)/).map((piece, n) => n % 2 ? `<div class="shown">${markdown(piece)}</div>` : markdown(piece)).join("")), [text]);
  return (
    <article className="answer" aria-label="Bakshi">
      {parts.map((part, i) => i % 2 ? <Drawing key={i} source={part} growing={!text.trimEnd().endsWith("```") && i === parts.length - 2 && !parts[i + 1]} /> : <div key={i} dangerouslySetInnerHTML={{ __html: part }} />)}
      {!!sources?.length && <ul className="sources" aria-label="Sources">{sources.map(({ url, title }) => <li key={url}><a href={url} target="_blank" rel="noreferrer noopener">{title}</a></li>)}</ul>}
    </article>
  );
});

const loadDays = () => call<CalendarView>("/api/memory");

const base64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return btoa(text);
};

export default function Study({ name, owner, google, search: canSearch, brain }: { name: string; owner: boolean; google: boolean; search: boolean; brain?: { company: string; model: string } }) {
  /** What is open over the talk: nothing, the bubbles, or one sheet beside the orb. */
  const [shown, setShown] = useState<Open>("");
  const [clock, setClock] = useState("");
  const [chats, setChats] = useState<Chat[]>([]);
  const [chat, setChat] = useState<string>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [task, setTask] = useState<Task>();
  const [search, setSearch] = useState(false);
  const [photo, setPhoto] = useState<{ name: string; blob: Blob; url: string }>();
  const [writing, setWriting] = useState<{ question: string; text: string; again?: boolean }>();
  const [error, setError] = useState("");
  const [left, setLeft] = useState<Left>();
  const [most, setMost] = useState<Left>();
  const [files, setFiles] = useState<DeskFile[]>([]);
  const [shared, setShared] = useState<ClassFiles[]>([]);
  const [note, setNote] = useState("");
  const [hands, setHands] = useState<Hands>("off");
  const [stay, setStay] = useState(false);
  useStay(stay);
  const box = useRef<HTMLTextAreaElement>(null);
  const title = useRef<HTMLParagraphElement>(null);
  const depthNow = useRef<HTMLDivElement>(null);
  /** How many depths of the newest answer are open. An old chat and a spoken answer are shown whole. */
  const [depth, setDepth] = useState(Infinity);
  const [turn, setTurn] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const showing = useRef<string>(undefined);
  const busy = writing !== undefined;

  const loadChats = useCallback(() => call<{ chats: Chat[]; left: Left; most: Left }>("/api/chats").then(answer => { setChats(answer.chats); setLeft(answer.left); setMost(answer.most); }, problem => setError(said(problem))), []);
  useEffect(() => { void loadChats(); }, [loadChats]);
  // Only a help on the start page: without it the page is the same as before.
  const been = chats.length > 0;
  useEffect(() => {
    if (been && !chat) loadDays().then(({ days }) => { const day = days.find(({ date }) => date === new Date().toLocaleDateString("en-CA")); setTask(day?.tasks.find(({ subject, topic }) => topic && subject !== FREE)); }, () => undefined);
  }, [been, chat]);

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
    tick();
    const timer = setInterval(tick, 5_000);
    const close = ({ key }: KeyboardEvent) => { if (key === "Escape") setShown(""); };
    addEventListener("keydown", close);
    return () => { clearInterval(timer); removeEventListener("keydown", close); };
  }, []);
  const toggle = useCallback(() => setShown(now => now ? "" : "menu"), []);

  // The newest question stands at the top like a title; the page is never pulled away from somebody who reads.
  useEffect(() => { title.current?.scrollIntoView({ block: "start" }); }, [turn, shown]);
  useEffect(() => { if (depth > 1) depthNow.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [depth]);

  async function open(id?: string) {
    if (busy) return;
    showing.current = id;
    setChat(id); setMessages([]); setError(""); setShown("");
    setDepth(Infinity);
    if (!id) return box.current?.focus();
    try {
      const answer = await call<{ messages: Message[] }>(`/api/chats/${id}`);
      if (showing.current === id) { setMessages(answer.messages); setTurn(now => now + 1); }
    } catch (problem) { setError(said(problem)); }
  }

  async function remove({ id, title }: Chat) {
    if (!confirm(`Delete the chat “${title}”? This can't be undone.`)) return;
    try { await call(`/api/chats/${id}`, { method: "DELETE" }); if (id === chat) await open(); await loadChats(); } catch (problem) { setError(said(problem)); }
  }

  async function addPhoto(file: File) {
    setError("");
    try {
      const blob = await preparePhoto(file);
      if (!blob) throw new Error();
      setPhoto(old => { if (old) URL.revokeObjectURL(old.url); return { name: file.name, blob, url: URL.createObjectURL(blob) }; });
    } catch { setError("This photo could not be opened. Try another one."); }
  }
  const dropPhoto = () => setPhoto(old => { if (old) URL.revokeObjectURL(old.url); return undefined; });

  function send(event?: FormEvent) {
    event?.preventDefault();
    voice.stop();
    void ask(draft.trim());
  }

  async function ask(text: string, spoken = false) {
    if (busy || (!text && !photo)) return;
    setError("");
    setShown("");
    setDepth(spoken ? Infinity : 1);
    setTurn(now => now + 1);
    const question = `${text || "Solve or explain what is on this photo."}${photo ? "\n\n[Photo attached]" : ""}`;
    setWriting({ question, text: "" });
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, search, ...(spoken ? { spoken } : {}), ...(chat ? { chat } : {}), ...(photo ? { photo: await base64(photo.blob) } : {}) }) });
      if (response.status === 401) return location.assign("/login");
      if (!response.ok || !response.body) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      let so = "";
      let again = false;
      let done: Line["done"];
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        const lines = (rest + part.value).split("\n");
        rest = lines.pop()!;
        for (const line of lines) {
          const said = JSON.parse(line) as Line;
          if (said.error) throw new Error(said.error);
          if (said.again) { so = ""; again = true; if (spoken) voice.again(); }
          so += said.text ?? "";
          done ??= said.done;
        }
        setWriting({ question, text: so, again });
        if (spoken) voice.say(so, false);
      }
      if (!done) throw new Error("The answer was interrupted. Open the chat again in a minute: it may have been saved.");
      setMessages(old => [...old, { role: "user", text: question }, { role: "assistant", text: done!.text, sources: done!.sources, kept: done!.kept, missed: done!.missed }]);
      showing.current = done.chat;
      setChat(done.chat); setLeft(done.left); setDraft(""); dropPhoto(); setSearch(false);
      void loadChats();
      if (spoken) voice.say(done.text, true);
    } catch (problem) {
      if (spoken) { voice.stop(); setDraft(text); }
      setError(problem instanceof Error && problem.message && !(problem instanceof TypeError) ? problem.message : "The answer didn't come through. Your question is still here: try sending it again.");
    }
    finally { setWriting(undefined); }
  }

  const voice = useVoice(question => void ask(question, true));
  const talking = voice.talk !== "off";
  /** While he speaks, a tap takes the turn; while he still writes, it only makes him quiet. */
  function talkTap() {
    if (!talking || (voice.talk === "speaking" && !busy)) { setShown(""); setError(""); voice.start(); }
    else voice.stop();
  }
  async function leave(forever: boolean) {
    if (forever && prompt("This deletes your account with every chat, file and PDF, and everything Bakshi remembers. It can't be undone. Type DELETE to go on.") !== "DELETE") return;
    try { await call(forever ? "/api/account" : "/api/logout", { method: forever ? "DELETE" : "POST" }); location.assign("/login"); } catch (problem) { setNote(said(problem)); }
  }

  const drawn = messages.map((message, i) => message.role === "assistant" && message.text.includes("```draw") ? { ...message, text: drawValues(message.text, messages.slice(0, i).reverse().map(({ text }) => text)) } : message);
  const log: Message[] = writing ? [...drawn, { role: "user", text: writing.question }, { role: "assistant", text: writing.text }] : drawn;
  const parts = log.at(-1)?.role === "assistant" ? depths(log.at(-1)!.text, !writing) : [];
  const diving = parts.length > 1 && depth !== Infinity;
  const sheet = shown !== "" && shown !== "menu" && shown !== "days";
  const view = sheet ? "sheet" : shown || (messages.length || busy || chat ? "chat" : "home");
  const mood = voice.talk === "hearing" ? "listening" : voice.talk === "speaking" ? "speaking" : writing ? writing.text ? "speaking" : "thinking" : error ? "error" : "idle";
  const word = voice.talk === "hearing" ? "Listening" : voice.talk === "speaking" ? "Speaking" : writing ? writing.text ? "Answering" : writing.again ? "Checking that again" : search ? "Searching" : "Thinking" : view === "home" ? `What are we studying, ${name}?` : "";
  return (
    <div className="room" data-view={view} data-mood={mood} data-dive={(view === "chat" && diving && depth - 1) || undefined}>
      <Orb mood={mood} onTap={toggle} camera={hands === "starting" || hands === "on"} onHands={setHands} />

      <div className="glance"><time>{clock}</time>{left && <span data-low={(most && left.messages <= most.messages / 5) || undefined}>{left.messages} {left.messages === 1 ? "question" : "questions"} left today</span>}</div>
      <div className="corner">
        {view === "chat" && <button type="button" disabled={busy} onClick={() => open()}>New chat</button>}
        <button type="button" aria-expanded={shown !== ""} aria-controls="menu" onClick={toggle}>{shown ? "Close" : "Menu"}</button>
      </div>

      <nav className="ring" id="menu" aria-label="Menu">{CELLS.map(([id, title, icon], i) => (
        <button key={id} type="button" className="cell" style={{ "--i": i } as CSSProperties} aria-expanded={shown === id || (id === "plan" && shown === "again")} onClick={() => setShown(now => now === id ? "menu" : id)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{title}
        </button>))}</nav>

      <section className="stage" aria-label="Bakshi">{word && (view === "home" ? <h1>{word}</h1> : <p className="word" role="status">{word}</p>)}</section>

      <main className="console">
        {view === "chat" && (
          <div className="log">
            {log.map((message, i) => message.role === "user" ? <p className="mine" key={i} ref={i >= log.length - 2 ? title : undefined} data-long={message.text.length > 90 || undefined}>{message.text}</p> : (
              <div className="said" key={i}>
                {!message.text && writing ? <p className="typing" aria-hidden="true"><i /><i /><i /></p> : i < log.length - 1 || !diving ? <Answer text={message.text} sources={message.sources} /> : parts.map((part, n) => (
                  <div key={n} className="depth" ref={n > 0 && n === depth - 1 ? depthNow : undefined} data-now={(n > 0 && n === depth - 1) || undefined} data-deeper={n < depth ? undefined : n === depth ? "next" : "far"} inert={n >= depth}><Answer text={part} sources={n === parts.length - 1 ? message.sources : undefined} /></div>))}
                {(message.kept || message.missed) && <p className="kept" role="status"><span>{[message.kept && `Remembered: ${message.kept.join("; ").replace(/[.!?।]$/, "")}.`, message.missed && "Something you told me couldn't be kept. You can write it there yourself."].filter(Boolean).join(" ")}</span> <button type="button" onClick={() => setShown("plan")}>See what I remember</button></p>}
              </div>))}
          </div>
        )}
        {view === "chat" && diving && <div className="dive">{depth < parts.length ? <>
          <button type="button" className="main" onClick={() => setDepth(depth + 1)}>Go deeper</button>
          <button type="button" onClick={() => setDepth(Infinity)}>Show it all</button>
        </> : <button type="button" onClick={() => { setDepth(Infinity); setTurn(now => now + 1); }}>Back to the top</button>}</div>}
        {view === "home" && (
          <div className="hello">
            <p>{files.length ? "Ask anything. I look in your files first and say which page I used." : shared.length ? "Ask anything. I already have your class's files, and for other subjects I teach you without any." : "Ask anything. I teach you without files too, or add your notes and old papers so I can use them."}</p>
            {been && <div className="starts">
              <button type="button" className="go-on" onClick={() => open(chats[0]!.id)}>Go on with “{chats[0]!.title}”</button>
              {task && <button type="button" onClick={() => { setDraft(startWith(task)); box.current?.focus(); }}>Today&apos;s topic: {task.topic}</button>}
            </div>}
            <div className="starts">
              <button className="main" type="button" onClick={talkTap}>{talking ? "Stop" : "Talk with Bakshi"}</button>
              {!files.length && <button type="button" onClick={() => setShown("files")}>Add my notes</button>}
              {/* Examples for the first visit; later they would only push the orb off a phone. */}
              {left && !been && STARTS.map(([title, text]) => <button key={title} type="button" onClick={() => { setDraft(text); box.current?.focus(); }}>{title}</button>)}
              <button type="button" onClick={() => setShown("days")}>My calendar</button>
              <button type="button" onClick={() => setShown("again")}>What keeps coming back</button>
            </div>
          </div>
        )}
        <form className="ask" onSubmit={send}>
          {(error || voice.problem) && <p className="error" role="alert">{error || voice.problem}</p>}
          {photo && <div className="attached"><img src={photo.url} alt="" width={48} height={48} /><span>{photo.name}</span><button type="button" disabled={busy} onClick={dropPhoto}>Remove</button></div>}
          <label className="hidden" htmlFor="question">Your question</label>
          <div className="composer">
            <textarea id="question" ref={box} rows={1} maxLength={8000} placeholder={voice.talk === "hearing" ? "Speak now" : "Ask a question"} value={voice.talk === "hearing" ? voice.heard : busy ? "" : draft} disabled={busy} readOnly={voice.talk === "hearing"} onChange={event => setDraft(event.target.value)}
              onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { event.preventDefault(); void send(); } }} />
            <input ref={picker} type="file" accept="image/*" hidden onChange={event => { const file = event.target.files?.[0]; if (file) void addPhoto(file); event.target.value = ""; }} />
            <button className="photo" type="button" aria-label="Add a photo of a question" title="Add a photo" disabled={busy} onClick={() => picker.current?.click()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 10.2a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2z" /></svg></button>
            <button className="talk" type="button" aria-pressed={talking} aria-label={!talking ? "Talk with Bakshi" : voice.talk === "speaking" && !busy ? "Interrupt and speak" : "Stop talking"} title={talking ? "Stop or interrupt" : "Talk"} disabled={busy && !talking} onClick={talkTap}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></svg></button>
            <button className="send" type="submit" aria-label="Send" disabled={busy || (!draft.trim() && !photo)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg></button>
          </div>
          {talking && <div className="speech"><label>I speak <select value={voice.language} disabled={voice.talk === "hearing" && !!voice.heard} onChange={event => { voice.speakIn(event.target.value); if (voice.talk === "hearing") voice.start(); }}>{LANGUAGES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label><button type="button" onClick={() => voice.stop()}>Stop talking</button></div>}
          {canSearch && <label className="tick"><input type="checkbox" checked={search} disabled={busy || left?.searches === 0} onChange={event => setSearch(event.target.checked)} /><span>Search the internet</span></label>}
          {messages.length >= 24 && <p className="quiet">This chat is long, so Bakshi reads only its newest part. For a new topic, start a new chat.</p>}
          <p className="quiet">Bakshi can make mistakes. Check important answers.</p>
        </form>
      </main>

      {shown === "days" && <Calendar load={loadDays} onPlan={() => setShown("plan")} onStart={text => { void open(); setDraft(text); }} canStart={!busy} />}

      {/* Every sheet stays mounted, so files go on being read and PDFs being made while it is closed. */}
      <aside className="sheet" hidden={!sheet}>
        <div hidden={shown !== "chats"}>
          <section className="chats" aria-labelledby="chats">
            <h2 id="chats">Chats</h2>
            <button type="button" disabled={busy} onClick={() => open()}>New chat</button>
            {chats.length ? <ul>{chats.map(entry => (
              <li key={entry.id}>
                <button type="button" aria-current={entry.id === chat || undefined} disabled={busy} onClick={() => open(entry.id)}>{entry.title}</button>
                <button className="drop" type="button" aria-label={`Delete ${entry.title}`} disabled={busy} onClick={() => remove(entry)}>×</button>
              </li>))}</ul> : <p className="quiet">Your chats will be here. Ask your first question.</p>}
          </section>
        </div>
        <div hidden={shown !== "plan"}><Plan open={shown === "plan"} google={google} onAgain={() => setShown("again")} onDays={() => setShown("days")} /></div>
        <div hidden={shown !== "again"}><Again open={shown === "again"} onFiles={() => setShown("files")} onPractise={question => { setDraft(`I want to practise this old exam question. Give me a hint first and let me try: ${question}`); setShown(""); setTimeout(() => box.current?.focus()); }} /></div>
        <div hidden={shown !== "files"}><Files files={files} setFiles={setFiles} shared={shared} setShared={setShared} google={google} onRead={loadChats} /><Papers files={files} shared={shared} left={left?.pdfs} onMade={loadChats} /></div>
        <div hidden={shown !== "today"}>{left && most && <LeftToday left={left} most={most} search={canSearch} />}</div>
        <div hidden={shown !== "voice"}><Voice language={voice.language} speakIn={voice.speakIn} talking={talking} onTalk={() => talking ? voice.stop() : talkTap()} /></div>
        <div hidden={shown !== "brain"}><Brain brain={brain} free={google} onPlan={() => setShown("plan")} /></div>
        <div hidden={shown !== "features"}><Features hands={hands} onHands={() => setHands(now => now === "on" ? "off" : "starting")} stay={stay} onStay={() => setStay(now => !now)} search={canSearch} onOpen={part => setShown(part as Open)} /></div>
        <div hidden={shown !== "browser"}><Browser busy={busy} onAsk={question => { voice.stop(); void ask(question); }} /></div>
        <div hidden={shown !== "tell"}><Tell /></div>
        <div hidden={shown !== "account"}>
          <section aria-labelledby="account">
            <h2 id="account">{name}</h2>
            {note && <p role="status">{note}</p>}
            {owner && <a className="button" href="/admin">Friends' test</a>}
            <button type="button" onClick={() => setShown("tell")}>Send feedback</button>
            <button type="button" onClick={() => leave(false)}>Sign out</button>
            {!owner && <button type="button" onClick={() => leave(true)}>Delete my account</button>}
          </section>
        </div>
      </aside>
    </div>
  );
}
