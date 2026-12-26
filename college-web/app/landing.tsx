"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { FaceState } from "../../lib/faceState.ts";
import type { OrbSceneApi } from "../../lib/orbScene.ts";
import { call, said } from "./call.ts";
import "./landing.css";

/** A made-up example: what somebody asks, and how Bakshi begins. */
const TALK = {
  mix: { name: "Hinglish", you: "यार, Bayes theorem समझ में नहीं आया।", reply: "कोई बात नहीं। पहले formula देखते हैं, फिर एक छोटा example.", lang: "hi" },
  en: { name: "English", you: "I don't understand Bayes' theorem.", reply: "No problem. First the formula, then one small example.", lang: "en" },
  hi: { name: "हिन्दी", you: "मुझे बेज़ प्रमेय समझ नहीं आया।", reply: "कोई बात नहीं। पहले सूत्र देखते हैं, फिर एक छोटा उदाहरण।", lang: "hi" },
  bn: { name: "বাংলা", you: "বেইজের উপপাদ্যটা বুঝতে পারিনি।", reply: "কোনো সমস্যা নেই। আগে সূত্রটা দেখি, তারপর একটা ছোট উদাহরণ।", lang: "bn" },
} as const;
type Language = keyof typeof TALK;
const MOOD: Partial<Record<FaceState, string>> = { idle: "#35d6c2", listening: "#4ff09a", thinking: "#b9a4ff", speaking: "#8ccfff", authenticating: "#ffc46b" };

const TODAY = [
  "Ask about any subject, in English, Hindi or Bengali",
  "Talk to it, and it answers aloud",
  "Take a photo of a question",
  "Add your notes and old papers, and it names the page",
  "Get PDFs: solved questions, formulas, a mock exam",
  "Plan the days up to your exam",
];
const SOON = ["Bakshi for Windows: say it, and it does it on your PC", "Help with getting ready for a job", "Versions for business and money matters"];

/** The public page: the idea first, study mode as its first test, and a form to ask for an invite. */
export default function Landing({ inside = false }: { inside?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const orb = useRef<OrbSceneApi>(undefined);
  const override = useRef<FaceState>(undefined);
  const playing = useRef(0);
  const turn = useRef(0);
  const [demo, setDemo] = useState<{ who: string; line: string; lang: string }>({ who: "Tap it", line: "It answers with a short example.", lang: "en" });
  const [language, setLanguage] = useState<Language>("mix");
  const [tried, setTried] = useState<"right" | "wrong">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");

  // The orb swims to whichever resting place is nearest the middle of the screen. The page works without it.
  useEffect(() => {
    const page = root.current!;
    page.classList.add("js");
    const all = (selector: string) => [...page.querySelectorAll<HTMLElement>(selector)];
    const berth = page.querySelector<HTMLElement>(".berth")!;
    const berths = all("[data-berth]");
    const steps = all(".step");
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    let gone = false, frame = 0, state = "", last: HTMLElement | undefined, lastTop = 0, lastTime = 0;
    void import("../../lib/orbScene.ts").then(({ createOrbScene }) => {
      if (gone) return;
      orb.current = createOrbScene(page.querySelector<HTMLElement>(".sea")!, { anchor: berth });
      state = "";
    }).catch(() => page.classList.add("no-gl"));

    const follow = () => {
      const middle = innerHeight / 2;
      let best = berths[0]!, distance = Infinity;
      for (const place of berths) { const box = place.getBoundingClientRect(); const away = Math.abs(box.top + box.height / 2 - middle); if (box.width && away < distance) { distance = away; best = place; } }
      const box = best.getBoundingClientRect(), now = performance.now();
      // The orb eases toward its place (5.5 a second), so while the page scrolls it would trail and the words would cross it. Aim ahead by exactly that much.
      const moved = box.top - lastTop, k = 1 - Math.exp(-(calm.matches ? 30 : 5.5) * Math.min(.05, (now - lastTime) / 1000));
      const lead = best === last && k > 0 && Math.abs(moved) < innerHeight / 2 ? moved / k - moved : 0;
      if (override.current && best !== last && last && best !== berths[0]) override.current = undefined; // Scrolling away ends the example.
      last = best; lastTop = box.top; lastTime = now;
      berth.style.cssText = `width:${box.width}px;height:${box.height}px;transform:translate(${box.left}px,${box.top + lead}px)`;
      // On a phone the steps are stacked in one place: the last one to arrive is showing. Beside the orb, it is the one in the middle.
      const step = innerWidth < 821 ? steps.filter(entry => entry.getBoundingClientRect().top < innerHeight * .45).at(-1) : steps.find(entry => { const { top, bottom } = entry.getBoundingClientRect(); return top <= middle && bottom > middle; });
      for (const entry of steps) entry.classList.toggle("now", entry === step);
      if (best.classList.contains("stop")) page.querySelector(".mixed")!.classList.add("heard");
      const next = override.current ?? (best.classList.contains("steps-orb") ? step?.dataset.mood ?? "idle" : best.dataset.berth) as FaceState;
      if (next !== state) { state = next; orb.current?.setState(next); page.style.setProperty("--mood", MOOD[next] ?? MOOD.idle!); }
      const t = now / 1000;
      if (state === "listening" || state === "speaking") orb.current?.setAudioLevel(.32 + .3 * Math.sin(t * 7) * Math.sin(t * 2.3) + .18 * Math.sin(t * 13));
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => { gone = true; playing.current = -1; cancelAnimationFrame(frame); orb.current?.dispose(); orb.current = undefined; };
  }, []);

  async function example() {
    const me = playing.current = Math.max(0, playing.current) + 1;
    const { you, reply, lang } = TALK[(["mix", "bn", "en"] as const)[turn.current++ % 3]!];
    const lines: Array<[string, string, string, FaceState | undefined, number]> = [["You say", you, lang, "listening", 3000], ["Bakshi is thinking", "Bayes' theorem, from the start", "en", "thinking", 2200], ["Bakshi says", reply, lang, "speaking", 4200], ["Tap it again", "Next time in another language.", "en", undefined, 0]];
    for (const [who, line, spoken, mood, ms] of lines) {
      override.current = mood;
      setDemo({ who, line, lang: spoken });
      await new Promise(done => setTimeout(done, ms));
      if (me !== playing.current) return;
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      await call("/api/ask", { method: "POST", body: { ...fields, adult: fields.adult === "on", agree: fields.agree === "on" } });
      override.current = "speaking";
      setSent(String(fields.name).trim());
    } catch (problem) { setError(said(problem)); }
    setBusy(false);
  }

  const { you, reply, lang } = TALK[language];
  return (
    <div ref={root} className="landing">
      <a className="skip" href="#main">Skip to content</a>
      <div className="sea" aria-hidden="true" />
      <div className="berth" aria-hidden="true" />
      <header className="top">
        <a className="wordmark" href="#main">Bakshi</a>
        <nav aria-label="Main"><a href="#idea">The idea</a><a href="#study">Study mode</a><a href="#pc">On your PC</a></nav>
        <a className="pill" href={inside ? "/" : "/login"}>{inside ? "Open Bakshi" : "Sign in"}</a>
        <a className="pill pill--go wide" href="#invite">Ask for an invite</a>
      </header>

      <main id="main" tabIndex={-1}>
        <section className="hero">
          <div className="hero__words">
            <h1>AI that wants you to need it less.</h1>
            <p className="lead">Bakshi is an assistant with a heart. It helps you today so that tomorrow you can do it yourself.</p>
            <p><a className="pill pill--go pill--big" href="#invite">Ask for an invite</a></p>
          </div>
          <div className="hero__orb">
            <button className="touch" type="button" data-berth="idle" aria-label="Show a short example" onClick={example} />
            <p className="demo" aria-live="polite"><span id="demo-who">{demo.who}</span><span id="demo-line" lang={demo.lang}>{demo.line}</span></p>
          </div>
        </section>

        <section className="promise" id="idea">
          <div className="promise__orb" data-berth="idle" />
          <h2>AI got a brain. Nobody gave it a heart.</h2>
          <p className="lead">The more we ask AI, the less we do ourselves. So Bakshi doesn&apos;t count how often you come back. It is built to help you until you can do it alone, and then to step back.</p>
          <p className="small">Does it work? We don&apos;t know yet. A few people are trying it now, and study mode is the first test.</p>
        </section>

        <section className="request" id="study" aria-labelledby="study-title">
          <div className="request__orb"><div className="steps-orb" id="stage" data-berth="listening" /></div>
          <div className="request__steps">
            <div className="intro step" data-mood="idle">
              <h2 id="study-title">Study mode: follow one question.</h2>
              <div className="langs" role="group" aria-label="Language of the example">
                {(Object.keys(TALK) as Language[]).map(key => <button key={key} type="button" aria-pressed={key === language} lang={key === "mix" ? "en" : key} onClick={() => setLanguage(key)}>{TALK[key].name}</button>)}
              </div>
              <p className="small">A made-up example, not a recording.</p>
            </div>
            <article className="step" data-mood="listening">
              <h3>You ask.</h3>
              <p className="said" lang={lang}>{you}</p>
              <p>Type it, say it, or take a photo of the question.</p>
            </article>
            <article className="step" data-mood="thinking">
              <h3>It looks.</h3>
              <p className="meant">Your Unit 1 tutorial, page 2</p>
              <p>With your notes, it looks there first and names the page. Without them, it uses what it knows.</p>
            </article>
            <article className="step" data-mood="speaking">
              <h3>It explains.</h3>
              <p className="said" lang={lang}>{reply}</p>
              <p>One step at a time, with the reason for each step.</p>
            </article>
            <article className="step" data-mood="authenticating">
              <h3>Your turn.</h3>
              <div className="card">
                <p className="card__title">A bag has 3 red and 2 blue balls. You take one without looking. What is the chance that it&apos;s red?</p>
                <div className="card__buttons">
                  <button type="button" className="pill" aria-pressed={tried === "wrong"} onClick={() => setTried("wrong")}>3 out of 2</button>
                  <button type="button" className="pill" aria-pressed={tried === "right"} onClick={() => setTried("right")}>3 out of 5</button>
                </div>
                <p className="card__note" aria-live="polite">{tried === "right" ? "Yes: 3 red out of 5 balls. Next time you may not need to ask. That's the whole point." : tried === "wrong" ? "The 3 is right. Now count all the balls in the bag, not only the blue ones." : "Try it. Bakshi waits for your answer."}</p>
              </div>
            </article>
          </div>
        </section>

        <section className="mixed" aria-labelledby="mixed-title">
          <h2 id="mixed-title">Write the way you actually speak.</h2>
          <p className="sentence"><span className="line"><span>Bakshi,</span> <span lang="hi">कल exam है,</span></span> <span className="line"><span lang="bn">আজ</span> <span>revise</span> <span lang="bn">করি?</span><i className="stop" data-berth="listening" /></span></p>
          <p className="key"><span>English</span>, <span lang="hi">हिन्दी</span> and <span lang="bn">বাংলা</span> in one sentence: “Bakshi, the exam is tomorrow, shall I revise today?” When you talk instead of typing, you choose one language first.</p>
        </section>

        <section className="study" aria-labelledby="today-title">
          <div className="study__orb"><div data-berth="speaking" /></div>
          <div className="study__words">
            <h2 id="today-title">What works today</h2>
            <ul>{TODAY.map(line => <li key={line}>{line}</li>)}</ul>
            <div className="later"><h3>Coming soon</h3><ul>{SOON.map(line => <li key={line}>{line}</li>)}</ul></div>
          </div>
        </section>

        <section className="screen" id="pc" aria-labelledby="pc-title">
          <h2 id="pc-title">On the PC, it does things for you.</h2>
          <p className="lead">Say it, and Bakshi opens your apps, sets a reminder or finds a file. It asks before it changes anything. We use it ourselves; the download is coming soon.</p>
          <figure>
            <div className="window"><div className="window__orb" data-berth="idle" /><img src="/ui.webp" width={2160} height={1350} loading="lazy" alt="Bakshi's screen on Windows: the orb in the middle, with Today, Voice, Brain, Features, Browser and Checks around it, and a box to type in." /></div>
            <figcaption>The real Bakshi screen, with sample text. The orb is live here too.</figcaption>
          </figure>
        </section>

        <section className="join" id="invite" aria-labelledby="invite-title">
          <div className="join__words">
            <h2 id="invite-title">Try it with us.</h2>
            <p className="lead">Bakshi is invite-only right now, and free during this test. We invite a few people at a time, because we want to hear from every one of them.</p>
            <p>You can delete your account any time, with everything in it.</p>
            <div className="join__orb" data-berth="authenticating" />
          </div>
          {sent ? <div className="sent" role="status"><h3>Thank you, {sent}.</h3><p>Your request is on our list. When it&apos;s your turn, a person from Bakshi sends you your own link. That can take a few days.</p></div> : (
            <form onSubmit={submit}>
              <label className="field">Your name<input name="name" autoComplete="name" required minLength={2} maxLength={40} /></label>
              <label className="field">WhatsApp number or email<input name="contact" required maxLength={254} autoCapitalize="none" /></label>
              <label className="field">What do you study or work on?<input name="study" maxLength={120} required /></label>
              <label className="field">Who told you about Bakshi? (optional)<input name="heard" maxLength={80} /></label>
              <label className="trap" aria-hidden="true">Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label>
              <label className="check"><input type="checkbox" name="adult" required /><span>I am 18 or older.</span></label>
              <label className="check"><input type="checkbox" name="agree" required /><span>Bakshi may keep these details and write to me about the invite. I have read the <a href="/privacy">privacy notice</a>.</span></label>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="pill pill--go pill--big" type="submit" disabled={busy}>{busy ? "One moment…" : "Ask for an invite"}</button>
            </form>
          )}
        </section>
      </main>
      <footer><span>Bakshi. An AI with a heart, made in India.</span><nav aria-label="Footer"><a href="/privacy">Privacy</a><a href="/login">Sign in</a><a href="#main">Back to top</a></nav></footer>
    </div>
  );
}
