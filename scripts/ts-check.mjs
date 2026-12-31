// Reads TypeScript from stdin and answers { js, exact, errors }. It never runs the code; core/typescriptCheck.ts starts it without rights to anything else.
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import ts from "typescript";

let code = "";
for await (const part of process.stdin) code += part;
const libs = path.dirname(ts.sys.getExecutingFilePath());
const files = { "main.ts": code, "around.d.ts": "declare const console: Record<'log' | 'info' | 'warn' | 'error', (...parts: unknown[]) => void>;\ndeclare function setTimeout(run: () => void, ms?: number): number;\ndeclare function clearTimeout(id: number): void;" };
const options = { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, lib: ["lib.es2022.d.ts"], types: [] };
const host = {
  ...ts.createCompilerHost(options),
  getSourceFile: (name, target) => {
    const text = files[name] ?? (path.dirname(path.resolve(name)) === path.resolve(libs) && /^lib\.[\w.]+\.d\.ts$/.test(path.basename(name)) ? ts.sys.readFile(name) : undefined);
    return text === undefined ? undefined : ts.createSourceFile(name, text, target);
  },
  fileExists: name => name in files,
  readFile: name => files[name],
  directoryExists: () => false,
  getCurrentDirectory: () => "",
};
const program = ts.createProgram(Object.keys(files), options, host);
const main = program.getSourceFile("main.ts");
const syntax = program.getSyntacticDiagnostics(main);
const errors = (syntax.length ? syntax : program.getSemanticDiagnostics(main)).slice(0, 20)
  .map(({ start, messageText }) => ({ line: main.getLineAndCharacterOfPosition(start ?? 0).line + 1, text: ts.flattenDiagnosticMessageText(messageText, " ") }));
let js = null, exact = true;
if (!syntax.length) {
  // Taking only the types away keeps every line where it is; an enum needs the real translation.
  process.removeAllListeners("warning");
  try { js = stripTypeScriptTypes(code); }
  catch { exact = false; js = ts.transpileModule(code, { compilerOptions: { target: options.target, module: options.module } }).outputText; }
}
process.stdout.write(JSON.stringify({ js, exact, errors }));
