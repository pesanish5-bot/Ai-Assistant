import assert from "node:assert/strict";
import test from "node:test";
import { WarmPowerShell, warmPowerShellRunner, HELPER_SCRIPT } from "../core/integrations/windowsHelper.ts";

const windows = process.platform === "win32";

test("the helper runs only fixed host code and never evaluates input with Invoke-Expression", () => {
  assert.match(HELPER_SCRIPT, /\[powershell\]::Create\(\)/, "each request runs in its own runspace");
  assert.match(HELPER_SCRIPT, /WaitOne\(/, "each request has a timeout");
  assert.doesNotMatch(HELPER_SCRIPT, /Invoke-Expression|\biex\b|EncodedCommand|Start-Process|Net\.WebClient|Invoke-WebRequest/i);
});

test("a warm helper answers repeated scripts fast, survives exit, reports errors and restarts", { skip: !windows }, async () => {
  const helper = new WarmPowerShell();
  try {
    const first = await helper.run("Write-Output 'one'\nexit 0\nWrite-Output 'never'", 20_000);
    assert.equal(first.trim(), "one", "exit ends only that script");
    const started = performance.now();
    assert.equal((await helper.run("Write-Output ('t' + 1)", 5_000)).trim(), "t1");
    assert.ok(performance.now() - started < 1_000, "warm calls skip PowerShell start-up");
    await assert.rejects(helper.run("$ErrorActionPreference = 'Stop'; throw 'boom'", 5_000), /PowerShell helper/);
    await assert.rejects(helper.run("Start-Sleep -Seconds 5", 500), /timed out/);
    assert.equal((await helper.run("Write-Output 'back'", 20_000)).trim(), "back", "a new helper starts after a timeout");
    const both = await Promise.all([helper.run("Write-Output 'a'", 5_000), helper.run("Write-Output 'b'", 5_000)]);
    assert.deepEqual(both.map((value) => value.trim()), ["a", "b"], "requests are answered in order");
  } finally {
    helper.close();
  }
});

test("the runner adapter passes -Command scripts to the helper and keeps the timeout", { skip: !windows }, async () => {
  const result = await warmPowerShellRunner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Write-Output 'via runner'"], { timeout: 20_000 });
  assert.equal(result.stdout.trim(), "via runner");
  await assert.rejects(warmPowerShellRunner("cmd.exe", ["/c", "echo"], {}), /only runs PowerShell -Command/);
});
