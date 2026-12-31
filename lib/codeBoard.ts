/** The student's own small editor: what runs, and how it is kept away from everything else. */
export const CODE_KINDS = { python: "Python", javascript: "JavaScript", typescript: "TypeScript", html: "Web page", sql: "SQL", c: "C", cpp: "C++", java: "Java" } as const;
export type CodeKind = keyof typeof CODE_KINDS;
/** These need a compiler of 100 MB or more, so they are only written and shown here. */
export const ONLY_WRITTEN: readonly CodeKind[] = ["c", "cpp", "java"];
export const STARTS: Record<CodeKind, string> = {
  javascript: "// Write here, then press Run.\nconsole.log(\"Hello\");\n",
  html: "<h1>Hello</h1>\n<button onclick=\"this.textContent = 'You did it'\">Press me</button>\n",
  python: "# Write here, then press Run.\nprint(\"Hello\")\n",
  typescript: "// Write here, then press Run. The types are checked first.\nconst name: string = \"Hello\";\nconsole.log(name);\n",
  sql: "-- Each run starts with an empty database.\nCREATE TABLE marks (subject TEXT, mark INTEGER);\nINSERT INTO marks VALUES ('Maths', 78), ('Physics', 91);\nSELECT * FROM marks WHERE mark > 80;\n",
  c: "#include <stdio.h>\n\nint main(void) {\n    printf(\"Hello\\n\");\n    return 0;\n}\n",
  cpp: "#include <iostream>\n\nint main() {\n    std::cout << \"Hello\\n\";\n}\n",
  java: "public class Main {\n    public static void main(String[] args) {\n        System.out.println(\"Hello\");\n    }\n}\n",
};
/** What starts the coach (core/ways.ts) and opens the editor. */
export const STARTS_COACH = /\bcoach me\b.{0,30}\b(?:cod(?:e|ing)|program(?:ming)?|build)\b|\bcoach cod(?:e|ing)\b|\b(?:teach me (?:how )?to|i want to learn (?:how )?to) (?:code|program)\b|\b(?:help me|let me|i want to) (?:build|make|code|write|program)\b.{0,50}\b(?:code|app|website|web page|game|program|script|bot)\b.{0,30}\b(?:myself|on my own)\b/i;
export const RUN_LIMIT_MS = 5_000;
/** Python has to start first; that does not count as the student's time. */
export const START_LIMIT_MS = 60_000;
export const MOST_LINES = 200;

const NO_NETWORK = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data:";
const inScript = (value: string) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
// All of it stays on the first line, so the line of an error is the line in the editor.
const TELL = `let __n=0;const __say=(kind,parts,line)=>++__n<=${MOST_LINES}&&postMessage(`
  + "{kind,line,text:parts.map(p=>{if(typeof p==='string')return p;if(p instanceof Error)return String(p);try{return JSON.stringify(p)??String(p)}catch{return String(p)}}).join(' ').slice(0,2000)});"
  + "for(const k of ['log','info','warn','error'])console[k]=(...p)=>__say(k==='error'?'error':'log',p);";

/**
 * The page for an iframe with sandbox="allow-scripts" only: it has no address of its own, so it reaches no cookie, no file
 * and no route of Bakshi, and the policy closes the network. JavaScript runs in a worker, so an endless loop can be stopped.
 */
export function boardPage(kind: "javascript" | "html", code: string, run: string): string {
  const head = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${NO_NETWORK}">`;
  const up = `const up=m=>parent.postMessage({run:${inScript(run)},kind:m.kind,text:String(m.text).slice(0,2000),line:m.line},"*");`;
  if (kind === "html") return `${head}<script>${up}addEventListener("error",e=>up({kind:"error",text:e.message}));for(const k of ["log","info","warn","error"])console[k]=(...p)=>up({kind:k==="error"?"error":"log",text:p.map(String).join(" ")});addEventListener("load",()=>up({kind:"end",text:""}));</script>${code}`;
  return `${head}<script>${up}const w=new Worker(URL.createObjectURL(new Blob([${inScript(`${TELL}${code}\n;postMessage({kind:'end',text:''});`)}],{type:"text/javascript"})));`
    + `w.onmessage=e=>up(e.data);w.onerror=e=>{e.preventDefault();up({kind:"error",text:e.message,line:e.lineno});up({kind:"end",text:""})};</script>`;
}

export const PYTHON_FILES = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "pyodide-lock.json", "python_stdlib.zip"] as const;
export const RUNNER = String.raw`
def __bakshi(code, kind, lines, say):
    import builtins, io, sys
    def out(kind, text, line=0):
        say(kind, str(text), line)
    class Lines(io.TextIOBase):
        def __init__(self, kind):
            self.kind, self.text = kind, ""
        def writable(self):
            return True
        def write(self, text):
            *whole, self.text = (self.text + text).split("\n")
            for one in whole:
                out(self.kind, one)
            if len(self.text) > 4000:
                self.last()
            return len(text)
        def last(self):
            if self.text:
                out(self.kind, self.text)
            self.text = ""
    sys.stdout, sys.stderr = Lines("log"), Lines("error")
    def stop(stream):
        getattr(stream, "last", lambda: None)()
    answers = iter(lines.split("\n") if lines else [])
    def ask(prompt=""):
        try:
            answer = next(answers)
        except StopIteration:
            raise EOFError("input() wants one more line. Write it in the box under your code.") from None
        print(f"{prompt}{answer}")
        return answer
    builtins.input = ask
    if kind == "sql":
        import sqlite3
        db = sqlite3.connect(":memory:", isolation_level=None)
        def run(text, line):
            try:
                found = db.execute(text)
                if found.description is None:
                    if found.rowcount > 0:
                        out("log", f"{found.rowcount} row{'s' if found.rowcount > 1 else ''} changed")
                    return True
                rows = found.fetchmany(51)
                table = [[c[0] for c in found.description]] + [["NULL" if v is None else str(v)[:60] for v in row] for row in rows[:50]]
                wide = [max(len(row[i]) for row in table) for i in range(len(table[0]))]
                show = ["  ".join(v.ljust(w) for v, w in zip(row, wide)).rstrip() for row in table]
                out("log", "\n".join([show[0], "  ".join("-" * w for w in wide), *show[1:]]) + ("\n... only the first 50 rows" if len(rows) > 50 else "" if rows else "\n(no rows)") + "\n")
                return True
            except (sqlite3.Error, sqlite3.Warning) as error:
                out("error", error, line)
                return False
        text, line, start = "", 1, 1
        for letter in code:
            if not text.strip():
                text, start = "", line
            text += letter
            line += letter == "\n"
            if letter == ";" and sqlite3.complete_statement(text):
                if not run(text, start):
                    return
                text = ""
        if text.strip():
            run(text, start)
        return
    try:
        exec(compile(code, "<your code>", "exec"), {"__name__": "__main__"})
    except SystemExit:
        pass
    except BaseException as error:
        line, text = 0, f"{type(error).__name__}: {error}"
        if isinstance(error, SyntaxError) and error.filename == "<your code>":
            line, text = error.lineno or 0, f"{type(error).__name__}: {error.msg}"
        step = error.__traceback__
        while step:
            if step.tb_frame.f_code.co_filename == "<your code>":
                line = step.tb_lineno
            step = step.tb_next
        if isinstance(error, ModuleNotFoundError):
            text = f"{error.name} is not in this small editor. Run this program in your own Python."
        stop(sys.stdout)
        out("error", text, line)
    stop(sys.stdout)
    stop(sys.stderr)
`;
// Python is handed its own files as bytes, because this frame has no network to get them with.
const PYTHON_WORKER = `let run,n=0,ready;const say=(kind,text,line)=>{if(kind==="end"||kind==="ready"||++n<=${MOST_LINES})postMessage({run,kind,text,line})};
const load=async files=>{const at=name=>URL.createObjectURL(new Blob([files[name]],{type:"text/javascript"}));
self.fetch=async url=>{const bytes=files[String(url).split("/").pop()];return bytes?new Response(bytes,{headers:{"content-type":"application/wasm"}}):Promise.reject(new TypeError("There is no network in here."))};
const {loadPyodide}=await import(at("pyodide.mjs"));const createPyodideModule=(await import(at("pyodide.asm.mjs"))).default;
const py=await loadPyodide({indexURL:"https://python.invalid/",createPyodideModule,lockFileContents:new TextDecoder().decode(files["pyodide-lock.json"]),stdLibURL:"https://python.invalid/python_stdlib.zip"});
py.runPython(${JSON.stringify(RUNNER)});for(const name in files)delete files[name];return py.globals.get("__bakshi")};
onmessage=async({data})=>{run=data.id;n=0;try{const go=await(ready??=load(data.files));say("ready","");go(data.code,data.kind,data.input,say)}catch(error){say("error",String(error).slice(-600))}say("end","")};`;

/** The page for Python and SQL: as sealed as the other one. The first message brings the files; it stays for the next runs, since Python takes seconds to start. */
export const PYTHON_PAGE = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${NO_NETWORK.replace("blob:;", "blob: 'wasm-unsafe-eval';")}"><script>`
  + `const w=new Worker(URL.createObjectURL(new Blob([${inScript(PYTHON_WORKER)}],{type:"text/javascript"})));w.onmessage=m=>parent.postMessage({...m.data,text:String(m.data.text).slice(0,4000)},"*");`
  + `addEventListener("message",e=>{if(e.source===parent)w.postMessage(e.data)})</script>`;

/** The message for Bakshi; the chat takes 4,000 characters. */
export function codeMessage(kind: CodeKind, code: string, output: string): string | null {
  const body = code.trim();
  if (!body || body.length > 3_200) return null;
  return `Here is my code (${CODE_KINDS[kind]}). Look at it with me, but don't write it for me.\n\`\`\`${kind}\n${body}\n\`\`\`${output.trim() ? `\nIt printed:\n${output.trim().slice(0, 500)}` : ""}`;
}
