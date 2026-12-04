import assert from "node:assert/strict";
import childProcess, { type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { PassThrough } from "node:stream";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { WarmPowerShell, warmPowerShellRunner, HELPER_SCRIPT } from "../core/integrations/windowsHelper.ts";

const windows = process.platform === "win32";

test("the helper runs only fixed host code and never evaluates input with Invoke-Expression", () => {
  assert.match(HELPER_SCRIPT, /\[powershell\]::Create\(\)/, "each request runs in its own runspace");
  assert.match(HELPER_SCRIPT, /WaitOne\(/, "each request has a timeout");
  assert.doesNotMatch(HELPER_SCRIPT, /Invoke-Expression|\biex\b|EncodedCommand|Start-Process|Net\.WebClient|Invoke-WebRequest/i);
});

function stubHelper(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    unref() {},
    kill: t.mock.fn(),
  });
  const requests: Array<{ id: number; timeoutMs: number }> = [];
  child.stdin.on("data", (data: Buffer) => requests.push(JSON.parse(data.toString())));
  const spawn = t.mock.method(childProcess, "spawn", () => child as unknown as ChildProcessWithoutNullStreams);
  syncBuiltinESMExports();
  const helper = new WarmPowerShell();
  t.after(() => {
    helper.close();
    spawn.mock.restore();
    syncBuiltinESMExports();
  });
  return { helper, child, requests };
}

test("slow PowerShell startup leaves the request its full timeout", async (t) => {
  const { helper, child, requests } = stubHelper(t);
  helper.warm();
  const result = helper.run("Write-Output 'ready'", 100);
  await setImmediate();

  t.mock.timers.tick(29_000);
  assert.equal(requests.length, 0);
  child.stdout.write('{"ready":true}\n');
  await setImmediate();

  assert.equal(requests.length, 1);
  assert.equal(requests[0].timeoutMs, 100);
  t.mock.timers.tick(1_500);
  child.stdout.write(JSON.stringify({ id: requests[0].id, ok: true, stdout: "ready" }) + "\n");
  assert.equal(await result, "ready");
});

test("PowerShell that never signals readiness hits the startup timeout", async (t) => {
  const { helper, child, requests } = stubHelper(t);
  const rejected = assert.rejects(helper.run("Write-Output 'ready'", 100), /timed out during startup/);
  await setImmediate();

  t.mock.timers.tick(30_000);
  await rejected;
  assert.equal(requests.length, 0);
  assert.equal(child.kill.mock.callCount(), 1);
});

test("a ready helper that never replies hits the request timeout", async (t) => {
  const { helper, child, requests } = stubHelper(t);
  const rejected = assert.rejects(helper.run("Write-Output 'ready'", 100), /helper timed out\.$/);
  await setImmediate();
  child.stdout.write('{"ready":true}\n');
  await setImmediate();

  assert.equal(requests.length, 1);
  t.mock.timers.tick(2_099);
  assert.equal(child.kill.mock.callCount(), 0);
  t.mock.timers.tick(1);
  await rejected;
  assert.equal(child.kill.mock.callCount(), 1);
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
