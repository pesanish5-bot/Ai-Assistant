import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Desktop, findApp } from "../core/integrations/openOnPc.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const APPS = [{ Name: "Word", AppID: "word" }, { Name: "WordPad Viewer", AppID: "pad" }, { Name: "Visual Studio Code", AppID: "code" }, { Name: "Sticky Notes", AppID: "notes" },
  { Name: "Uninstall Word", AppID: "gone" }, { Name: "Node.js website", AppID: "https://nodejs.org/" }];

test("a spoken app name finds the Start menu entry, never an uninstaller or a web link", () => {
  const found = (name: string) => findApp(name, APPS)?.AppID;
  assert.deepEqual(["word", "VS Code", "notes", "uninstall word", "node.js website", "spotify", "..."].map(found), ["word", "code", "notes", undefined, undefined, undefined, undefined]);
});

test("each app and each site in a browser asks once; other queries ask every time", async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "bakshi-pc-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const scripts: string[] = [];
  const desktop = new Desktop({ dataDir, exists: file => !file.includes("Chrome"), resolver: async () => ["93.184.216.34"], run: async (_file, args) => {
    const script = args.at(-1)!;
    if (script.includes("Get-StartApps")) return { stdout: JSON.stringify(APPS) };
    scripts.push(script);
    return { stdout: "[{\"ok\":true},{\"ok\":false}]" };
  } });
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), 60_000, { enableTrustedWrites: true });
  const tools = new ToolRegistry(permissions, new MemoryLogger());
  desktop.registerTool(tools);
  const music = { name: "my brave browser", url: "https://music.youtube.com/" };
  const { input, known } = await desktop.prepare({ items: [music, { name: "word", url: "" }], split: true });
  assert.equal(known, false);
  const context = { requestId: "r", sessionId: "s", message: "m" };
  const error = await tools.invoke("computer.desktop.open", input, context as never).catch((problem: unknown) => problem);
  assert.ok(error instanceof PermissionRequiredError);
  assert.match(error.challenge.approvalSummary ?? "", /music\.youtube\.com\/ in your own Brave.*; Word; and put them side by side/);
  assert.deepEqual(scripts, [], "nothing opens before the click");
  await permissions.decideWrite({ challengeId: error.challenge.id, approve: true, method: "authenticated_ui" });
  const result = await tools.invoke<typeof input, { succeeded: boolean; say: string }>("computer.desktop.open", input, { ...context, confirmationId: error.challenge.id } as never);
  assert.deepEqual([result.succeeded, result.say], [false, "Opened music.youtube.com in your Brave. I started Word, but no window came up."]);
  assert.deepEqual(JSON.parse(await readFile(path.join(dataDir, "state", "desktop-allowed.json"), "utf8")), { allowed: ["browser:brave:music.youtube.com", "app:word"] });

  const asks = async (item: { name: string; url: string }) => !(await desktop.prepare({ items: [item], split: false })).known;
  assert.deepEqual(await Promise.all([music, { name: "Brave", url: "https://music.youtube.com/search?q=a song" }, { name: "Brave", url: "https://music.youtube.com/x?private=words" },
    { name: "Edge", url: "https://music.youtube.com/" }, { name: "Brave", url: "" }, { name: "notes", url: "" }].map(asks)), [false, false, true, true, true, true]);
  for (const [name, url, why] of [["chrome", "", /not installed/], ["spotify", "", /No installed app/], ["word", "https://example.com/", /only in Brave/], ["brave", "http://localhost:3000/", /https|public/i], ["brave", "file:///c:/", /https/i]] as const) {
    await assert.rejects(desktop.prepare({ items: [{ name, url }], split: false }), why);
  }
  await assert.rejects(desktop.open({ items: [{ label: "Uninstall Word", url: "", id: "app:gone" }], split: false }), /cannot be opened/);
  // A quote in an address stays inside the script's own quotes.
  await desktop.open({ items: [{ label: "Brave", id: "browser:brave", url: "https://example.com/'\"; calc" }], split: false });
  assert.match(scripts.at(-1)!, /https:\/\/example\.com\/''%22;%20calc/);
});
