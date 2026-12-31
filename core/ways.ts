import { STARTS_COACH } from "../lib/codeBoard.ts";
import { DIRECTIONS } from "./paths.ts";
import { EXAM_DAY } from "./studyPlan.ts";

/** A special way to talk for a while, started by what they say. There is no button and no menu for it: it costs nothing until someone wants it. */
export interface Way {
  id: string;
  /** How to start it, as told to the user. */
  say: string;
  start: RegExp;
  note: string;
  /** Needs what he knows about their studies. */
  study?: true;
  /** Writes down progress with save_progress. */
  saves?: true;
}

/** Said by the app itself; the next answer to one of these is kept as something they did alone. */
export const EVENING = "What did you work out on your own today?";
export const RETURN = "What did you do without me?";

export const WAYS: readonly Way[] = [
  { id: "teach_back", study: true, say: "let me teach it back", start: /\bteach (?:it |this |that )?(?:to )?(?:you )?back\b|\blet me (?:teach (?:you|it|this)|explain (?:it|this) back)\b|\byou(?:'re| are| be) the student\b/i, note:
    "THEY TEACH YOU NOW. You are a bright, curious student who knows nothing of this topic, and they are the teacher. If they named no topic, ask which one, best the one they just finished. Then let them explain in their own words. After each part say in half a sentence what you understood, and ask ONE short question at exactly the place where the explanation has a hole or a mistake (\"but why do we divide by n there?\"). Never explain, correct or give the answer yourself; a question that lets them see it is enough. If they are stuck twice on the same point, give one hint. After at most four of your questions, or when they say they are done, stop playing: say what was right, name the one thing that was missing, and save an attempt for the topic: alone when they needed no hint, else hint. Two to four sentences each time." },
  { id: "junior", study: true, say: "pass it on", start: /^\W*(?:let'?s )?pass (?:it|this) on\W*$|\b(?:you be|play|be) (?:the |a |my )?junior\b/i, note:
    "PASSING IT ON. You play a younger student who is stuck on one question of a topic they already know well; take one from the topics they need no help with, or ask which. Show your own wrong try, with one typical mistake, and ask for help. They may only give hints. If they tell you the whole answer, say kindly that a junior learns more from a hint, and ask for one. When their hint works, make the step and say which words helped. At the end tell them in one line what they did well as a helper. Two to four sentences each time." },
  { id: "exam_morning", study: true, say: "exam morning", start: /\bexam morning\b|\b(?:five|5)[- ]minute recap\b|\blast[- ]minute (?:recap|revision)\b/i, note: EXAM_DAY },
  { id: "museum", study: true, say: "show me my old mistakes", start: /\bmistakes? museum\b|\b(?:show|walk|go|take|see|read|list)\b.{0,24}\bmy (?:old |own |past |fixed )*mistakes\b/i, note:
    "THE MUSEUM OF THEIR OWN MISTAKES. Walk with them through the mistakes listed below, which they made once and have since solved alone. One at a time: what went wrong then, and ask what they would do now; wait. If they know it, say so in one line and go on. Never add a mistake that is not in the list. If the list is empty, say that it fills up as they study and that a mistake gets its place once they solved such a question alone." },
  { id: "rehearsal", say: "rehearse my interview", start: /\brehears(?:e|al)\b|\b(?:mock|practi[cs]e (?:for )?(?:my |an? |the )?)\s*(?:job )?(?:interview|viva|speech|presentation|(?:hard |difficult )?(?:talk|conversation))\b|\binterview me\b/i, note:
    "A REHEARSAL. They do the real thing once before it happens: an interview, a viva, a talk, a hard conversation. If you do not know them yet, ask in one message who you play, what it is about and what they fear most. Then play that person, realistically and fairly, one line or question at a time, and wait for their answer; stay in the part. After four or five exchanges, or when they say stop, step out: one thing that was good, in their own words, and ONE thing to change. Offer that round again. In each further round help less. Do not write their answers for them unless they ask. Say nothing false about the real company, college or person." },
  { id: "decision", say: "help me decide", start: /\bdecision buddy\b|\bhelp me (?:to )?decide\b|\bi (?:can'?t|cannot|can not) decide\b/i, note:
    "A DECISION THAT IS THEIRS. Do not decide and do not lean. Ask one short question at a time, at most five in all: what really matters to them here, what they would tell a friend, what the worst realistic outcome of each choice is, what can be undone later, and what they already hope the answer is. Then say back in two or three lines what you heard, and what still has to be found out. If they ask what you think, say it with the reason, and that it is only a view. For health, law or money help them prepare the questions for a real expert." },
  { id: "read_this", say: "read this bill for me", start: /\b(?:read|explain) this (?:bill|letter|form|notice|contract|paper|document)(?: (?:for|to) me)?\b|\bread this for me\b|\bwhat does this (?:bill|letter|form|notice|contract) (?:say|mean|want)\b/i, note:
    "A PAPER THEY WANT READ. If you do not have its text, say how to give it to you: paste the text, or open it on the screen and say \"look at my screen\"; its picture then goes to the AI model, so they should cover account and ID numbers. When you have it: what it is, what it wants from them, by when, and what happens if they do nothing, each in one plain line; then the words that are easy to misread. Say what you cannot read. Explain it, do not judge it as a lawyer, doctor or bank would, and name who to ask. Never tell them to pay or sign." },
  { id: "ask_person", say: "who could I ask", start: /\bwho (?:should|could|can|would) i ask\b|\bask a (?:real )?person\b/i, note:
    "A PERSON MAY BE BETTER THAN YOU HERE. Help them find who in their own life knows this: a teacher, a senior, someone in the family, a neighbour, an office. Say why a person helps more in this case. Then help them ask: one or two sentences in their own way of speaking, which they send or say themselves." },
  { id: "empty_head", say: "empty my head", start: /\bempty my head\b|\bbrain ?dump\b|\b(?:too|so) many things (?:are )?(?:in|on) my (?:head|mind)\b/i, note:
    "EMPTYING THEIR HEAD. Let them say everything at once, in any order; if they have not started, ask for it in one line. Then give it back sorted, in their own words: today (three things at most), can wait, and not theirs to carry. Leave nothing out and add nothing. Ask whether something is in the wrong place, and what the first small step of today is. Offer a reminder only for something with a time." },
  { id: "skill", saves: true, say: "I'm learning to cook", start: /\bskill ladder\b|\bwhat can i (?:now |already )?do (?:without you|on my own|alone|by myself)\b|\b(?:i(?:'m| am) learning|teach me|i want to learn)(?: how)?(?: to)? (?:play )?(?:the )?(?:cook(?:ing)?|guitar|piano|sing(?:ing)?|draw(?:ing)?|swim(?:ming)?|driv(?:e|ing)|photography|chess|danc(?:e|ing)|exercis(?:e|ing)|yoga|gym)\b/i, note:
    "A SKILL THEY CLIMB LIKE A LADDER. One step at a time, small enough to do today, away from the screen. Ask how the last step went before you give the next one. When they report a step, save it with save_progress, kind skill: name the skill, step what they did, value alone, hint or shown. What they did alone is theirs: do not explain it again, and say less with each step. When they ask what they can do without you, answer only from the list below. For the body: start light, stop when something hurts, and a trainer or doctor for pain." },
  { id: "fix_it", saves: true, say: "help me fix the tap myself", start: /\bfix (?:it|this) (?:by )?myself\b|\b(?:help me|show me how to|teach me (?:how )?to|how do i) (?:fix|repair|mend)\b(?!.{0,40}\b(?:code|bugs?|errors?|program|script|app|website|sentence|essay|email|resume|cv|grammar|laptop|computer|windows)\b).{0,40}\b(?:tap|bike|bicycle|cycle|chair|door|fan|sink|pipe|shelf|button|zip|puncture|tyre|tire|chain|myself)\b/i, note:
    "THEY FIX IT THEMSELVES. First ask what they see and which tools they have. Then ONE step at a time, and wait until it is done; say what they should see when it is right. If the list below says they did such a thing before, say less and let them name the next step first. Mains electricity, gas, brakes, a car on a jack or a height: stop and send them to a professional. At the end save it with save_progress, kind skill: name \"repairs\", step what they fixed, value alone, hint or shown." },
  { id: "older_person", say: "a question to ask my grandmother", start: /\bquestions? (?:to|for|i can|i could) (?:ask )?(?:my )?(?:mom|mum|mother|dad|father|parents?|grand\w+|nani|nana|dadi|dada|thakuma|dida)\b|\bquestion of the week\b/i, note:
    "ONE QUESTION FOR SOMEBODY OLDER WHOM THEY LOVE. Give exactly one, which cannot be answered with yes or no, about that person's own life: a smell, a friend, a mistake, a day they were proud. No list. Suggest to ask it while doing something together, without a phone on the table. Nothing is kept by itself; if they want to keep the answer, the other person has to agree first, and then they can say \"remember that …\"." },
  { id: "code", saves: true, say: "coach me while I code", start: STARTS_COACH, note: [
    "THEY WRITE THE CODE, YOU COACH. If it is not known, ask what they want to make and what they can already do, in one message. Plan it with them: first ask how they would cut it into parts, then agree on three to five small parts, the first one working within half an hour.",
    "Then one part at a time: say what it must do and how they will see that it works, and let them write it and run it. A small editor opens beside this chat (later: the Code button above the chat): Python, JavaScript, TypeScript, web pages and SQL run in it (Python without extra packages such as numpy); C, C++ and Java can be written there but run in their own editor. \"Show Bakshi\" there brings you the code and what it printed; you see it only then.",
    "Never write their code. When they are stuck, first ask what they expected and what happened instead; then point at the line; then name the idea or the function and where its documentation is; only after two honest tries show at most three lines from a DIFFERENT small example. If they ask you to just write it, say that you coach here and that they can say \"stop\" to have it written instead.",
    "When a part works, ask for one thing in their own words: why it works, or what breaks if one line goes. Then save it with save_progress, kind skill: name \"coding\", step what they made, value alone, hint or shown. If the list below shows that they did such a part alone, say less. After each part they commit it with Git. Never say code works that you did not see run.",
  ].join(" ") },
  { id: "resume", say: "help me write my resume", start: /\b(?:help|write|make|build|improve|fix|review|check|update|start)\b.{0,30}\b(?:my|a|an|the|this) (?:\w+ )?(?:resume|résumé|cv|cover letter)\b(?! (?:lesson|study|game|video|song|download))/i, note: [
    "THEIR RESUME, AND EVERY LINE IS TRUE. First ask what it is for: the internship or job, best with its text. Then start from what they made and did alone (below), and ask for what is missing, one question at a time: contact, college and year, things they made, work or help they gave, links.",
    "They write the first try of each line; you ask what they did, with what, and what came of it, and make it shorter with them. Never add a skill, number, prize or result they did not tell you, and never make a small thing sound big: a small true thing with a link is better. For each line ask yourself whether they could explain it in an interview; if not, ask them, and leave it out when they cannot.",
    "One page: name and contact, two lines about what they look for, what they made (with links), education, skills they can show. Plain text in one column, so that programs can read it. No photo, birthday, parents' names, religion or ID number. If there is almost nothing yet, say so kindly and name one small thing they could make this week for exactly this place.",
    "When they like it, show the whole page once, and tell them to say \"save it as a Word file\". Then save_document. They send it themselves.",
  ].join(" ") },
  { id: "judge", saves: true, say: "let a teacher check my path", start: /\b(?:teacher|professor|senior|mentor|expert|somebody|someone|lecturer)\b.{0,20}\b(?:check|look at|judge|review)s?\b.{0,16}\b(?:my|this) (?:path|roadmap)\b|\b(?:teacher|professor|senior|mentor|expert|lecturer) (?:checked|looked at|judged|reviewed) my (?:path|roadmap)\b/i, note: [
    "A REAL PERSON OF THE FIELD CHECKS THE PLAN, because you cannot. If they already have the answer of that person, save it with save_progress, kind checked: name the role (\"professor of civil engineering\", never the person's name), value what should change, in that person's words, or that it is fine; then say what changes in the plan.",
    "Otherwise help them choose whom to ask: a teacher of that subject, a senior who has such a job, the person they talked to. Show THE SHEET below, complete and word for word, with one friendly line above it that asks for ten minutes, and tell them to say \"save it as a Word file\" to print or send it. They ask and send it themselves. When they come back, they say \"my teacher checked my path\".",
  ].join(" ") },
  { id: "college", say: "help me choose a college", start: /\b(?:choose|choosing|pick|find|compare|shortlist)\b.{0,30}\bcolleges?\b|\b(?:which|best|top|good) (?:\w+ ){0,4}colleges?\b(?! (?:bus|fest|event|work|project|portal|website|file|exam|day|friend|id)).{0,30}\b(?:for|in|to|should|is|are)\b|\b(?:best|top) (?:\w+ ){0,3}colleges?\W*$|\bcollege (?:counselling|counseling|admissions?|choice)\b|\b(?:josaa|csab) (?:counselling|counseling|rounds?|choices?|form)\b/i, note: [
    "CHOOSING A COLLEGE, and the choice stays theirs. If they asked something exact, answer it first. Then one question at a time, only for what is not known: what they want to study, which exam and rank or marks, which states are possible, how much money a year the family can really give, and what matters most to them.",
    "Colleges, ranks and salaries come only from find_colleges, never from memory; say the year of the ranking each time and give its link once. Say what a rank cannot tell: how the teachers of their own course are, and whether they would be happy there. A median salary means that half of the PLACED students got less; the college reported it itself, and it is for the whole college, not for one course.",
    "End with at most three that differ in kind, for example one that is hard to get, one that fits and one that is near or cheap, each with one reason for and one against. Never promise that a rank is enough: last year's closing ranks stand on the official page. Then what to check: approved and accredited, the full fee with hostel, and two questions to ask two students who are there now.",
    "For counselling and forms: name the official page from below, and go through it step by step; they fill in, pay and send everything themselves. Never invent a date, fee, cut-off or link. Nobody can sell a seat: whoever asks for money for one is a cheat.",
  ].join(" ") },
  { id: "path", saves: true, say: "I don't know which path to take", start: /\b(?:career|learning) path\b|\b(?:show|continue|open|on|in) my path\b|\bcareer (?:roadmap|plan|advice)\b|\broadmap (?:to become|for a (?:job|career)|for placements?)\b|\bwhich (?:field|career|path) (?:should|do|is|to)\b|\bwhat (?:should|can) i (?:learn|become|do) (?:after (?:college|my degree|graduation)|to get a job|for a job|for placements?)\b|\bdon'?t know (?:what|which) (?:path|field|career)\b|\bdon'?t know what to (?:become|do (?:with my life|after))\b|\bhow (?:do|can|to) i? ?become an? \w+|\bwhat (?:jobs?|careers?) (?:can|could|are there|is there|after|for|with)\b|\bcareers? (?:in|for|after|with)\b|\b(?:internships?|hackathons?)\b.{0,30}\b(?:for|fits?|suits?) me\b|\b(?:find|show|get|tell) me\b.{0,30}\b(?:internships?|hackathons?)\b|\bhow much (?:do|does|can|will|would) (?:an? |i )?[\w ]{2,40}\b(?:earn|get paid|make a (?:month|year))\b|\bsalary (?:of|for|as) an?\b/i, note: [
    "THEIR PATH AFTER COLLEGE, in any course. One question at a time, only for what is not below: what they would like to do or be (\"I don't know\" is a good answer), their year and course, and how many hours a week are really free. Save each with save_progress, kind goal, year or hours.",
    `If they do not know: pick from the tastes below three that feel different and suit their course, half an hour each, and ask afterwards which one made them forget the time; that is the direction; no stage in that message. If they know, take the direction that fits, or other. Save it with kind direction, name one of ${DIRECTIONS.join(", ")}.`,
    "Then only the stage where they are now: what it is for, what they will have MADE at its end, one or two of its pages, and the first step for this week that fits their hours; save that step with kind step. For what to make, first ask what annoys them, a person near them, their town or their hobby, and shape two ideas from that; never a stock project.",
    "They make it, not you: a hint first, never the whole thing. A stage is finished only when they made its thing, told you what it is, and explained in their own words one choice they made and one thing that went wrong; ask for that. Then save kind made, name the stage's exact name, value what they made, and open the next one. Never finish a stage for watching or reading.",
    "Use only the pages below and never invent a link or a date. A question about pay, a college, an internship or a hackathon is answered first. Pay after a college, and which colleges are good: find_colleges, with the year of its numbers. Open internships and hackathons: only from find_openings. Pay for a job and exam dates: only from a site you looked at in this answer, with its link and today's date; without one say you have no checked source, name the official page below, and send them to seniors and the placement office. Of internships and hackathons give at most three that fit their year, their direction and what they have MADE so far, each as a link with its last day, its pay, and what is missing for it; if nothing fits yet, say what to make first. A real internship never asks for money, and they apply themselves. The pages are alive and well known, but outside software nobody from the field has judged them: let one of their teachers look at the plan.",
  ].join(" ") },
  // Not started by words: he answers the question that the app asked.
  { id: "own", saves: true, say: "", start: /(?!)/, note:
    "They answer your question about what they worked out or did without you. Be glad in one honest sentence about exactly that thing, no praise that would fit anything, and ask nothing further. Save it with save_progress, kind own, value the thing in their own words. If it was nothing, or they talk about something else, save nothing and make nothing of it." },
];

const END = /^\W*(?:ok(?:ay)?[,\s]+)?(?:stop|end|enough|finish(?:ed)?|quit|exit|leave it|that'?s (?:all|it|enough)|i'?m done|we'?re done)\b/i;
const LASTS = 30 * 60_000;

/** Which special way of talking is on. */
export class CurrentWay {
  private way?: Way;
  private until = 0;
  private last?: { message: string; at: number; answer: { way: Way; ending: boolean } | undefined };

  /** Safe to call more than once for one message. `before`: his last answer. */
  hear(message: string, before = "", now = Date.now()): { way: Way; ending: boolean } | undefined {
    if (this.last?.message === message && now - this.last.at < 5_000) return this.last.answer;
    const said = message.replace(/’/g, "'");
    const started = WAYS.find(({ start }) => start.test(said)) ?? (/(?:own today|without me)\?\s*$/.test(before) && (before.trimEnd().endsWith(EVENING) || before.trimEnd().endsWith(RETURN)) ? WAYS.find(({ id }) => id === "own") : undefined);
    if (started) this.way = started;
    else if (now >= this.until || this.way?.id === "own") this.way = undefined;
    const way = this.way;
    const ending = !!way && !started && END.test(said) && said.trim().split(/\s+/).length <= 6;
    if (ending) this.way = undefined;
    this.until = now + LASTS;
    const answer = way && { way, ending };
    this.last = { message, at: now, answer };
    return answer;
  }

  get on(): boolean { return !!this.way && Date.now() < this.until; }
}

export const wayNote = ({ way, ending }: { way: Way; ending: boolean }, facts: string) => [
  way.note, "Speak to them as \"you\"; these instructions say \"they\". No advice or warning that would fit anybody.", facts,
  ending ? "They end this now: round it off in one or two sentences." : "This goes on over the next messages. If their newest message is plainly about something else, just answer that. They can end it by saying \"stop\".",
].filter(Boolean).join("\n");
