"use client";

import { useEffect } from "react";
import { spoken } from "./voice.ts";

const FIRST_MS = 60_000;
const AGAIN_MS = 5 * 60_000;
const CALLS = ["Hey, are we still studying? Your lesson is waiting for you.", "I am still here. Let us finish this one part, and then you take a real break.", "This is my last call. Come back when you are ready, and we go on where we stopped."] as const;

/** Study mode on a website: a page only knows that it was left, not for what. Three calls, then he leaves the student alone. */
export function useStay(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const title = document.title;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const back = () => { clearTimeout(timer); document.title = title; };
    const call = (turn: number) => {
      document.title = "Come back to your lesson";
      const words = spoken(CALLS[turn]!);
      // Never over an answer that is being read aloud.
      if (words && !speechSynthesis.speaking) speechSynthesis.speak(words);
      if (turn + 1 < CALLS.length) timer = setTimeout(() => call(turn + 1), AGAIN_MS);
    };
    const change = () => { back(); if (document.hidden) timer = setTimeout(() => call(0), FIRST_MS); };
    document.addEventListener("visibilitychange", change);
    return () => { document.removeEventListener("visibilitychange", change); back(); };
  }, [on]);
}
