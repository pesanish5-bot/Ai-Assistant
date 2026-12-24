import assert from "node:assert/strict";
import test from "node:test";
import { distraction, MAX_STUDY_MS, StudyMode, studyModeWish, type FrontWindow } from "../core/studyMode.ts";

type News = Parameters<Parameters<ConstructorParameters<typeof StudyMode>[0]["eyes"]>[1]>[0];
const YOUTUBE = { app: "brave", title: "Funny cats - YouTube - Brave" };
const NOTES = { app: "msedge", title: "Unit 4.pdf - Microsoft Edge" };

function fixture() {
  const clock = { now: 1_000_000_000 };
  const said: string[] = [];
  const eyes = { open: 0, closed: 0, sign: "", news: (_: News) => {} };
  const mode = new StudyMode({
    eyes: (sign, onNews) => { eyes.open++; eyes.sign = sign; eyes.news = onNews; return { close: () => { eyes.closed++; } }; },
    about: () => ({ subject: "Statics", when: "in 5 days", words: ["Statics", "Beams"] }), tell: async text => { said.push(text); }, now: () => clock.now,
  });
  const watch = (front: FrontWindow, seconds: number) => { for (let i = 0; i < seconds; i += 2) { clock.now += 2_000; eyes.news(front); } };
  return { mode, clock, said, eyes, watch };
}

test("what pulls away is told apart from what teaches", () => {
  const words = ["Statics", "Binomial"];
  for (const title of ["YouTube - Brave", "(3) Funny cats - YouTube - Brave", "Instagram - Brave", "Home / X - Brave", "Netflix - Brave"]) assert.ok(distraction({ app: "brave", title }, words), title);
  for (const title of ["Binomial made easy - YouTube - Brave", "Lecture 12 - YouTube - Brave", "YouTube Music - Brave", "Bakshi HUD [Local] - Brave", "How YouTube works.pdf - Brave", "New Tab - Brave"]) {
    assert.equal(distraction({ app: "brave", title }, words), undefined, title);
  }
  for (const title of ["How to embed a YouTube video - Stack Overflow - Google Chrome", "Continuity on X - Mathematics Stack Exchange - Brave", "प्रायिकता कक्षा 12 - YouTube - Brave", "Gauss law | Physics Wallah - YouTube - Brave"]) {
    assert.equal(distraction({ app: "chrome", title }, []), undefined, title);
  }
  assert.equal(distraction({ app: "brave", title: "DBMS in Hindi - YouTube - Brave" }, ["DBMS"]), undefined);
  assert.equal(distraction({ app: "brave", title: "Random variable made simple - YouTube - Brave" }, ["Random variables"]), undefined);
  for (const title of ["Avengers ending explained - YouTube - Brave", "Of course I still love you - YouTube - Brave", "Random funny moments - YouTube - Brave", "Cats - YouTube and 3 more pages - Riya - Microsoft\u200b Edge", "Riya on X: \"hello\" / X - Brave", "Facebook - Brave"]) {
    assert.ok(distraction({ app: "msedge", title }, ["Random variables"]), title);
  }
  assert.equal(distraction({ app: "winword", title: "YouTube essay - Word" }, words), undefined, "a document is not the site");
  assert.equal(distraction({ app: "VALORANT-Win64-Shipping", title: "VALORANT" }, words), "a game");
});

test("it starts and ends by what is said, not by a question about it", () => {
  for (const yes of ["So, now that you know what is going to come in my exam, so can you start studying now?", "let's study", "Okay, let's continue studying", "पढ़ाई शुरू करते हैं"]) assert.equal(studyModeWish(yes), "begin", yes);
  for (const yes of ["study mode", "turn on study mode please", "स्टडी मोड"]) assert.equal(studyModeWish(yes), "named", yes);
  for (const no of ["When should I start studying?", "What is study mode?", "I am studying mechanical engineering", "explain the break statement", "tell me about study mode"]) assert.equal(studyModeWish(no), undefined, no);
  for (const end of ["stop study mode", "turn off study mode", "I'm done studying", "that's enough for today"]) assert.equal(studyModeWish(end), "end", end);
  for (const pause of ["I need a 5 minute break", "let me take a short break", "break"]) assert.equal(studyModeWish(pause), "break", pause);
});

test("everyday sentences do not switch it (second review, 2026-12-24)", () => {
  for (const nothing of ["I have finished studying unit 3, what's next?", "Let's finish studying unit 3", "Don't stop the lesson", "Is that all for today's plan?", "How do I stop study mode?", "I want to break this sum into steps",
    "Do I need to break it into partial fractions?", "What does break for a loop do?", "I don't need a break", "ब्रेक लगाने पर बल क्या होगा", "Remind me to start studying at 6 pm", "I will start studying tomorrow", "Can study mode see my screen?",
    "पढ़ाई शुरू नहीं करनी", "Study mode is a nice idea", "I'm not back yet", "स्टडी मोड बंद मत करो", "don't stop study mode", "I don't want to stop study mode", "start study mode tomorrow", "let's start studying at 6", "I need a break statement here", "स्टडी मोड क्या है"]) assert.equal(studyModeWish(nothing), undefined, nothing);
  for (const end of ["स्टडी मोड बंद करो", "স্টাডি মোড বন্ধ করো", "I don't want study mode", "I don't need study mode anymore", "is study mode still on? turn it off", "I'm done with study mode", "turn study mode off", "study mode band karo", "cancel study mode", "please close study mode", "can we stop studying now?", "that is enough for today"]) assert.equal(studyModeWish(end), "end", end);
  for (const pause of ["pause study mode", "break please", "take five minutes break", "let's have a break after this question", "let me take a break until 5", "can I take a 10 minute break?", "I need break", "10 मिनट का ब्रेक", "ब्रेक चाहिए", "ব্রেক নিতে চাই"]) assert.equal(studyModeWish(pause), "break", pause);
  for (const on of ["go into study mode", "start study mode and close YouTube", "start study mode, I want to finish unit 3", "start study mode, I'm done with dinner", "I want study mode", "put me in study mode", "Hello Bakshi, study mode", "turn study mode on", "स्टडी मोड चालू करो", "can you turn on study mode?", "okay Bakshi, study mode please"]) assert.equal(studyModeWish(on), "named", on);
  for (const begin of ["पढ\u093Cाई शुरू करते हैं", "प\u095Dाई शुरू करते हैं", "I will start studying now", "let's study for tomorrow's exam", "let's start studying because my exam is tomorrow", "let's continue studying after the break"]) assert.equal(studyModeWish(begin), "begin", begin);
});

test("a break takes as long as they said", () => {
  for (const [say, minutes] of [["take five minutes break", 5], ["break for half an hour", 30], ["I need a 15 minute break", 15], ["break", 10]] as const) {
    const { mode, said, watch } = fixture();
    mode.hear("study mode");
    mode.hear(say);
    watch(NOTES, minutes * 60 - 10);
    assert.equal(said.length, 0, say);
    watch(NOTES, 14);
    assert.equal(said.length, 1, say);
  }
});

test("a glance at the notes does not end a slip", () => {
  const { mode, said, watch } = fixture();
  mode.hear("study mode");
  for (let i = 0; i < 30; i++) { watch(YOUTUBE, 110); watch(NOTES, 4); }
  assert.equal(said.length, 6);
  const { mode: other, said: calls, watch: see } = fixture();
  other.hear("study mode");
  for (let i = 0; i < 20; i++) { see(YOUTUBE, 18); see(NOTES, 2); }
  assert.ok(calls.length >= 2);
});

test("a slip is called back kindly, then firmly, and not for ever; a quick look is not a slip", () => {
  const { mode, said, eyes, watch } = fixture();
  mode.hear("let's start studying");
  mode.hear("let's start studying");
  assert.equal(eyes.open, 1);
  assert.equal(eyes.sign, "Study mode: Statics");
  assert.match(mode.note(), /It started with this message.*only at the name of the window/);
  watch(NOTES, 60);
  watch(YOUTUBE, 16);
  watch(NOTES, 10);
  assert.deepEqual(said, []);
  watch(YOUTUBE, 24);
  assert.deepEqual(said, ["Hey, YouTube is open. We were studying Statics, the exam is in 5 days. Come back?"]);
  watch(YOUTUBE, 110);
  assert.match(said[1]!, /still on YouTube, 2 minutes/);
  watch(YOUTUBE, 3_600);
  assert.equal(said.length, 6);
  assert.match(said[5]!, /stop calling now, it is your choice/);
  watch(NOTES, 90);
  watch(YOUTUBE, 24);
  assert.match(said[6]!, /^Hey, YouTube is open/);
  assert.match(mode.note(), /pulled away 2 times, 6\d minutes in all/);
});

test("a break is left alone and then ends; Stop ends it and it is not switched back on by itself", () => {
  const { mode, said, eyes, watch, clock } = fixture();
  mode.hear("study mode");
  mode.hear("I need a 5 minute break");
  assert.equal(mode.view()?.onBreak, true);
  watch(YOUTUBE, 290);
  assert.deepEqual(said, []);
  watch(NOTES, 14);
  assert.deepEqual(said, ["Break is over. Come, let's go back to Statics."]);
  eyes.news("stopped");
  assert.equal(mode.view(), null);
  assert.equal(eyes.closed, 1);
  assert.match(said[1]!, /Study mode is off\. It ran 5 minutes, without one slip/);
  mode.hear("let's continue studying");
  assert.equal(mode.view(), null, "they switched it off");
  mode.hear("study mode on");
  assert.equal(eyes.open, 2);
  mode.hear("stop study mode");
  assert.match(mode.note(), /just ended/);
  clock.now += 60_000;
  assert.equal(mode.note(), "");
});

test("a locked PC, a broken helper and a very long day end it", () => {
  for (const news of ["locked", "broken"] as const) {
    const { mode, said, eyes } = fixture();
    mode.hear("study mode");
    eyes.news(news);
    assert.equal(mode.view(), null);
    assert.equal(said.length, 1);
  }
  const { mode, eyes, clock } = fixture();
  mode.hear("study mode");
  clock.now += MAX_STUDY_MS;
  eyes.news(NOTES);
  assert.equal(mode.view(), null);
});
