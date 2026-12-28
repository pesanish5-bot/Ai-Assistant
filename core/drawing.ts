import { plainMath } from "./plainMath.ts";
/**
 * Drawings in a lesson. The model only names the numbers; everything that is worked out or said about
 * them comes from here, so a picture never shows another result than the sum (owner, 2026-12-27).
 */
export type Five = [number, number, number, number, number];
export interface BoxSet { name: string; data?: number[]; five: Five; outliers: number[] }
export type Drawing =
  | { kind: "box"; title: string; sets: BoxSet[] }
  | { kind: "bars"; title: string; x: string; y: string; labels: string[]; values: number[] }
  | { kind: "normal"; title: string; mean: number; sd: number; from: number | null; to: number | null }
  | { kind: "points"; title: string; x: string; y: string; points: Array<[number, number]> }
  | { kind: "flow"; title: string; steps: string[]; loop: boolean };

/** Told to the teacher, on the PC and on the website. */
export const DRAWING = [
  "Draw instead of describing a drawing in words: whenever a picture explains it, and always when the question says draw, plot or graph. The app draws it step by step, says what each step means and lets the student move the values. Write the lines ```draw, then ONE JSON object, then ```. Give only the numbers; the app works out quartiles, outliers, areas and the best line itself. Kinds:",
  '{"kind":"box","data":[5,8,10,12]} or, only when the question gives the summary and no values (outliers are drawn from values alone), {"kind":"box","five":[10,20,30,40,60]} (minimum, Q1, median, Q3, maximum), or to compare {"kind":"box","groups":[{"name":"A","data":[1,2,3]},{"name":"B","data":[2,3,9]}]};',
  '{"kind":"bars","labels":["0-10","10-20"],"values":[4,8],"x":"Marks","y":"Students"} for frequencies, histograms and discrete distributions;',
  '{"kind":"normal","mean":50,"sd":10,"from":40,"to":60} for the bell curve, null for an open side;',
  '{"kind":"points","points":[[1,2],[2,4]],"x":"Hours","y":"Marks"} for scatter plots, correlation and regression;',
  '{"kind":"flow","steps":["Body","Right heart","Lungs","Left heart"],"loop":true} for a process, a cycle or an algorithm in any subject.',
  "Any of them can have a short \"title\". After the drawing write two or three sentences on how to read it, and never repeat its steps in words. Never draw what is still to be found by the student.",
].join(" ");

const MOST = 60;
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 1e9;
const numbers = (value: unknown, least: number, most = MOST): number[] | undefined => Array.isArray(value) && value.length >= least && value.length <= most && value.every(number) ? value : undefined;
const words = (value: unknown, most = 60) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, most) : "";

/** The value at a position in the sorted list; between two values the part of the way, as in the class notes. */
const at = (sorted: number[], position: number) => {
  const place = Math.min(Math.max(position, 1), sorted.length);
  const below = sorted[Math.floor(place) - 1]!;
  return below + (place - Math.floor(place)) * ((sorted[Math.floor(place)] ?? below) - below);
};

/** Quartiles at i(n + 1)/4. A value more than 1.5 box lengths outside the box is an outlier. */
export function boxOf(name: string, data: readonly number[]): BoxSet {
  const sorted = [...data].sort((a, b) => a - b);
  const [q1, median, q3] = [1, 2, 3].map(i => at(sorted, i * (sorted.length + 1) / 4)) as [number, number, number];
  const reach = 1.5 * (q3 - q1);
  const outliers = sorted.filter(value => value < q1 - reach || value > q3 + reach);
  return { name, data: [...data], five: [sorted[0]!, q1, median, q3, sorted.at(-1)!], outliers };
}

export function parseDrawing(source: string): Drawing | undefined {
  let wish: Record<string, unknown>;
  try { wish = JSON.parse(source) as Record<string, unknown>; } catch { return undefined; }
  if (!wish || typeof wish !== "object") return undefined;
  const title = words(wish.title, 80);
  const [x, y] = [words(wish.x, 30), words(wish.y, 30)];
  switch (wish.kind) {
    case "box": {
      const five = numbers(wish.five, 5, 5);
      if (five) return five.every((value, i) => !i || value >= five[i - 1]!) && five[4]! > five[0]! ? { kind: "box", title, sets: [{ name: "", five: five as Five, outliers: [] }] } : undefined;
      const groups = Array.isArray(wish.groups) ? wish.groups as Array<{ name?: unknown; data?: unknown }> : [{ name: "", data: wish.data }];
      const sets = groups.map(group => { const data = numbers(group?.data, 3); return data && boxOf(words(group.name, 20), data); });
      return sets.length && sets.length <= 4 && sets.every(set => set && set.five[4] > set.five[0]) ? { kind: "box", title, sets: sets as BoxSet[] } : undefined;
    }
    case "bars": {
      const values = numbers(wish.values, 1, 20);
      if (!values || values.some(value => value < 0) || !values.some(Boolean) || !Array.isArray(wish.labels) || wish.labels.length !== values.length) return undefined;
      return { kind: "bars", title, x, y, values, labels: wish.labels.map(label => words(String(label), 16)) };
    }
    case "normal": {
      const { mean, sd } = wish;
      const [from, to] = [wish.from ?? null, wish.to ?? null];
      if (!number(mean) || !number(sd) || sd <= 0 || ![from, to].every(side => side === null || number(side)) || from !== null && to !== null && from >= to) return undefined;
      return { kind: "normal", title, mean, sd, from: from as number | null, to: to as number | null };
    }
    case "points": {
      if (!Array.isArray(wish.points) || wish.points.length < 2 || wish.points.length > MOST || !wish.points.every(point => numbers(point, 2, 2))) return undefined;
      return { kind: "points", title, x, y, points: (wish.points as Array<[number, number]>).map(([a, b]) => [a, b]) };
    }
    case "flow": {
      const steps = Array.isArray(wish.steps) ? wish.steps.map(step => words(step, 90)).filter(Boolean) : [];
      return steps.length >= 2 && steps.length <= 14 ? { kind: "flow", title, steps, loop: wish.loop === true } : undefined;
    }
    default: return undefined;
  }
}

export const show = (value: number) => String(Number(value.toFixed(Math.abs(value) < 1 ? 3 : 2))).replace("-", "−");

/** A round scale around the values: 0, 10, 20 … */
export function ticks(low: number, high: number): number[] {
  const raw = (high - low || 1) / 5;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(part => part * power).find(size => size >= raw)!;
  const from = Math.floor(low / step);
  return Array.from({ length: Math.ceil(high / step - 1e-9) - from + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
}

/** The part of the bell curve left of z (Abramowitz and Stegun 7.1.26, right to six decimals). */
const area = (z: number): number => {
  if (z < 0) return 1 - area(-z);
  const t = 1 / (1 + 0.3275911 * z / Math.SQRT2);
  return 1 - 0.5 * t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z / 2);
};
export const chance = ({ mean, sd, from, to }: { mean: number; sd: number; from: number | null; to: number | null }) =>
  (to === null ? 1 : area((to - mean) / sd)) - (from === null ? 0 : area((from - mean) / sd));

/** y = a + b·x with the smallest squares, and Pearson's r. */
export function lineOf(points: ReadonlyArray<readonly [number, number]>): { a: number; b: number; r: number } | undefined {
  const mean = (i: 0 | 1) => points.reduce((sum, point) => sum + point[i], 0) / points.length;
  const [mx, my] = [mean(0), mean(1)];
  const sum = (part: (x: number, y: number) => number) => points.reduce((total, [x, y]) => total + part(x - mx, y - my), 0);
  const [xx, yy, xy] = [sum(x => x * x), sum((_, y) => y * y), sum((x, y) => x * y)];
  return xx && yy ? { a: my - xy / xx * mx, b: xy / xx, r: xy / Math.sqrt(xx * yy) } : undefined;
}

/** The ends of the whiskers: the last values that are no outliers. */
export function whiskers({ data, five, outliers }: BoxSet): [number, number] {
  const inside = data?.filter(value => !outliers.includes(value)) ?? [];
  return inside.length ? [Math.min(...inside, five[1]), Math.max(...inside, five[3])] : [five[0], five[4]];
}

const leaning = (set: BoxSet) => {
  const [low, high] = whiskers(set);
  const [left, right] = [set.five[2] - low, high - set.five[2]];
  const without = set.outliers.length ? `Without ${set.outliers.map(show).join(", ")}, ` : "";
  const start = (text: string) => without ? without + text : text[0]!.toUpperCase() + text.slice(1);
  if (Math.max(left, right) <= 1.2 * Math.min(left, right)) return start(`both sides of the median are about equally long (${show(left)} and ${show(right)}): small and big values are balanced. The exam word is symmetric.`);
  const longer = right > left;
  return start(`the ${longer ? "right" : "left"} side of the median is longer (${show(Math.max(left, right))} against ${show(Math.min(left, right))}): the ${longer ? "big" : "small"} values are more spread out. The exam word is skewed to the ${longer ? "right (positive)" : "left (negative)"}.`);
};

/** "3.25th value, between 18 and 20" */
const place = (set: BoxSet, i: number) => {
  const sorted = [...set.data!].sort((a, b) => a - b);
  const position = i * (sorted.length + 1) / 4;
  const [below, above] = [sorted[Math.floor(position) - 1], sorted[Math.floor(position)]];
  const part = position % 1;
  return `position ${i === 1 ? "" : i}(n + 1)/4 = ${show(position)}${part && below !== undefined && above !== undefined ? `: ${show(below)} + ${part} × (${show(above)} − ${show(below)})` : ""}`;
};

/** What each step of a drawing says, in order. The last one is how to read it, and follows when the student moves something. */
export function captions(drawing: Drawing): string[] {
  switch (drawing.kind) {
    case "box": {
      const { sets } = drawing;
      if (sets.length > 1) return [
        `Each row is one group on the same number line, so you can compare them.`,
        `The line in the box is the median: ${sets.map(({ name, five }) => `${name} ${show(five[2])}`).join(", ")}. Further right means bigger values in the middle.`,
        `The box holds the middle half. A longer box is more spread out: ${sets.map(({ name, five }) => `${name} ${show(five[3] - five[1])}`).join(", ")}.`,
        `The whiskers go to the smallest and biggest value that is no outlier.`,
        sets.map(({ name, outliers }) => `${name}: ${outliers.length ? `outlier${outliers.length > 1 ? "s" : ""} ${outliers.map(show).join(", ")}` : "no outliers"}`).join(". ") + ".",
      ];
      const [set] = sets as [BoxSet];
      const [low, q1, median, q3, high] = set.five;
      const reach = 1.5 * (q3 - q1);
      return [
        set.data ? `First a number line. Every dot is one of your ${set.data.length} values.` : `First a number line that has room for everything from ${show(low)} to ${show(high)}.`,
        `Mark the median, ${show(median)}${set.data ? ` (${place(set, 2)})` : ""}. Half of the values are smaller, half are bigger.`,
        `Mark Q₁ = ${show(q1)}${set.data ? ` (${place(set, 1)})` : ""} and Q₃ = ${show(q3)}${set.data ? ` (${place(set, 3)})` : ""}. A quarter of the values is below Q₁, a quarter is above Q₃.`,
        `Join them to a box. The middle half of all values lives in it. Its length is the IQR: ${show(q3)} − ${show(q1)} = ${show(q3 - q1)}.`,
        set.outliers.length ? `The whiskers stop at the last value within 1.5 × IQR of the box, that is from ${show(q1 - reach)} to ${show(q3 + reach)}. ${set.outliers.map(show).join(", ")} ${set.outliers.length > 1 ? "are" : "is"} outside: an outlier, drawn as a ring.`
          : `Draw the whiskers: a line from the box to the smallest value, ${show(low)}, and one to the biggest, ${show(high)}.`,
        leaning(set),
      ];
    }
    case "bars": {
      const { labels, values, x, y } = drawing;
      const total = values.reduce((sum, value) => sum + value, 0);
      const most = Math.max(...values);
      return [
        `${x || "The groups"} along the bottom, ${y ? `${y.toLowerCase()} ` : ""}up the side.`,
        `One bar for each. The higher the bar, the more often it happens.`,
        `The highest bar is ${labels.filter((_, i) => values[i] === most).join(" and ")} with ${show(most)} of ${show(total)}. Tap a bar to see its share.`,
      ];
    }
    case "normal": {
      const { mean, sd, from, to } = drawing;
      const z = (value: number) => `z = (${show(value)} − ${show(mean)})/${show(sd)} = ${show((value - mean) / sd)}`;
      return [
        `The curve is highest at the mean, ${show(mean)}. Values near it are the most common.`,
        `One step of ${show(sd)} (the standard deviation) to each side, ${show(mean - sd)} to ${show(mean + sd)}, holds about 68% of everything; two steps hold about 95%.`,
        from === null && to === null ? "The whole area under the curve is 1, because something always happens."
          : `The coloured area ${from === null ? `below ${show(to!)}` : to === null ? `above ${show(from)}` : `between ${show(from)} and ${show(to)}`} is the probability: ${show(chance(drawing))}, about ${show(Math.round(chance(drawing) * 1000) / 10)}%. ${[from, to].filter(side => side !== null).map(z).join(", ")}.`,
      ];
    }
    case "points": {
      const line = lineOf(drawing.points);
      const strong = line && Math.abs(line.r);
      return [
        `${drawing.x || "x"} along the bottom, ${drawing.y || "y"} up the side. Every dot is one pair of values.`,
        !line ? "All values on one side are the same, so no line fits better than another." : `This line passes as close to all dots as it can: y = ${show(line.a)} ${line.b < 0 ? "−" : "+"} ${show(Math.abs(line.b))}x.`,
        !line || strong === undefined ? "" : `r = ${show(line.r)}: ${strong < 0.3 ? "the dots hardly follow the line, so the two have little to do with each other" : `${line.r > 0 ? "when one grows, the other grows too" : "when one grows, the other gets smaller"}, and the dots lie ${strong > 0.8 ? "close to" : "loosely around"} the line`}.`,
      ].filter(Boolean);
    }
    case "flow": return drawing.steps.map((step, i) => i === drawing.steps.length - 1 && drawing.loop ? `${step}. Then it begins again with: ${drawing.steps[0]}.` : `${step}.`);
  }
}

/** What a quarter of a box plot tells. */
export const quarter = ({ five }: BoxSet, i: number) => `From ${show(five[i]!)} to ${show(five[i + 1]!)} lies one quarter of all values. A long part does not hold more values, only values that are further apart.`;

/** A message for lists and small windows, where a drawing has no room. */
/**
 * "75 is marked as an outlier" over a box with no dot: he drew the five numbers he had worked out (2026-12-27).
 * When they belong to values that stand in the talk, the values are drawn.
 */
export function drawValues(text: string, earlier: readonly string[] = [], /** The values, when they are known: his five numbers may be wrong. */ known?: readonly number[]): string {
  return text.replace(/(```draw\s*\n)([\s\S]*?)(```)/g, (whole, open: string, source: string, close: string) => {
    const drawing = parseDrawing(source);
    if (drawing?.kind !== "box" || drawing.sets.length !== 1) return whole;
    // The summary also comes as "data", and then its quartiles are worked out a second time.
    const five = drawing.sets[0]!.data ?? drawing.sets[0]!.five;
    if (five.length !== 5) return whole;
    if (known && five[0] === Math.min(...known) && five[4] === Math.max(...known)) return `${open}${JSON.stringify({ kind: "box", ...(drawing.title ? { title: drawing.title } : {}), data: known })}\n${close}`;
    const lists = [text, ...earlier].flatMap(said => said.match(/\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?){5,}/g) ?? []).map(list => list.split(",").map(Number));
    const data = lists.find(list => boxOf("", list).five.slice(1, 4).every((value, i) => Math.abs(value - five[i + 1]!) < 0.051));
    return data ? `${open}${JSON.stringify({ kind: "box", ...(drawing.title ? { title: drawing.title } : {}), data })}\n${close}` : whole;
  });
}

export const withoutDrawings = (text: string) => plainMath(text).replace(/\s*```draw[\s\S]*?(?:```|$)\s*/g, " [drawing] ").trim();
