/**
 * The path for a college student who does not know where to go: stages, each ending in something they made.
 * Every page here was opened on the day below; no salaries, internships or rankings without a dated source.
 * shortcut: only computer science, until someone who knows another field picks its pages.
 */
export const PATH_CHECKED = "2026-12-31";
export const DIRECTIONS = ["web", "data", "mobile", "security", "systems"] as const;
export type Direction = typeof DIRECTIONS[number];

export interface Stage { name: string; make: string; pages: string[] }

const START: Stage[] = [
  { name: "First programs", make: "a small program that you or a friend really use, for example a counter for marks or money",
    pages: ["CS50x https://cs50.harvard.edu/x/", "The Python Tutorial https://docs.python.org/3/tutorial/"] },
  { name: "Work like a programmer", make: "that program on your own GitHub page, with a short text that a stranger understands",
    pages: ["Pro Git, the book https://git-scm.com/book/en/v2", "The Missing Semester https://missing.csail.mit.edu/", "First Contributions https://firstcontributions.github.io/"] },
];
const END: Stage = { name: "Show it", make: "one real application or competition entry, one talk with somebody who does this job, and what you changed after it",
  pages: ["Coding Interview University https://github.com/jwasham/coding-interview-university"] };

const MIDDLE: Record<Direction, Stage[]> = {
  web: [
    { name: "A page that works", make: "a site for a real person, shop or college club", pages: ["Learn web development, MDN https://developer.mozilla.org/en-US/docs/Learn_web_development"] },
    { name: "A site that remembers", make: "a small app with a database that five people use", pages: ["Full Stack Open https://fullstackopen.com/en/", "SQLBolt https://sqlbolt.com/"] },
  ],
  data: [
    { name: "Answer with data", make: "one page that answers a question you care about, from public data, with one honest chart", pages: ["Kaggle Learn https://www.kaggle.com/learn", "SQLBolt https://sqlbolt.com/"] },
    { name: "A model you can defend", make: "a model compared with a simple guess, and a list of where it is wrong", pages: ["scikit-learn, Getting Started https://scikit-learn.org/stable/getting_started.html", "Practical Deep Learning https://course.fast.ai/"] },
  ],
  mobile: [
    { name: "An app on your phone", make: "an app that runs on your own phone", pages: ["Android training https://developer.android.com/courses"] },
    { name: "An app others use", make: "a version that five people installed, with what they told you", pages: ["Android training https://developer.android.com/courses", "SQLBolt https://sqlbolt.com/"] },
  ],
  security: [
    { name: "How sites break", make: "ten solved labs, each with your own notes; only practise in such labs, never on a system that is not yours", pages: ["Web Security Academy https://portswigger.net/web-security"] },
    { name: "Mend your own", make: "a list of the holes you found and closed in a site you built yourself", pages: ["Web Security Academy https://portswigger.net/web-security", "Learn web development, MDN https://developer.mozilla.org/en-US/docs/Learn_web_development"] },
  ],
  systems: [
    { name: "Inside the machine", make: "a simple computer built up from logic gates, in the course's simulator", pages: ["Nand to Tetris https://www.nand2tetris.org/"] },
    { name: "Under the programs", make: "your own small shell or memory manager", pages: ["Operating Systems: Three Easy Pieces https://pages.cs.wisc.edu/~remzi/OSTEP/"] },
  ],
};

const isDirection = (value: string): value is Direction => (DIRECTIONS as readonly string[]).includes(value);
export const stagesOf = (direction: string): Stage[] => [...START, ...(isDirection(direction) ? [...MIDDLE[direction], END] : [])];

/** Half an hour each, for "I don't know": three that feel different. */
export const TASTES = [
  "web: change a small page and see it change (https://developer.mozilla.org/en-US/docs/Learn_web_development)",
  "data: the first Python lesson with real data (https://www.kaggle.com/learn)",
  "security: the first free lab (https://portswigger.net/web-security)",
];
