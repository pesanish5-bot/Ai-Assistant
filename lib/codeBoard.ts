/** The student's own small editor: what runs, and how it is kept away from everything else. */
export const CODE_KINDS = { javascript: "JavaScript", html: "Web page", python: "Python" } as const;
export type CodeKind = keyof typeof CODE_KINDS;
export const STARTS: Record<CodeKind, string> = {
  javascript: "// Write here, then press Run.\nconsole.log(\"Hello\");\n",
  html: "<h1>Hello</h1>\n<button onclick=\"this.textContent = 'You did it'\">Press me</button>\n",
  python: "# Write here.\nprint(\"Hello\")\n",
};
/** What starts the coach (core/ways.ts) and opens the editor. */
export const STARTS_COACH = /\bcoach me\b.{0,30}\b(?:cod(?:e|ing)|program(?:ming)?|build)\b|\bcoach cod(?:e|ing)\b|\b(?:teach me (?:how )?to|i want to learn (?:how )?to) (?:code|program)\b|\b(?:help me|let me|i want to) (?:build|make|code|write|program)\b.{0,50}\b(?:code|app|website|web page|game|program|script|bot)\b.{0,30}\b(?:myself|on my own)\b/i;
export const RUN_LIMIT_MS = 5_000;

const NO_NETWORK = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data:";
const inScript = (value: string) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
// All of it stays on the first line, so the line of an error is the line in the editor.
const TELL = "const __say=(kind,parts,line)=>postMessage({kind,line,text:parts.map(p=>{if(typeof p==='string')return p;if(p instanceof Error)return String(p);try{return JSON.stringify(p)??String(p)}catch{return String(p)}}).join(' ').slice(0,2000)});"
  + "for(const k of ['log','info','warn','error'])console[k]=(...p)=>__say(k==='error'?'error':'log',p);";

/**
 * The page for an iframe with sandbox="allow-scripts" only: it has no address of its own, so it reaches no cookie, no file
 * and no route of Bakshi, and the policy closes the network. JavaScript runs in a worker, so an endless loop can be stopped.
 */
export function boardPage(kind: Exclude<CodeKind, "python">, code: string, run: string): string {
  const head = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${NO_NETWORK}">`;
  const up = `const up=m=>parent.postMessage({run:${inScript(run)},kind:m.kind,text:String(m.text).slice(0,2000),line:m.line},"*");`;
  if (kind === "html") return `${head}<script>${up}addEventListener("error",e=>up({kind:"error",text:e.message}));for(const k of ["log","info","warn","error"])console[k]=(...p)=>up({kind:k==="error"?"error":"log",text:p.map(String).join(" ")});addEventListener("load",()=>up({kind:"end",text:""}));</script>${code}`;
  return `${head}<script>${up}const w=new Worker(URL.createObjectURL(new Blob([${inScript(`${TELL}${code}\n;postMessage({kind:'end',text:''});`)}],{type:"text/javascript"})));`
    + `w.onmessage=e=>up(e.data);w.onerror=e=>{e.preventDefault();up({kind:"error",text:e.message,line:e.lineno});up({kind:"end",text:""})};</script>`;
}

/** The message for Bakshi; the chat takes 4,000 characters. */
export function codeMessage(kind: CodeKind, code: string, output: string): string | null {
  const body = code.trim();
  if (!body || body.length > 3_200) return null;
  return `Here is my code (${CODE_KINDS[kind]}). Look at it with me, but don't write it for me.\n\`\`\`${kind}\n${body}\n\`\`\`${output.trim() ? `\nIt printed:\n${output.trim().slice(0, 500)}` : ""}`;
}
