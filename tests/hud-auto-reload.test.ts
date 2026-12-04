import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bakshiVersion } from "../core/version.ts";

// Live 2026-11-28: after `bakshi:update` the open HUD window kept the old page,
// so the new Voice row never reached the owner until a manual reload.
test("the running version comes from package.json and is a plain x.y.z", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  assert.equal(bakshiVersion(process.cwd()), pkg.version);
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-version-"));
  try {
    assert.equal(bakshiVersion(dir), null, "missing package.json");
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ version: "1.2.3<script>" }));
    assert.equal(bakshiVersion(dir), null, "odd version text is not reported");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the HUD reloads itself after an update, only when nothing is in progress", async () => {
  const hud = await readFile(new URL("../components/HudStatusPanels.tsx", import.meta.url), "utf8");
  assert.match(hud, /firstVersion\.current !== null && body\.version !== firstVersion\.current/);
  assert.match(hud, /\[aria-label="Approval needed"\]/, "never while an approval waits");
  assert.match(hud, /#bakshi-command/, "never while the owner is typing");
  assert.match(hud, /window\.location\.reload\(\)/);
});
