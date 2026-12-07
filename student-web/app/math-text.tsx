import katex from "katex";

const math = /((?<!\\)\$\$[\s\S]+?(?<!\\)\$\$|(?<![\\$])\$(?!\$)[^\n]+?(?<!\\)\$(?!\$))/g;

export default function MathText({ text }: { text: string }) {
  return text.split(math).map((part, index) => {
    if (index % 2 === 0) return part;

    const displayMode = part.startsWith("$$");
    const delimiterLength = displayMode ? 2 : 1;
    try {
      const html = katex.renderToString(part.slice(delimiterLength, -delimiterLength), {
        displayMode,
        trust: false,
        maxSize: 10,
        maxExpand: 500,
        strict: "ignore",
      });
      const Tag = displayMode ? "div" : "span";
      return <Tag key={index} dangerouslySetInnerHTML={{ __html: html }} />;
    } catch {
      return part;
    }
  });
}
