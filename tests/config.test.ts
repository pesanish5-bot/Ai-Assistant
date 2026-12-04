import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig } from "../core/config.ts";
import { MarkdownVault } from "../core/vault.ts";

test("configuration parses repositories without exposing a required token", () => {
  const config = loadConfig(
    {
      BAKSHI_DATA_DIR: ".private-bakshi",
      BAKSHI_TIMEZONE: "Europe/London",
      BAKSHI_GITHUB_REPOSITORIES: "owner/one, owner/two,owner/one",
    },
    "C:\\workspace",
  );

  assert.equal(config.dataDir, path.resolve("C:\\workspace", ".private-bakshi"));
  assert.equal(config.vaultDir, path.resolve("C:\\workspace", ".private-bakshi", "vault"));
  assert.equal(config.timezone, "Europe/London");
  assert.deepEqual(config.github.repositories, ["owner/one", "owner/two"]);
  assert.equal(config.github.token, undefined);
});

test("configuration keeps the default Vault inside ignored local state", () => {
  const config = loadConfig({}, "C:\\workspace");

  assert.equal(config.dataDir, path.resolve("C:\\workspace", ".bakshi"));
  assert.equal(config.vaultDir, path.resolve("C:\\workspace", ".bakshi", "vault"));
});

test("configuration permits an explicit private Vault override", () => {
  const config = loadConfig(
    { BAKSHI_VAULT_DIR: "D:\\PrivateData\\bakshi-vault" },
    "C:\\workspace",
  );

  assert.equal(config.vaultDir, path.resolve("D:\\PrivateData\\bakshi-vault"));
});

test("the default private Vault initializes without repository templates", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "bakshi-private-vault-config-"));
  try {
    const config = loadConfig({}, directory);
    const vault = new MarkdownVault(config.vaultDir);

    await vault.initialize();

    assert.deepEqual(
      (await readdir(config.vaultDir)).sort(),
      ["AGENTS.md", "CHANGELOG.md", "INDEX.md", "outputs", "raw", "wiki"],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("configuration rejects an invalid timezone", () => {
  assert.throws(
    () => loadConfig({ BAKSHI_TIMEZONE: "Not/AZone" }, "C:\\workspace"),
    /Invalid BAKSHI_TIMEZONE/,
  );
});

test("configuration selects Gemini when only that key is present", () => {
  const config = loadConfig({ GEMINI_API_KEY: "test-gemini-key" }, "C:\\workspace");
  assert.equal(config.brain?.provider, "gemini");
  assert.equal(config.brain?.model, "gemini-3.5-flash-lite");
  assert.equal(config.brain?.apiKey, "test-gemini-key");
});

test("configuration rejects malformed GitHub repository names", () => {
  assert.throws(
    () => loadConfig({ BAKSHI_GITHUB_REPOSITORIES: "not-a-repository" }, "C:\\workspace"),
    /Expected owner\/repository/,
  );
});
