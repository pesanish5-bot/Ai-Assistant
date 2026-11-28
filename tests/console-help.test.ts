import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (file: string) => readFile(new URL(file, import.meta.url), "utf8");

test("the full console offers local command examples with honest approval and privacy notes", async () => {
  const source = await read("../components/AssistantConsole.tsx");
  const toolbar = source.split('aria-label="Console tools"')[1]?.split("</nav>")[0] ?? "";
  assert.match(toolbar, /Vault[\s\S]*Access[\s\S]*What can I say\?/);
  assert.match(toolbar, /aria-expanded=\{helpOpen\}/);
  assert.match(toolbar, /aria-controls="console-command-help"/);
  const examples = source.split("const COMMAND_EXAMPLES =")[1]?.split("interface ConversationSnapshot")[0] ?? "";
  for (const name of ["Talk", "Timers and reminders", "Apps and projects", "Screen", "Window text", "Click or type", "Clipboard", "Voice settings", "Stop and Quiet Mode"]) {
    assert.ok(examples.includes(name), name);
  }
  assert.match(examples, /screenshot.*Gemini/i);
  assert.match(examples, /clipboard.*not saved/i);
  assert.match(examples, /password fields excluded/i);
  const panel = source.split('id="console-command-help"')[1]?.split("</section>")[0] ?? "";
  assert.match(panel, /COMMAND_EXAMPLES\.map/);
  assert.match(panel, /Windows dialog/);
  assert.doesNotMatch(panel, /fetch\(|deviceAuthHeaders|dangerouslySetInnerHTML/);
});

test("the help panel can be focused, closes on Escape, and restores the opener", async () => {
  const source = await read("../components/AssistantConsole.tsx");
  assert.match(source, /if \(helpOpen\) helpPanel\.current\?\.focus\(\)/);
  assert.match(source, /event\.key === "Escape"[\s\S]{0,200}event\.stopPropagation\(\)[\s\S]{0,140}closeHelp\(\)/);
  assert.match(source, /function closeHelp\(\)[\s\S]{0,120}helpButton\.current\?\.focus\(\)/);
  assert.match(source, /ref=\{helpPanel\} tabIndex=\{-1\}/);
  for (const file of ["../app/mini/page.tsx", "../app/island/page.tsx"]) {
    assert.doesNotMatch(await read(file), /AssistantConsole|console-command-help/);
  }
});
