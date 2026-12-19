import katex from "katex";
import { mathParts } from "../lib/math-parts.ts";

export default function MathText({ text }: { text: string }) {
  return mathParts(text).map((part, index) => {
    if (part.kind === "text") return part.value;
    if (part.kind === "bold") return <strong key={index}><MathText text={part.value} /></strong>;
    try {
      const html = katex.renderToString(part.value, {
        displayMode: part.display,
        trust: false,
        maxSize: 10,
        maxExpand: 500,
        strict: "ignore",
      });
      const Tag = part.display ? "div" : "span";
      return <Tag key={index} dangerouslySetInnerHTML={{ __html: html }} />;
    } catch {
      // Maths KaTeX can't draw is shown as its text, never with bare $ signs.
      return <code key={index}>{part.value}</code>;
    }
  });
}
