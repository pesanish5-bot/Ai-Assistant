import assert from "node:assert/strict";
import { test } from "node:test";
import { AskTwice, asksToRemember, rulesToForget, withoutClaims } from "../core/remember.ts";

test("what someone asks to remember is found in their own words, and nothing else is", () => {
  for (const said of [
    "when i say the previous one i mean your previous question not the one in the notes and remember that",
    "no not that chapter, ohk from next time remember to tell me befor you leave a chapter",
    "we did not finish this always remember never give a result without its steps",
    "Remember, I like two examples.", "I want you to remember my lab is on Monday", "Can you remember that I like tables?",
    "From now on answer in Hindi", "yaad rakhna, pehle formula batao", "हमेशा याद रखना, पहले सूत्र बताओ", "মনে রাখবে, আগে সূত্র বলবে",
  ]) assert.equal(asksToRemember(said), said);
  assert.equal(asksToRemember("What is a join? Explain the formula first. Remember this."), "Explain the formula first. Remember this.");
  for (const said of ["I can't remember this formula", "How do I remember the unit circle?", "Do you remember my exam?", "What should I remember for the exam", "I want to read and remember this", "I always remember this one", "remember when we did joins", "Remember this", "a trick to remember the order", "next question",
    `Remember ${"x ".repeat(200)}`]) assert.equal(asksToRemember(said), undefined, said);
});

test("a change comes only after two warnings and two plain yeses in the same chat", () => {
  let done = 0;
  const ask = new AskTwice();
  const start = () => ask.start("a", [{ what: "the rule “Go slowly” is deleted", run: () => { done++; } }]);
  assert.match(start(), /Go slowly.*Nothing is changed yet/);
  assert.match(ask.hear("a", "yes")!, /^Last check: the rule “Go slowly”/);
  assert.equal(done, 0);
  assert.equal(ask.hear("a", "Yes, do it"), "Done: the rule “Go slowly” is deleted.");
  assert.equal(done, 1);
  assert.equal(ask.hear("a", "yes"), undefined, "nothing waits any more");
  for (const answers of [["no"], ["yes", "no wait"], ["teach me joins", "yes"], ["yes", "is that really wise?", "yes"], ["not sure", "yes"], ["yes, but first explain me what a rule is here", "yes"]]) { start(); for (const said of answers) ask.hear("a", said); }
  start();
  assert.equal(ask.hear("b", "yes"), undefined, "a yes in another chat is about something else");
  assert.equal(done, 1);
  ask.start(undefined, [{ what: "x", run: () => { throw new Error("gone"); } }]);
  ask.named("new");
  ask.hear("new", "yes");
  assert.match(ask.hear("new", "yes")!, /didn't work/);
});

test("while a change waits for a yes, the answer does not say it is done, and the lesson stays whole", () => {
  assert.equal(withoutClaims("Done. I have removed that saved tutorial question rule.\n\nWhat topic comes next?"), "What topic comes next?");
  assert.equal(withoutClaims("I've updated your exam date. Your DBMS exam has been moved to 14 January! Shall we start?"), "Shall we start?");
  const lesson = "A row is deleted with DELETE. The pointer is moved.\n\n```\nI removed x.\n```\n\nIs any step unclear?";
  assert.equal(withoutClaims(lesson), lesson);
  assert.equal(withoutClaims("Done!"), "");
});

test("a plain order to forget a rule is found without the model, and lesson talk is not", () => {
  const rules = ["In a lesson, explain the method and its formula first.", "Use tables.", "Always give me the formula first."];
  assert.deepEqual(rulesToForget("Forget the rule about the formula", rules), [rules[2]]);
  assert.deepEqual(rulesToForget("bro please delete the rule about tables", rules), [rules[1]]);
  assert.deepEqual(rulesToForget("tables wala rule hata do", rules), [rules[1]]);
  assert.deepEqual(rulesToForget("remove that rule", rules), [rules[2]]);
  assert.deepEqual(rulesToForget("forget all the rules", rules), rules);
  for (const said of ["Don't forget the rule about tables", "I forget the rule of total probability", "I always forget the rule about tables", "Forget the rule of total probability", "Teach me the product rule", "what is the rule about tables?", "forget it, next question"]) assert.deepEqual(rulesToForget(said, rules), [], said);
});
