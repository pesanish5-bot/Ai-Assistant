import type { Counted } from "../lib/config.ts";

export type Left = Record<Counted, number>;
const KINDS = [["messages", "Questions"], ["pdfs", "PDFs"], ["scans", "Scanned pages"], ["searches", "Internet searches"]] as const;

/** What the student can still use today, before anything stops. */
export default function LeftToday({ left, most, search }: { left: Left; most: Left; search: boolean }) {
  return (
    <section className="left" aria-labelledby="left">
      <h2 id="left">Left today</h2>
      <ul>{KINDS.filter(([kind]) => search || kind !== "searches").map(([kind, title]) => (
        <li key={kind} data-low={left[kind] <= most[kind] / 5 || undefined}>
          <span>{title}</span><span>{left[kind]} of {most[kind]}</span>
          <div className="meter" aria-hidden="true"><span style={{ width: `${most[kind] ? left[kind] / most[kind] * 100 : 0}%` }} /></div>
        </li>))}</ul>
      <p className="quiet">Full again at midnight.</p>
    </section>
  );
}
