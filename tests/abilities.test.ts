import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { ABILITIES, abilityHint, asksAboutBakshi, describeAbilities } from "../core/abilities.ts";
import { BRAIN_TOOL_NAMES, brainToolSchemas, ConversationBrain, type BrainToolCatalog } from "../core/brain.ts";
import { FEATURE_KEYS } from "../core/features.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const root = new URL("../", import.meta.url);
const listed = (key: "tools" | "skills" | "switches" | "sections") => ABILITIES.flatMap((ability) => ability[key] ?? []).sort();

test("Bakshi's own feature list has every tool, command, switch and menu section, so a new one cannot be forgotten", async () => {
  assert.deepEqual(listed("tools"), [...BRAIN_TOOL_NAMES].sort());
  assert.deepEqual(listed("switches"), [...FEATURE_KEYS].sort());
  const skills: string[] = [];
  for (const file of (await readdir(new URL("core/skills/", root))).filter((name) => name.endsWith("Skill.ts"))) {
    skills.push(/^\s+id: "([a-z-]+)"/m.exec(await readFile(new URL("core/skills/" + file, root), "utf8"))![1]);
  }
  assert.deepEqual(listed("skills"), skills.sort());
  const shell = await readFile(new URL("components/hud/HudShell.tsx", root), "utf8");
  const sections = [...shell.slice(shell.indexOf("const CELLS"), shell.indexOf("] as const")).matchAll(/id: "([a-z]+)"/g)].map(([, id]) => id);
  assert.deepEqual([...new Set(listed("sections"))], sections.sort());
  assert.match(await readFile(new URL("components/AssistantOrb.tsx", root), "utf8"), /Gestures/, "the list says there is a Gestures button");
});

test("no tool offers an empty choice: Gemini refuses the whole question (2026-12-24, the course files)", () => {
  const schemas = brainToolSchemas({
    apps: ["notepad"], projectApps: ["notepad"], projects: [{ id: "sample", commands: ["test"] }], webSearch: true, browserSites: ["sample"],
    ownBrowserEnabled: true, ownBrowserSites: ["Sample (example.com)"], loginSites: [{ id: "sample", label: "Sample" }], studySubjects: ["Statics"],
    youtubeMusicEnabled: true, desktop: true, ownerTab: { connected: true, recent: false }, blockedJob: { goal: "x", host: "example.com" }, patchToolsEnabled: true, fileToolsEnabled: true, screenShare: true, windowRead: true, uiAction: true, clipboardRead: true,
  });
  assert.equal(schemas.length, BRAIN_TOOL_NAMES.length, "every tool is checked");
  const check = (value: unknown, name: string): void => {
    if (!value || typeof value !== "object") return;
    const choices = (value as { enum?: unknown }).enum;
    if (Array.isArray(choices)) assert.ok(choices.length > 0 && choices.every((choice) => choice !== ""), name);
    for (const part of Object.values(value)) check(part, name);
  };
  for (const { name, parameters } of schemas) check(parameters, name);
});

test("the list says what is off now and how to turn it on", () => {
  const all = describeAbilities(() => true, ["notepad"]);
  assert.doesNotMatch(all, /OFF NOW/);
  assert.match(all, /Allowed now: notepad\./);
  assert.ok(all.length < 9_000, `sent with every answer, so keep it short (${all.length})`);
  const none = describeAbilities(() => false, []);
  assert.match(none, /Live Google search \(OFF NOW\):.*Menu, Features/);
  assert.match(none, /- Hand gestures: /, "gestures need no switch");
});

test("a question about himself points at the right lines; a request does not", () => {
  assert.match(abilityHint("do you know that you have a future or current gestures?"), /Hand gestures/);
  assert.match(abilityHint("What features do you have for my files?"), /Files/);
  for (const yes of ["What can you do?", "do you have a heart", "तुम क्या कर सकते हो?", "তুমি কী করতে পারো?"]) assert.ok(asksAboutBakshi(yes), yes);
  for (const no of ["Can you open YouTube?", "open notepad", "What are the features of Java?", "Explain hand gestures in dance"]) assert.equal(abilityHint(no), "", no);
});

const base: BrainToolCatalog = { apps: [], projectApps: [], projects: [], webSearch: false };
async function ask(message: string, catalog: Partial<BrainToolCatalog>, search = false, source: "text" | "voice" = "voice") {
  const requests: LanguageModelRequest[] = [];
  const provider: LanguageModelProvider = { id: "test", async generate(request) { requests.push(request); return { model: "test", text: "Sample." }; } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    catalog: async () => ({ ...base, ...catalog }), siteJob: async () => null, geminiSearchEnabled: () => search,
  });
  await brain.reply("s", [{ role: "user", content: message }], { requestId: "r", message }, source);
  return requests[0];
}

test("every answer gets the list, and a question about gestures gets the pointer next to it", async () => {
  assert.match(String((await ask("hello there", {})).system), /About yourself:.*Hand gestures/s);
  assert.match((await ask("do you have a gestures feature?", {})).messages.at(-1)!.content, /Hand gestures/);
});

test("a live question is looked up in his own browser when Google search is off, and by Google when it is on", async () => {
  const question = "When is the next Barcelona match?";
  const free = await ask(question, { ownBrowserEnabled: true });
  assert.deepEqual(free.tools?.map(({ name }) => name), ["do_on_website"]);
  assert.match(String(free.system), /call do_on_website with one well-known public site/);
  assert.equal(free.geminiSearch, undefined);

  const google = await ask(question, { ownBrowserEnabled: true }, true);
  assert.equal(google.geminiSearch, true);
  assert.equal(google.tools, undefined);
  assert.doesNotMatch(String(google.system), /Live Google search \(OFF NOW\)/);

  const neither = await ask(question, {});
  assert.match(String(neither.system), /switched off.*Menu, Features, Live Google search/s);
});

test("while studying a live match is still looked up, but \"current\" in physics is not; \"make a PDF\" offers the PDF maker", async () => {
  const catalog = { ownBrowserEnabled: true, studySubjects: ["Physics"] };
  const names = async (message: string) => {
    const requests: LanguageModelRequest[] = [];
    const provider: LanguageModelProvider = { id: "test", async generate(request) { requests.push(request); return { model: "test", text: "Sample." }; } };
    const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
      catalog: async () => ({ ...base, ...catalog }), siteJob: async () => null, studyFiles: async () => ({}), studyPapers: { start: () => ({}), change: () => ({}) },
    });
    await brain.reply("s", [{ role: "user", content: message }], { requestId: "r", message });
    return requests[0]!.tools?.map(({ name }) => name) ?? [];
  };
  assert.ok((await names("I study physics, but when is the next Barcelona match?")).includes("do_on_website"));
  assert.ok(!(await names("Explain the current in this physics circuit")).includes("do_on_website"));
  for (const wish of ["Solve this question paper and make a PDF.", "Combine all these photographs into one PDF", "Give me all the important formulas in one PDF."]) assert.ok((await names(wish)).includes("make_study_pdf"), wish);
  assert.ok(!(await names("What's the time in Tokyo?")).includes("make_study_pdf"));
});
