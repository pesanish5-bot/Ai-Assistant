"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { aloud, finished, languageOf } from "./aloud.ts";

/** The browser's own speech recognition; TypeScript does not know it. */
interface Ear {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
const ear = (): Ear | undefined => {
  const { SpeechRecognition, webkitSpeechRecognition } = globalThis as unknown as Record<string, (new () => Ear) | undefined>;
  const Kind = SpeechRecognition ?? webkitSpeechRecognition;
  return Kind && new Kind();
};

export const LANGUAGES = [["en-IN", "English"], ["hi-IN", "हिन्दी"], ["bn-IN", "বাংলা"]] as const;
const KEPT = "bakshi-voice-language";
const SOUND = "bakshi-voice-sound";
export const SPEEDS = [[.85, "Slow"], [1, "Normal"], [1.2, "Fast"]] as const;
/** How he sounds on this device: the speed, and a voice for each language where one was picked. */
export interface Sound { speed: number; names: Record<string, string> }
export function sound(): Sound {
  try {
    const { speed, names } = JSON.parse(localStorage.getItem(SOUND) ?? "{}") as Partial<Sound>;
    return { speed: SPEEDS.some(([value]) => value === speed) ? speed! : 1, names: names && typeof names === "object" ? names : {} };
  } catch { return { speed: 1, names: {} }; }
}
export function keepSound(next: Sound) { try { localStorage.setItem(SOUND, JSON.stringify(next)); } catch { /* Private window. */ } }

/** The device's voices for "en", "hi" or "bn", the best one first. */
export const voicesFor = (wanted: string): SpeechSynthesisVoice[] => (globalThis.speechSynthesis?.getVoices() ?? []).filter(({ lang }) => lang.toLowerCase().startsWith(wanted)).toSorted((a, b) => rank(b) - rank(a));

/** A sentence ready to be spoken; nothing where the device has no voice for its language. */
export function spoken(text: string): SpeechSynthesisUtterance | undefined {
  const wanted = languageOf(text);
  const fitting = voicesFor(wanted);
  if (!globalThis.speechSynthesis || (wanted !== "en" && speechSynthesis.getVoices().length && !fitting.length)) return undefined;
  const { speed, names } = sound();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = `${wanted}-IN`;
  words.rate = speed;
  words.voice = fitting.find(({ name }) => name === names[wanted]) ?? fitting[0] ?? null;
  return words;
}
const NOT_HERE = "Talking doesn't work in this browser. Use Chrome, Edge or Safari, or type your question.";
/** A student thinks while speaking: this much silence ends the question. */
const SILENCE_MS = 1_800;

export type Talk = "off" | "hearing" | "waiting" | "speaking";

/** Talking by turns: listens, hands the question over, reads the answer aloud, listens again. Voices and ears are the device's own, so they cost nothing. */
export function useVoice(ask: (question: string) => void) {
  const [talk, setTalk] = useState<Talk>("off");
  const [heard, setHeard] = useState("");
  const [problem, setProblem] = useState("");
  const [language, setLanguage] = useState("en-IN");
  const now = useRef({ ask, language, ear: undefined as Ear | undefined, round: 0, said: 0, left: 0, whole: false, on: false, kept: [] as SpeechSynthesisUtterance[] });
  useEffect(() => { now.current.ask = ask; now.current.language = language; }, [ask, language]);
  useEffect(() => { try { const kept = localStorage.getItem(KEPT); if (LANGUAGES.some(([id]) => id === kept)) setLanguage(kept!); } catch { /* Private window. */ } }, []);

  const stop = useCallback((why = "") => {
    const at = now.current;
    at.round++;
    at.on = false;
    at.ear?.abort();
    at.ear = undefined;
    globalThis.speechSynthesis?.cancel();
    setTalk("off"); setHeard(""); setProblem(why);
  }, []);
  useEffect(() => () => stop(), [stop]);

  const listen = useCallback(() => {
    const at = now.current;
    const round = ++at.round;
    globalThis.speechSynthesis?.cancel();
    at.ear?.abort();
    const mine = at.ear = ear();
    if (!mine) return stop(NOT_HERE);
    at.on = true;
    let text = "";
    let silence: ReturnType<typeof setTimeout> | undefined;
    mine.lang = at.language;
    mine.interimResults = true;
    // Chrome on Android repeats earlier words when it listens on; there it ends a question by itself.
    mine.continuous = !/Android/i.test(navigator.userAgent);
    mine.onresult = ({ results }) => {
      if (round !== at.round) return;
      text = Array.from(results, result => result[0]!.transcript.trim()).join(" ").trim();
      setHeard(text);
      clearTimeout(silence);
      silence = setTimeout(() => mine.stop(), SILENCE_MS);
    };
    mine.onerror = ({ error }) => {
      if (round !== at.round || error === "no-speech" || error === "aborted") return;
      clearTimeout(silence);
      stop(error === "not-allowed" ? "Bakshi may not use the microphone yet. Allow it beside the address of this page, then try again." : error === "audio-capture" ? "No microphone was found." : error === "network" || error === "service-not-allowed" ? NOT_HERE : "I couldn't hear you. Try again.");
    };
    mine.onend = () => {
      clearTimeout(silence);
      if (round !== at.round) return;
      at.ear = undefined;
      // Nobody spoke: a microphone must not stay open for an empty room.
      if (!text) return stop();
      Object.assign(at, { said: 0, left: 0, whole: false, kept: [] });
      setTalk("waiting"); setHeard("");
      at.ask(text);
    };
    setProblem(""); setHeard(""); setTalk("hearing");
    try { mine.start(); } catch { stop("I couldn't hear you. Try again."); }
  }, [stop]);

  /** Only from a tap: phones let a page speak later only when it spoke once in a tap. */
  const start = useCallback(() => {
    listen();
    globalThis.speechSynthesis?.speak(new SpeechSynthesisUtterance(""));
  }, [listen]);

  /** The answer starts anew: what was said of the first one was not right. */
  const again = useCallback(() => {
    const at = now.current;
    if (!at.on || at.ear) return;
    at.round++;
    globalThis.speechSynthesis?.cancel();
    Object.assign(at, { said: 0, left: 0, whole: false, kept: [] });
    setTalk("waiting");
  }, []);

  /** The answer so far; `whole` when nothing more comes. */
  const say = useCallback((answer: string, whole: boolean) => {
    const at = now.current;
    if (!at.on || at.ear) return;
    const round = at.round;
    const parts = aloud(whole ? answer : finished(answer));
    if (whole && !parts.length) parts.push("It is on your screen.");
    at.whole = whole;
    const next = () => { if (round === at.round && at.whole && at.left === 0) listen(); };
    for (const part of parts.slice(at.said)) {
      at.said++;
      const words = spoken(part);
      if (!words) { setProblem("This device has no voice for this language. The answer is on your screen."); continue; }
      at.left++;
      words.onstart = () => { if (round === at.round) setTalk("speaking"); };
      words.onend = words.onerror = () => { if (round === at.round) { at.left--; next(); } };
      at.kept.push(words); // Chrome forgets to say it has finished when nothing holds on to it.
      speechSynthesis.speak(words);
    }
    if (whole) next();
  }, [listen]);

  const speakIn = useCallback((id: string) => { setLanguage(id); now.current.language = id; try { localStorage.setItem(KEPT, id); } catch { /* Private window. */ } }, []);
  return { talk, heard, problem, language, speakIn, start, stop, say, again };
}

/** Edge's "Natural" and Chrome's "Google" voices sound best; an Indian one before others. */
const rank = ({ name, lang }: SpeechSynthesisVoice) => (/natural/i.test(name) ? 4 : /google/i.test(name) ? 2 : 0) + (/[-_]IN$/i.test(lang) ? 3 : 0);
