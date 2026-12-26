"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FEATURES, PC_ONLY } from "../lib/features.ts";
import type { Hands } from "./orb.tsx";
import { keepSound, LANGUAGES, SPEEDS, sound, spoken, voicesFor, type Sound } from "./voice.ts";

/** The four parts of the menu that Bakshi on the PC has too, with what a website can really do. */

const SAMPLES: Record<string, string> = { en: "Hi, I am Bakshi. What are we studying today?", hi: "नमस्ते, मैं बक्शी हूँ। आज हम क्या पढ़ेंगे?", bn: "নমস্কার, আমি বকশী। আজ আমরা কী পড়ব?" };

export function Voice({ language, speakIn, talking, onTalk }: { language: string; speakIn: (id: string) => void; talking: boolean; onTalk: () => void }) {
  const [now, setNow] = useState<Sound>({ speed: 1, names: {} });
  const [voices, setVoices] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const short = language.slice(0, 2);
  // Browsers find the voices of the device a moment after the page opens.
  useEffect(() => {
    const load = () => setVoices(voicesFor(short).map(({ name }) => name));
    setNow(sound());
    load();
    globalThis.speechSynthesis?.addEventListener?.("voiceschanged", load);
    return () => globalThis.speechSynthesis?.removeEventListener?.("voiceschanged", load);
  }, [short]);
  const change = (next: Sound) => { setNow(next); keepSound(next); setNote(""); };
  function test() {
    const words = spoken(SAMPLES[short]!);
    if (!words) return setNote("This device has no voice for this language. Bakshi still answers in it on the screen.");
    setNote("");
    speechSynthesis.cancel();
    speechSynthesis.speak(words);
  }
  return (
    <section aria-labelledby="voice">
      <h2 id="voice">Voice</h2>
      <p className="quiet">Press talk, ask your question and stop. I answer aloud, then listen again.</p>
      <button type="button" className="main" onClick={onTalk}>{talking ? "Stop talking" : "Talk with Bakshi"}</button>
      <label>I speak<select value={language} disabled={talking} onChange={event => { speakIn(event.target.value); setNote(""); }}>{LANGUAGES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
      <label>His voice<select value={voices.includes(now.names[short] ?? "") ? now.names[short] : ""} disabled={!voices.length} onChange={event => change({ ...now, names: { ...now.names, [short]: event.target.value } })}><option value="">{voices.length ? "The best one on this device" : "No voice for this language here"}</option>{voices.map(name => <option key={name}>{name}</option>)}</select></label>
      <label>Speed<select value={now.speed} onChange={event => change({ ...now, speed: Number(event.target.value) })}>{SPEEDS.map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
      <button type="button" disabled={talking} onClick={test}>Hear it</button>
      {note && <p role="status">{note}</p>}
      <p className="quiet">The voices belong to your phone or computer, so they are free and differ between devices. Microsoft Edge on a computer has the most natural ones. Your browser turns your speech into text, and most browsers use their maker's service for that.</p>
    </section>
  );
}

export function Brain({ brain, free, onPlan }: { brain?: { company: string; model: string }; free: boolean; onPlan: () => void }) {
  return (
    <section aria-labelledby="brain">
      <h2 id="brain">Brain</h2>
      <p>{brain ? <>Now: <strong>{brain.model}</strong> ({brain.company})</> : "Not connected yet. Please tell the person who invited you."}</p>
      {brain && <p className="quiet">{free ? "This is Google's free plan. Google may read and use what is sent for an answer, so write nothing personal." : `What you ask is sent to ${brain.company} for the answer.`}</p>}
      <h3>What he remembers</h3>
      <p>Your subjects, exams, topics and how you like to be taught, so a new chat goes on where you stopped. You can see, change and delete all of it.</p>
      <button type="button" onClick={onPlan}>What Bakshi knows about me</button>
      <h3>How he thinks about you</h3>
      <p>He is meant to make you need him less. He checks what you know, lets you try, and shows the exact step that went wrong.</p>
    </section>
  );
}

const HANDS: Record<Hands, string> = { off: "Off", starting: "Starting…", on: "On", error: "Try again" };

export function Features({ hands, onHands, stay, onStay, search, onOpen }: { hands: Hands; onHands: () => void; stay: boolean; onStay: () => void; search: boolean; onOpen: (part: string) => void }) {
  return (
    <section aria-labelledby="features">
      <h2 id="features">Features</h2>
      <ul>
        <li><div><span>Hand gestures</span><small id="hands-hint">Pinch in front of the camera to turn the orb, both hands to zoom. The picture stays on this device.</small></div>
          <button type="button" aria-label="Hand gestures" aria-describedby="hands-hint" aria-pressed={hands === "on"} disabled={hands === "starting"} onClick={onHands}>{HANDS[hands]}</button></li>
        <li><div><span>Study mode</span><small id="stay-hint">I call you back when you leave this page for more than a minute. I can't see where you went. Best on a computer.</small></div>
          <button type="button" aria-label="Study mode" aria-describedby="stay-hint" aria-pressed={stay} onClick={onStay}>{stay ? "On" : "Off"}</button></li>
        <li><div><span>Internet search</span><small>{search ? "Tick “Search the internet” under your question." : "Not on the free plan. Under Browser I read a page you give me."}</small></div><span className="quiet">{search ? "Ready" : "Off"}</span></li>
      </ul>
      {hands === "error" && <p className="error" role="alert">The camera or the hand tracking didn't start. Allow the camera for this page, then try again.</p>}
      <h3>What I can do here</h3>
      <ul>{FEATURES.map(feature => <li key={feature.name}><div><span>{feature.name}</span><small>{feature.what}</small></div>{"open" in feature && <button type="button" aria-label={`Open ${feature.name}`} onClick={() => onOpen(feature.open)}>Open</button>}</li>)}</ul>
      <details><summary>Only in Bakshi for Windows</summary>
        <p className="quiet">A website can't reach into your computer, and that is good. These need the Windows version, which isn't out yet.</p>
        <ul>{PC_ONLY.map(name => <li key={name}>{name}</li>)}</ul>
      </details>
    </section>
  );
}

const SITES = [["Google", "https://www.google.com/search?q="], ["YouTube", "https://www.youtube.com/results?search_query="]] as const;

export function Browser({ busy, onAsk }: { busy: boolean; onAsk: (question: string) => void }) {
  const [address, setAddress] = useState("");
  const [question, setQuestion] = useState("");
  const [wanted, setWanted] = useState("");
  const [problem, setProblem] = useState("");
  function read(event: FormEvent) {
    event.preventDefault();
    const typed = address.trim();
    const url = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
    if (!URL.canParse(url) || /\s/.test(typed) || !new URL(url).hostname.includes(".")) return setProblem("This is not a web address. It looks like en.wikipedia.org/wiki/Probability");
    setProblem("");
    setAddress(""); setQuestion("");
    onAsk(`${question.trim() || "Explain what is on this page in simple words."}\n\n${url}`);
  }
  return (
    <section aria-labelledby="browser">
      <h2 id="browser">Browser</h2>
      <form onSubmit={read}>
        <h3>Read a page with me</h3>
        <label>Address of the page<input value={address} onChange={event => setAddress(event.target.value)} required maxLength={2000} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="https://" /></label>
        <label>What do you want to know?<input value={question} onChange={event => setQuestion(event.target.value)} maxLength={1000} placeholder="Explain it in simple words" /></label>
        {problem && <p className="error" role="alert">{problem}</p>}
        <button className="main" type="submit" disabled={busy}>Read it</button>
      </form>
      <h3>Find a page or a lecture</h3>
      <label>Search for<input value={wanted} onChange={event => setWanted(event.target.value)} maxLength={200} /></label>
      <div className="row">{SITES.map(([name, start]) => wanted.trim()
        ? <a className="button" key={name} href={start + encodeURIComponent(wanted.trim())} target="_blank" rel="noreferrer noopener">Search {name}</a>
        : <button type="button" key={name} disabled>Search {name}</button>)}</div>
      <p className="quiet">The search opens in a new tab. Found something good? Copy its address here. I read public pages only: no videos, and nothing behind a sign-in.</p>
    </section>
  );
}
