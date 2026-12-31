import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { checkTypeScript } from "../core/typescriptCheck.ts";
import { boardPage, codeMessage, PYTHON_PAGE, RUNNER } from "../lib/codeBoard.ts";

test("the student's code stays inside its box and the network is closed", () => {
  const code = 'console.log("</script><script>parent.x()</script>", 2);\nthrow new Error("two");';
  const page = boardPage("javascript", code, "run-1");
  assert.match(page, /default-src 'none'/);
  assert.doesNotMatch(page, /connect-src|https?:/);
  assert.equal(page.split("</script>").length, 2, "code cannot close the script it stands in");
  // The first line of the code is the first line of the worker, so an error names the right line.
  const said: Array<{ kind: string; text: string }> = [];
  let source = "";
  class Worker { onmessage = null; onerror = null; }
  runInNewContext(/<script>([^]*)<\/script>/.exec(page)![1]!, { Worker, URL: { createObjectURL: () => "" }, Blob: class { constructor([text]: string[]) { source = text!; } }, parent: { postMessage() {} } });
  assert.throws(() => runInNewContext(source, { postMessage: (message: { kind: string; text: string }) => said.push(message), console: {} }, { filename: "code" }), (error: Error) => /code:2/.test(error.stack!));
  assert.deepEqual(said.map(({ kind, text }) => [kind, text]), [["log", "</script><script>parent.x()</script> 2"]]);
});

test("what is shown to Bakshi fits one message and asks him not to write it", () => {
  assert.equal(codeMessage("python", "  ", ""), null);
  assert.equal(codeMessage("python", "x".repeat(3_201), ""), null);
  const message = codeMessage("javascript", "x".repeat(3_200), "y".repeat(9_000))!;
  assert.ok(message.length <= 4_000);
  assert.match(message, /don't write it for me/);
});

test("Python and SQL run in the same sealed way, with the line of an error, and nothing is left over", async () => {
  assert.match(PYTHON_PAGE, /default-src 'none'/);
  assert.doesNotMatch(PYTHON_PAGE, /connect-src/);
  assert.equal(PYTHON_PAGE.split("</script>").length, 2);
  const folder = new URL("../public/python/", import.meta.url);
  const { loadPyodide } = await import(new URL("pyodide.mjs", folder).href) as { loadPyodide(options: object): Promise<{ runPython(code: string): void; globals: { get(name: string): (code: string, kind: string, input: string, say: (kind: string, text: string, line: number) => void) => void } }> };
  const python = await loadPyodide({ indexURL: fileURLToPath(folder) });
  python.runPython(RUNNER);
  const run = (code: string, kind = "python", input = "") => { const said: string[] = []; python.globals.get("__bakshi")(code, kind, input, (what, text, line) => { said.push(`${what}${line ? `@${line}` : ""}: ${text}`); }); return said; };
  assert.deepEqual(run("x = input('Name? ')\nprint('Hi', x, end='')", "python", "Riya"), ["log: Name? Riya", "log: Hi Riya"]);
  assert.deepEqual(run("def f():\n    return x\nf()"), ["error@2: NameError: name 'x' is not defined"]);
  assert.match(run("input()")[0]!, /^error@1: EOFError: input\(\) wants one more line/);
  assert.match(run("print('a'")[0]!, /^error@1: SyntaxError/);
  assert.deepEqual(run("CREATE TABLE m (a, b);\nINSERT INTO m VALUES ('x;y', 1);\nSELECT * FROM m;\nSELECT c FROM m", "sql"), ["log: 1 row changed", "log: a    b\n---  -\nx;y  1\n", "error@4: no such column: c"]);
  assert.match(run("SELECT * FROM m", "sql")[0]!, /no such table/);
});

test("TypeScript is checked and its types are taken away, and it reads no other file", async () => {
  assert.deepEqual(await checkTypeScript("let n: number = 1;\nn = 'two';"), { js: "let n         = 1;\nn = 'two';", exact: true, errors: [{ line: 2, text: "Type 'string' is not assignable to type 'number'." }] });
  assert.equal((await checkTypeScript("let x: = 3")).js, null);
  const outside = await checkTypeScript("import x from '../package.json';\nconst y: string = x.name;");
  assert.match(outside.errors[0]!.text, /Cannot find module/);
});
