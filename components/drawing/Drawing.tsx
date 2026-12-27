"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { boxOf, captions, chance, lineOf, parseDrawing, quarter, show, ticks, whiskers, type Drawing as Picture, type Five } from "../../core/drawing.ts";
import "./drawing.css";

const WIDTH = 440;
const [LEFT, RIGHT] = [34, WIDTH - 22];

/** A dot or a line the student can pull, also with the arrow keys. */
function Handle({ x, y, label, value, low, high, onMove, upright = false, small = false }: { x: number; y: number; label: string; value: number; low: number; high: number; onMove: (part: number, step: number) => void; upright?: boolean; small?: boolean }) {
  const held = useRef(false);
  const pull = (event: PointerEvent<SVGCircleElement>) => {
    if (!held.current) return;
    const area = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    onMove(upright ? (event.clientY - area.top) / area.height : (event.clientX - area.left) / area.width * WIDTH, 0);
  };
  const keys = (event: KeyboardEvent) => {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (way) { event.preventDefault(); onMove(0, way); }
  };
  return <g className="handle">
    <circle cx={x} cy={y} r={small ? 5 : 7} className={small ? "knob little" : "knob"} />
    <circle cx={x} cy={y} r={16} className="grip" role="slider" tabIndex={0} aria-label={label} aria-valuenow={value} aria-valuemin={low} aria-valuemax={high} aria-valuetext={show(value)}
      onPointerDown={event => { held.current = true; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={pull} onPointerUp={() => { held.current = false; }} onPointerCancel={() => { held.current = false; }} onKeyDown={keys} />
  </g>;
}

function Axis({ marks, x, y }: { marks: number[]; x: (value: number) => number; y: number }) {
  return <g className="axis"><line x1={LEFT} x2={RIGHT} y1={y} y2={y} />{marks.map(mark => <g key={mark}><line x1={x(mark)} x2={x(mark)} y1={y} y2={y + 5} /><text x={x(mark)} y={y + 20}>{show(mark)}</text></g>)}</g>;
}

/** One finger of space on the scale: a pulled value stays on round numbers. */
const rounded = (value: number, marks: number[]) => { const step = (marks[1]! - marks[0]!) / 20; return Number((Math.round(value / step) * step).toPrecision(12)); };

/** The ends a value may be pulled to are those of the first drawing, so the ground does not move under the finger. */
function Canvas({ now, first, step, done, onChange, onTap }: { now: Picture; first: Picture; step: number; done: boolean; onChange: (next: Picture) => void; onTap: (text: string) => void }) {
  if (now.kind === "box" && first.kind === "box") {
    const all = first.sets.flatMap(({ five }) => five);
    const marks = ticks(Math.min(...all), Math.max(...all));
    const [low, high] = [marks[0]!, marks.at(-1)!];
    const x = (value: number) => LEFT + (value - low) / (high - low) * (RIGHT - LEFT);
    const value = (at: number) => rounded(Math.min(high, Math.max(low, low + (at - LEFT) / (RIGHT - LEFT) * (high - low))), marks);
    const nudge = (marks[1]! - marks[0]!) / 20;
    const several = now.sets.length > 1;
    const row = several ? 140 : 118;
    const height = now.sets.length * row + 34;
    // With several groups the median, box and whiskers come one step at a time for all of them.
    const at = several ? { median: 1, quarters: 2, box: 2, whiskers: 3 } : { median: 1, quarters: 2, box: 3, whiskers: 4 };
    return <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={now.sets.map(({ name, five }) => `Box plot ${name}: ${five.map(show).join(", ")}`).join(". ")}>
      <Axis marks={marks} x={x} y={height - 30} />
      {now.sets.map((set, n) => {
        const [, q1, median, q3] = set.five;
        const [from, to] = whiskers(set);
        const mid = (n + 1) * row - 66;
        const replace = (next: typeof set) => onChange({ ...now, sets: now.sets.map((old, i) => i === n ? next : old) });
        const seen = new Map<number, number>();
        return <g key={n}>
          {set.name && <text className="what" x={LEFT - 10} y={mid - 52}>{set.name}</text>}
          {step >= at.box && <rect className="box in" x={x(q1)} y={mid - 21} width={x(q3) - x(q1)} height={42} rx={3} />}
          {step >= at.whiskers && <g className="whisker in"><path d={`M${x(from)} ${mid}H${x(q1)}M${x(q3)} ${mid}H${x(to)}M${x(from)} ${mid - 14}v28M${x(to)} ${mid - 14}v28`} /><text className="before" x={x(from) + 9} y={mid - 27}>{show(from)}</text><text className="after" x={x(to) - 9} y={mid - 27}>{show(to)}</text></g>}
          {step >= at.quarters && <g className="quartile in"><path d={`M${x(q1)} ${mid - 21}v42M${x(q3)} ${mid - 21}v42`} /><text className="before" x={Math.min(x(q1) + 24, (x(q1) + x(q3)) / 2 - 5)} y={mid + 40}>Q₁ {show(q1)}</text><text className="after" x={Math.max(x(q3) - 24, (x(q1) + x(q3)) / 2 + 5)} y={mid + 40}>Q₃ {show(q3)}</text></g>}
          {step >= at.median && <g className="median in"><path d={`M${x(median)} ${mid - 21}v42`} /><text x={x(median)} y={mid - 27}>{show(median)}</text></g>}
          {step >= at.whiskers && set.outliers.map((out, i) => <g className="outlier in" key={i}><circle cx={x(out)} cy={mid} r={6} /><text x={x(out)} y={mid - 12}>{show(out)}</text></g>)}
          {done && [0, 1, 2, 3].map(i => { const [a, b] = [x(set.five[i]!), x(set.five[i + 1]!)]; const tell = () => onTap(quarter(set, i)); return b > a && <rect key={i} className="quarter" x={a} y={mid - 21} width={b - a} height={42} role="button" tabIndex={0} aria-label={`Quarter ${i + 1}`} onClick={tell} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); tell(); } }} />; })}
          {set.data ? set.data.map((one, i) => {
            const above = seen.get(one) ?? 0;
            seen.set(one, above + 1);
            const y = height - 40 - above * 8 - (now.sets.length - 1 - n) * row;
            const move = (to: number) => replace(boxOf(set.name, set.data!.map((old, k) => k === i ? to : old)));
            return done ? <Handle key={i} small x={x(one)} y={y} label={`Value ${i + 1}`} value={one} low={low} high={high} onMove={(to, way) => move(way ? Math.min(high, Math.max(low, one + way * nudge)) : value(to))} /> : <circle key={i} className="dot" cx={x(one)} cy={y} r={4} />;
          }) : done && set.five.map((one, i) => {
            const [least, most] = [set.five[i - 1] ?? low, set.five[i + 1] ?? high];
            return <Handle key={i} x={x(one)} y={mid} label={["Smallest value", "Q1", "Median", "Q3", "Biggest value"][i]!} value={one} low={least} high={most} onMove={(to, way) => {
              const next = [...set.five] as Five;
              next[i] = Math.min(most, Math.max(least, way ? one + way * nudge : value(to)));
              replace({ ...set, five: next });
            }} />;
          })}
        </g>;
      })}
    </svg>;
  }
  if (now.kind === "bars") {
    const top = ticks(0, Math.max(...now.values));
    const most = top.at(-1)!;
    const total = now.values.reduce((sum, value) => sum + value, 0);
    const wide = (RIGHT - LEFT) / now.values.length;
    const y = (value: number) => 214 - value / most * 180;
    return <svg viewBox={`0 0 ${WIDTH} 262`} role="group" aria-label={`Bars: ${now.labels.map((label, i) => `${label} ${show(now.values[i]!)}`).join(", ")}`}>
      <g className="axis">{top.map(mark => <g key={mark}><line className="faint" x1={LEFT} x2={RIGHT} y1={y(mark)} y2={y(mark)} /><text className="side" x={LEFT - 6} y={y(mark) + 4}>{show(mark)}</text></g>)}
        {now.labels.map((label, i) => <text key={i} x={LEFT + (i + .5) * wide} y={232} className={now.labels.length > 7 ? "tight" : undefined}>{label}</text>)}
        <text x={(LEFT + RIGHT) / 2} y={254}>{now.x}</text><text className="what" x={4} y={16}>{now.y}</text></g>
      {step >= 1 && now.values.map((value, i) => {
        const tell = () => onTap(`${now.labels[i]}: ${show(value)} of ${show(total)}, that is ${show(value / total * 100)}%.`);
        return <g key={i} className="bar in" style={{ animationDelay: `${i * 70}ms` }} data-most={step >= 2 && value === Math.max(...now.values) || undefined} role="button" tabIndex={0} aria-label={`${now.labels[i]}: ${show(value)}`} onClick={tell} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); tell(); } }}>
          <rect x={LEFT + i * wide + 2} y={y(value)} width={wide - 4} height={214 - y(value)} rx={3} />{now.values.length <= 12 && <text x={LEFT + (i + .5) * wide} y={y(value) - 5}>{show(value)}</text>}</g>;
      })}
    </svg>;
  }
  if (now.kind === "normal") {
    const { mean, sd, from, to } = now;
    const x = (value: number) => LEFT + ((value - mean) / sd + 3.6) / 7.2 * (RIGHT - LEFT);
    const y = (value: number) => 196 - 160 * Math.exp(-(((value - mean) / sd) ** 2) / 2);
    const curve = (a: number, b: number) => Array.from({ length: 73 }, (_, i) => a + (b - a) * i / 72).map(value => `${x(value).toFixed(1)} ${y(value).toFixed(1)}`).join("L");
    const [low, high] = [mean - 3.6 * sd, mean + 3.6 * sd];
    const [a, b] = [from, to].map((side, i) => Math.min(high, Math.max(low, side ?? (i ? high : low)))) as [number, number];
    const pull = (side: "from" | "to") => (at: number, way: number) => {
      const wanted = way ? now[side]! + way * sd / 20 : Math.round((mean + ((at - LEFT) / (RIGHT - LEFT) * 7.2 - 3.6) * sd) / (sd / 20)) * (sd / 20);
      onChange({ ...now, [side]: Number((side === "from" ? Math.min(Math.max(low, wanted), (to ?? high) - sd / 20) : Math.max(Math.min(high, wanted), (from ?? low) + sd / 20)).toPrecision(8)) });
    };
    return <svg viewBox={`0 0 ${WIDTH} 236`} role="img" aria-label={`Bell curve, mean ${show(mean)}, standard deviation ${show(sd)}`}>
      {step >= 2 && (from !== null || to !== null) && <path className="shade in" d={`M${x(a).toFixed(1)} 196L${curve(a, b)}L${x(b).toFixed(1)} 196Z`} />}
      <path className="curve" d={`M${curve(low, high)}`} />
      {step >= 1 && [-1, 1].map(way => <path key={way} className="guide in" d={`M${x(mean + way * sd)} 196V${y(mean + way * sd)}`} />)}
      <path className="guide" d={`M${x(mean)} 196V${y(mean)}`} />
      <Axis marks={[-3, -2, -1, 0, 1, 2, 3].map(way => mean + way * sd)} x={x} y={196} />
      {step >= 2 && (from !== null || to !== null) && <text className="big in" x={Math.min(RIGHT - 30, Math.max(LEFT + 30, (x(a) + x(b)) / 2))} y={176}>{show(Math.round(chance(now) * 1000) / 10)}%</text>}
      {done && from !== null && <Handle x={x(a)} y={196} label="From" value={from} low={low} high={high} onMove={pull("from")} />}
      {done && to !== null && <Handle x={x(b)} y={196} label="To" value={to} low={low} high={high} onMove={pull("to")} />}
    </svg>;
  }
  if (now.kind === "points" && first.kind === "points") {
    const [across, up] = [0, 1].map(i => { const values = first.points.map(point => point[i as 0 | 1]); return ticks(Math.min(...values), Math.max(...values)); }) as [number[], number[]];
    const x = (value: number) => LEFT + (value - across[0]!) / (across.at(-1)! - across[0]!) * (RIGHT - LEFT);
    const y = (value: number) => 214 - (value - up[0]!) / (up.at(-1)! - up[0]!) * 180;
    const line = lineOf(now.points);
    return <svg viewBox={`0 0 ${WIDTH} 262`} role="group" aria-label={`Points: ${now.points.map(point => point.map(show).join(", ")).join("; ")}`}>
      <g className="axis">{up.map(mark => <g key={mark}><line className="faint" x1={LEFT} x2={RIGHT} y1={y(mark)} y2={y(mark)} /><text className="side" x={LEFT - 6} y={y(mark) + 4}>{show(mark)}</text></g>)}<text x={(LEFT + RIGHT) / 2} y={254}>{now.x}</text><text className="what" x={4} y={16}>{now.y}</text></g>
      <Axis marks={across} x={x} y={214} />
      {step >= 1 && line && <line className="fit in" x1={x(across[0]!)} x2={x(across.at(-1)!)} y1={y(line.a + line.b * across[0]!)} y2={y(line.a + line.b * across.at(-1)!)} />}
      {now.points.map((point, i) => done ? <Handle key={i} upright small x={x(point[0])} y={y(point[1])} label={`Height of point ${i + 1}`} value={point[1]} low={up[0]!} high={up.at(-1)!} onMove={(part, way) => {
        const wanted = way ? point[1] + way * (up[1]! - up[0]!) / 20 : rounded(up[0]! + (214 - part * 262) / 180 * (up.at(-1)! - up[0]!), up);
        onChange({ ...now, points: now.points.map((old, k) => k === i ? [old[0], Math.min(up.at(-1)!, Math.max(up[0]!, wanted))] : old) });
      }} /> : <circle key={i} className="dot" cx={x(point[0])} cy={y(point[1])} r={5} />)}
    </svg>;
  }
  if (now.kind === "flow") return <ol className="flow" data-loop={now.loop && done || undefined}>{now.steps.map((text, i) => <li key={i} data-now={i === step || undefined} hidden={i > step}>{text}</li>)}</ol>;
  return null;
}

const MOVE = { box: "Now pull a dot and watch the box change, or tap a part of the box.", bars: "", normal: "Now pull an end of the coloured part and watch the probability.", points: "Now pull a dot up or down and watch the line.", flow: "" };

/** A drawing in a lesson, built up one step at a time; then the student can move its values. */
export default function Drawing({ source, growing = false }: { source: string; growing?: boolean }) {
  const first = useMemo(() => parseDrawing(source), [source]);
  const [changed, setChanged] = useState<Picture>();
  const [step, setStep] = useState(0);
  const [tapped, setTapped] = useState("");
  if (!first) return <p className="drawing-gone">{growing ? "Drawing…" : "This drawing did not come out right. Ask Bakshi to draw it again."}</p>;
  const now = changed ?? first;
  const says = captions(now);
  const last = says.length - 1;
  const done = step >= last;
  const go = (to: number) => { setStep(to); setTapped(""); setChanged(undefined); };
  return <figure className="drawing">
    {now.title && <b>{now.title}</b>}
    <Canvas now={now} first={first} step={step} done={done} onChange={next => { setChanged(next); setTapped(""); }} onTap={setTapped} />
    <figcaption aria-live="polite">{tapped || says[Math.min(step, last)]}</figcaption>
    {done && !tapped && !changed && MOVE[now.kind] && !(now.kind === "normal" && now.from === null && now.to === null) && <p className="try">{MOVE[now.kind]}</p>}
    <div className="steps">
      <button type="button" disabled={!step} onClick={() => go(step - 1)}>Back</button>
      <span>{Math.min(step, last) + 1} of {last + 1}</span>
      {done ? <button type="button" onClick={() => changed || tapped ? go(last) : go(0)}>{changed || tapped ? "Reset" : "Start again"}</button> : <><button type="button" onClick={() => go(last)}>Show all</button><button type="button" className="next" onClick={() => go(step + 1)}>Next step</button></>}
    </div>
  </figure>;
}
