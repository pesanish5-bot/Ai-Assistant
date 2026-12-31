import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { boardPage, codeMessage } from "../lib/codeBoard.ts";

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
