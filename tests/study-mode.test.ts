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
