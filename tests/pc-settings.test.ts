import assert from "node:assert/strict";
import test from "node:test";
import { ConversationBrain } from "../core/brain.ts";
import { createPcSettingsTool, PC_SETTINGS_ACTIONS, type PcSettingsInput } from "../core/integrations/pcSettings.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService, type PermissionChallenge } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const gib = 1024 ** 3;
const mappings: Array<{ input: PcSettingsInput; script: RegExp; output: string; reply: RegExp }> = [
  { input: { action: "brightness_up" }, script: /\$target = \[Math\]::Min\(100, \$current \+ 10\)/, output: "[80]", reply: /80%/ },
  { input: { action: "brightness_down" }, script: /\$target = \[Math\]::Max\(0, \$current - 10\)/, output: "[60]", reply: /60%/ },
  { input: { action: "brightness_set", level: 45 }, script: /\$target = 45\n/, output: "[45]", reply: /45%/ },
  { input: { action: "dark_mode" }, script: /\$value = 0\n/, output: "confirmed", reply: /dark mode is set/ },
  { input: { action: "light_mode" }, script: /\$value = 1\n/, output: "confirmed", reply: /light mode is set/ },
  { input: { action: "focus_on" }, script: /\$enable = \$true\n/, output: "confirmed", reply: /Do not disturb is on/ },
  { input: { action: "focus_off" }, script: /\$enable = \$false\n/, output: "confirmed", reply: /Do not disturb is off/ },
  { input: { action: "battery" }, script: /Get-CimInstance -ClassName Win32_Battery/, output: "[78]", reply: /78%/ },
  { input: { action: "disk_space" }, script: /DriveType -eq 'Fixed'/, output: JSON.stringify([{ drive: "C:", free: 25 * gib, total: 100 * gib }]), reply: /C: has 25.0 GiB free of 100.0 GiB/ },
  { input: { action: "lock" }, script: /if \(-not \[BakshiPcSettingsNative\]::LockWorkStation\(\)\)/, output: "requested", reply: /accepted the workstation lock request/ },
];

for (const { input, script, output, reply } of mappings) {
  test("pc_settings maps and logs " + input.action, async () => {
    const logger = new MemoryLogger();
    const scripts: string[] = [];
    const settings = createPcSettingsTool(async (command) => {
      scripts.push(command);
      return output + "\r\n";
    }, logger);
    assert.match(await settings.execute(input, "mapping"), reply);
    assert.equal(scripts.length, 1);
    assert.match(scripts[0], script);
    assert.match(scripts[0], /\$ErrorActionPreference = 'Stop'/);
    if (input.action.startsWith("brightness")) {
      assert.match(scripts[0], /WmiMonitorBrightnessMethods/);
      assert.match(scripts[0], /WmiSetBrightness\(0, \[byte\]\$target\)/);
      assert.match(scripts[0], /\$result.ReturnValue -ne 0/);
      assert.match(scripts[0], /\$readback = @\(Get-WmiObject/);
    }
    if (input.action.endsWith("_mode")) {
      assert.match(scripts[0], /HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize/);
      assert.match(scripts[0], /@\('AppsUseLightTheme', 'SystemUsesLightTheme'\)/);
      assert.match(scripts[0], /Theme readback failed/);
      assert.doesNotMatch(scripts[0], /HKLM|Stop-Process|Restart-Computer/);
    }
    if (input.action.startsWith("focus")) {
      assert.match(scripts[0], /\$build -ge 22621/);
      assert.match(scripts[0], /ms-settings:notifications/);
      assert.match(scripts[0], /ms-settings:quiethours/);
      assert.match(scripts[0], /Get-Process -Name SystemSettings/);
      assert.match(scripts[0], /Find-Controls \$root 'Do not disturb'/);
      assert.match(scripts[0], /if \(\$before -ne \$desired\) \{ \$pattern.Toggle\(\) \}/);
      assert.match(scripts[0], /\$pattern.Current.ToggleState -eq \$desired/);
      assert.match(scripts[0], /Find-Controls \$root 'Priority only'/);
      assert.match(scripts[0], /\$pattern.Current.IsSelected/);
      assert.doesNotMatch(scripts[0], /Set-ItemProperty|New-ItemProperty|SendKeys/);
    }
    assert.deepEqual(logger.records.map(({ event, fields }) => ({ event, fields })), [
      { event: "pc_settings.action", fields: { requestId: "mapping", action: input.action, succeeded: true, ...(input.action === "brightness_set" ? { level: input.level } : {}) } },
    ]);
  });
}

test("brightness accepts inclusive endpoints and reports actual readback", async () => {
  const commands: string[] = [];
  const settings = createPcSettingsTool(async (script) => {
    commands.push(script);
    return script.includes("$target = 0\n") ? "[0]" : "[99,100]";
  }, new MemoryLogger());
  assert.match(await settings.execute({ action: "brightness_set", level: 0 }, "zero"), /0%/);
  assert.match(await settings.execute({ action: "brightness_set", level: 100 }, "max"), /99%, 100%/);
  assert.match(commands[0], /\$target = 0\n/);
  assert.match(commands[1], /\$target = 100\n/);
});

test("invalid actions, extra fields and invalid levels never run PowerShell", async () => {
  const settings = createPcSettingsTool(async () => assert.fail("Unexpected script"), new MemoryLogger());
  const invalid = [null, [], {}, { action: "constructor" }, { action: "uninstall" }, { action: "airplane_mode" },
    { action: "lock", level: 1 }, { action: "battery", script: "whoami" }, { action: "brightness_set" },
    ...[-1, 101, 1.5, "50", null, NaN, Infinity, "0; whoami"].map((level) => ({ action: "brightness_set", level }))];
  for (const input of invalid) await assert.rejects(settings.execute(input, "bad"), /Malformed|Brightness must|Only brightness_set/);
});

test("unsupported screens and missing focus controls report and log failure", async () => {
  const logger = new MemoryLogger();
  const settings = createPcSettingsTool(async (script) => script.includes("WmiMonitorBrightnessMethods") ? "unsupported" : "unavailable", logger);
  assert.match(await settings.execute({ action: "brightness_down" }, "unsupported"), /doesn't support Windows brightness/);
  assert.match(await settings.execute({ action: "focus_on" }, "unavailable"), /couldn't find the Do not disturb/);
  assert.equal(logger.records.length, 2);
  assert.ok(logger.records.every(({ fields }) => fields.succeeded === false));
});

test("battery handles no battery and multiple battery levels", async () => {
  const outputs = ["[]", "[0,100]"];
  const settings = createPcSettingsTool(async () => outputs.shift()!, new MemoryLogger());
  assert.equal(await settings.execute({ action: "battery" }, "none"), "Windows reports no battery.");
  assert.equal(await settings.execute({ action: "battery" }, "multiple"), "Battery levels: 0%, 100%.");
});

test("disk-space parsing handles zero free space, multiple fixed drives and no ready drives", async () => {
  const outputs = [JSON.stringify([{ drive: "c:", free: 0, total: 100 * gib }, { drive: "D:", free: 1.5 * gib, total: 10 * gib }]), "[]"];
  const settings = createPcSettingsTool(async () => outputs.shift()!, new MemoryLogger());
  assert.equal(await settings.execute({ action: "disk_space" }, "drives"), "C: has 0.0 GiB free of 100.0 GiB. D: has 1.5 GiB free of 10.0 GiB.");
  assert.equal(await settings.execute({ action: "disk_space" }, "none"), "Windows found no ready fixed drives.");
});

test("malformed information and unconfirmed settings changes never report success", async () => {
  const logger = new MemoryLogger();
  const invalid: Array<[PcSettingsInput, string]> = [
    [{ action: "brightness_up" }, "[]"], [{ action: "brightness_set", level: 50 }, "[101]"],
    [{ action: "battery" }, "[null]"], [{ action: "battery" }, "[\"50\"]"], [{ action: "battery" }, "[-1]"],
    [{ action: "battery" }, "not JSON"], [{ action: "disk_space" }, "{}"],
    [{ action: "disk_space" }, '[{"drive":"C:\\nprivate","free":0,"total":100}]'],
    [{ action: "disk_space" }, '[{"drive":"C:","free":100,"total":99}]'],
    [{ action: "disk_space" }, '[{"drive":"C:","free":-1,"total":100}]'],
    [{ action: "dark_mode" }, ""], [{ action: "light_mode" }, "sent"],
    [{ action: "focus_off" }, "toggled"], [{ action: "lock" }, "false"],
  ];
  for (const [input, output] of invalid) {
    const settings = createPcSettingsTool(async () => output, logger);
    assert.match(await settings.execute(input, "bad"), /^I couldn't/);
  }
  const failing = createPcSettingsTool(async () => { throw new Error("private OS error"); }, logger);
  assert.match(await failing.execute({ action: "lock" }, "failure"), /^I couldn't/);
  assert.equal(logger.records.length, invalid.length + 1);
  assert.ok(logger.records.every(({ fields }) => fields.succeeded === false));
  assert.doesNotMatch(JSON.stringify(logger.records), /private/);
});

function fixture(modelInput: unknown = { action: "brightness_set", level: 70 }, riskyRunner?: (script: string) => Promise<string>) {
  const requests: LanguageModelRequest[] = [];
  const scripts: string[] = [];
  const logger = new MemoryLogger();
  const provider: LanguageModelProvider = {
    id: "fixture",
    async generate(request) {
      requests.push(request);
      const call = { name: "pc_settings", callId: "call", arguments: JSON.stringify(modelInput) };
      return { model: "fixture", text: "", toolCalls: [call], output: [{ type: "function_call", call_id: call.callId, name: call.name, arguments: call.arguments }] };
    },
    async *streamText() {
      assert.fail("Explicit settings request must not stream a model reply.");
    },
  };
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), 60_000, { enableTrustedWrites: true });
  const registry = new ToolRegistry(permissions, logger);
  const brain = new ConversationBrain(provider, registry, {
    pcSettings: createPcSettingsTool(async (script) => {
      scripts.push(script);
      if (riskyRunner) return riskyRunner(script);
      if (script.includes("WmiMonitorBrightnessMethods")) return "[70]";
      if (script.includes("Win32_Battery")) return "[78]";
      if (script.includes("DriveInfo")) return "[]";
      if (script.includes("::LockWorkStation()")) return "requested";
      if (script.includes("$form.ShowDialog()")) return "elapsed";
      if (script.includes("::SetSuspendState(") || script.includes("shutdown.exe")) return "requested";
      return "confirmed";
    }, logger),
  });
  return { brain, scripts, requests, logger, permissions, registry };
}

function conversation(message: string) {
  return [{ role: "user" as const, content: message }];
}

test("common settings commands execute directly without approval or a model round trip", async () => {
  const { brain, scripts, requests, logger, permissions } = fixture();
  const messages = ["Brightness up", "Brightness down", "Set brightness to 70%", "Dark mode on", "Light mode", "Focus on", "Turn off do not disturb", "How much battery?", "How much disk space is left?", "Lock the PC"];
  for (const [index, message] of messages.entries()) {
    const reply = await brain.reply("text", conversation(message), { message, requestId: message });
    assert.match(reply, /^(Screen brightness|Windows|Battery)/);
    assert.equal(logger.records[index].fields.action, PC_SETTINGS_ACTIONS[index]);
  }
  assert.equal(scripts.length, messages.length);
  assert.equal(requests.length, 0);
  assert.deepEqual(await permissions.grants(), []);
});

test("invalid spoken brightness gets a clear local response without running a script", async () => {
  const { brain, scripts, requests } = fixture();
  for (const message of ["Set brightness to -1", "Brightness 101%", "Brightness 42.5 percent", "Set brightness to 200% on my laptop"]) {
    assert.match(await brain.reply("text", conversation(message), { message, requestId: message }), /whole percentage from 0 to 100/);
  }
  assert.equal(scripts.length, 0);
  assert.equal(requests.length, 0);
});

test("streamed voice settings use the same local action once", async () => {
  const { brain, scripts, requests } = fixture();
  const message = "Hey Bakshi, please brightness down";
  const chunks = [];
  for await (const chunk of brain.replyStream("voice", conversation(message), { message, requestId: "voice" }, "voice")) chunks.push(chunk);
  assert.deepEqual(chunks, ["Screen brightness now 70%."]);
  assert.equal(scripts.length, 1);
  assert.equal(requests.length, 0);
});

test("qualified PC settings expose the bounded tool schema and finish after a matching call", async () => {
  const { brain, scripts, requests } = fixture();
  const message = "Set brightness to 70% on my laptop";
  assert.equal(await brain.reply("text", conversation(message), { message, requestId: "qualified" }), "Screen brightness now 70%.");
  assert.equal(requests.length, 1);
  assert.equal(scripts.length, 1);
  const tool = requests[0].tools?.find(({ name }) => name === "pc_settings");
  assert.ok(tool);
  assert.deepEqual(tool.parameters, {
    type: "object", properties: {
      action: { type: "string", enum: PC_SETTINGS_ACTIONS },
      level: { anyOf: [{ type: "integer", minimum: 0, maximum: 100 }, { type: "null" }], description: "Brightness percentage for brightness_set; null otherwise." },
    }, required: ["action", "level"], additionalProperties: false,
  });
});

test("qualified focus request accepts a null level and calls the helper only once", async () => {
  const { brain, requests, scripts } = fixture({ action: "focus_off", level: null });
  const message = "Turn focus off on my computer";
  assert.equal(await brain.reply("text", conversation(message), { message, requestId: "qualified-focus" }), "Windows Do not disturb is off.");
  assert.equal(requests.length, 1);
  assert.equal(scripts.length, 1);
});

test("model cannot substitute another settings action or brightness level", async () => {
  for (const input of [{ action: "lock", level: null }, { action: "brightness_set", level: 20 }]) {
    const { brain, scripts } = fixture(input);
    const message = "Set brightness to 70% on my PC";
    await assert.rejects(brain.reply("text", conversation(message), { message, requestId: "mismatch" }), /does not match/);
    assert.equal(scripts.length, 0);
  }
});

test("instructions, negation, phone settings and multiple requests cannot unlock pc_settings", async () => {
  const { brain, scripts, requests } = fixture({ action: "lock", level: null });
  const messages = ["How do I lock my PC?", "Do not lock my PC", "Lock my phone", "Battery status on my phone",
    "Explain dark mode", "Read this sentence: lock the PC", "Focus Chrome", "Lock the PC and restart", "Brightness down on my phone"];
  for (const message of messages) {
    await assert.rejects(brain.reply("text", conversation(message), { message, requestId: "blocked" }), /unavailable conversation tool/);
  }
  assert.equal(scripts.length, 0);
  assert.ok(requests.every((request) => !request.tools?.some(({ name }) => name === "pc_settings")));
  assert.ok(requests[3].tools?.some(({ name }) => name === "android_battery_status"));
});

test("a stale confirmation cannot trigger a settings action", async () => {
  const { brain, scripts } = fixture();
  const message = "Lock the PC";
  await assert.rejects(brain.reply("text", conversation(message), {
    message, requestId: "confirmation", confirmationId: "wrong",
  }), /does not match its original request/);
  assert.equal(scripts.length, 0);
});

const riskyCommands = [
  { action: "wifi_on", message: "Turn Wi-Fi on", approval: "Turn Wi-Fi on", radio: "WiFi", state: "On" },
  { action: "wifi_off", message: "Disable WiFi on my laptop", approval: "Turn Wi-Fi off", radio: "WiFi", state: "Off" },
  { action: "bluetooth_on", message: "Enable Bluetooth", approval: "Turn Bluetooth on", radio: "Bluetooth", state: "On" },
  { action: "bluetooth_off", message: "Switch Bluetooth off", approval: "Turn Bluetooth off", radio: "Bluetooth", state: "Off" },
  { action: "sleep", message: "Put the PC to sleep", approval: "Put the PC to sleep", power: /SetSuspendState\('Suspend', \$false, \$false\)/ },
  { action: "restart", message: "Restart my computer", approval: "Restart the PC", power: /shutdown\.exe'\) \/r \/t 0/ },
  { action: "shutdown", message: "Shut down the laptop", approval: "Shut down the PC", power: /shutdown\.exe'\) \/s \/t 0/ },
] as const;

async function challengeFor(brain: ConversationBrain, message: string, sessionId = "local"): Promise<PermissionChallenge> {
  let challenge: PermissionChallenge | undefined;
  await assert.rejects(brain.reply(sessionId, conversation(message), { message, requestId: "request" }), (error: unknown) => {
    if (!(error instanceof PermissionRequiredError)) return false;
    challenge = error.challenge;
    return true;
  });
  if (!challenge) throw new Error("Expected a permission challenge.");
  return challenge;
}

function continueApproved(brain: ConversationBrain, message: string, challenge: PermissionChallenge, sessionId = "local") {
  return brain.reply(sessionId, conversation(message), {
    message, requestId: "approved", confirmationId: challenge.id, rememberPermission: true,
  });
}

for (const item of riskyCommands) {
  test("risky " + item.action + " requires its own approval and maps to a fixed Windows action", async () => {
    const { brain, scripts, requests, permissions, registry } = fixture();
    const challenge = await challengeFor(brain, item.message);
    const power = "power" in item;
    assert.equal(challenge.toolName, power ? "pc_settings.power" : "pc_settings.radio");
    assert.equal(challenge.risk, power ? "consequential_write" : "reversible_write");
    assert.equal(challenge.approvalSummary, item.approval);
    assert.equal(scripts.length, 0);
    assert.equal(requests.length, 0);
    if (power) {
      await assert.rejects(permissions.decideWrite({
        challengeId: challenge.id, approve: true, method: "voice", speakerVerified: true,
      }), /Voice approval is only allowed for reversible writes/);
      assert.equal(scripts.length, 0);
    }
    await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    const reply = await continueApproved(brain, item.message, challenge);
    assert.equal(requests.length, 0);
    if (power) {
      assert.match(reply, /Windows accepted the request/);
      assert.equal(scripts.length, 2);
      assert.match(scripts[0], /in 10 seconds/);
      assert.match(scripts[0], /\$form.Add_Shown\(\{ \$clock.Start\(\); \$timer.Start\(\) \}\)/);
      assert.match(scripts[0], /\$clock.Elapsed.TotalSeconds -ge 10/);
      assert.match(scripts[0], /\$stop.Text = 'Stop'/);
      assert.match(scripts[0], /\$stop.DialogResult = \[System.Windows.Forms.DialogResult\]::Cancel/);
      assert.match(scripts[0], /\$form.CancelButton = \$stop/);
      assert.doesNotMatch(scripts[0], /shutdown\.exe|SetSuspendState/);
      assert.match(scripts[1], item.power);
      assert.doesNotMatch(scripts[1], /\/f\b/);
    } else {
      assert.equal(scripts.length, 1);
      assert.match(scripts[0], /Windows.Devices.Radios.Radio/);
      assert.ok(scripts[0].includes("[string]$_.Kind -eq '" + item.radio + "'"));
      assert.ok(scripts[0].includes("$desired = $stateType::" + item.state));
      assert.match(scripts[0], /RequestAccessAsync\(\)/);
      assert.match(scripts[0], /if \(\[string\]\$access -ne 'Allowed'\)/);
      assert.match(scripts[0], /SetStateAsync\(\$desired\)/);
      assert.match(scripts[0], /if \(\[string\]\$result -ne 'Allowed'\)/);
      assert.match(scripts[0], /\$_.State -ne \$desired/);
      assert.match(reply, new RegExp("is " + item.state.toLowerCase()));
    }
    assert.equal(registry.takeTrace("approved")[0].ok, true);
    assert.deepEqual(await permissions.grants(), []);
    await assert.rejects(continueApproved(brain, item.message, challenge), /does not match its original request/);
    const next = await challengeFor(brain, item.message);
    assert.notEqual(next.id, challenge.id);
  });

  test("refused " + item.action + " stays refused, including if confirmation is replayed", async () => {
    const { brain, permissions, scripts } = fixture();
    const challenge = await challengeFor(brain, item.message);
    await permissions.decideWrite({ challengeId: challenge.id, approve: false, method: "authenticated_ui" });
    await assert.rejects(continueApproved(brain, item.message, challenge), /Unknown permission confirmation/);
    await assert.rejects(continueApproved(brain, item.message, challenge), /does not match its original request/);
    assert.equal(scripts.length, 0);
    await assert.rejects(permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" }), /Unknown permission confirmation/);
  });
}

test("the approval-free PC settings executor refuses every risky action", async () => {
  const settings = createPcSettingsTool(async () => assert.fail("Unapproved script"), new MemoryLogger());
  for (const { action } of riskyCommands) {
    await assert.rejects(settings.execute({ action }, "unapproved"), /requires approval/);
  }
});

test("an untrusted confirmation ID, changed message and different session cannot authorize power", async () => {
  const { brain, scripts, permissions } = fixture();
  const message = "Restart my PC";
  const challenge = await challengeFor(brain, message);
  await assert.rejects(continueApproved(brain, "Shut down my PC", challenge), /does not match its original request/);
  await assert.rejects(continueApproved(brain, message, challenge, "other"), /does not match its original request/);
  await assert.rejects(continueApproved(brain, message, challenge), /trusted confirmation channel/);
  assert.equal(scripts.length, 0);
  await assert.rejects(permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" }), /Unknown permission confirmation/);
});

test("verified voice approval works for a radio only", async () => {
  const { brain, permissions, scripts } = fixture();
  const message = "Turn off Wi-Fi";
  const challenge = await challengeFor(brain, message);
  await assert.rejects(permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "voice" }), /speaker verification/);
  assert.equal(scripts.length, 0);
  await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "voice", speakerVerified: true });
  assert.equal(await continueApproved(brain, message, challenge), "Wi-Fi is off.");
  assert.equal(scripts.length, 1);
});

for (const item of riskyCommands.filter((item) => "power" in item)) {
  test("Stop during the " + item.action + " countdown prevents the power command", async () => {
    const countdown = Promise.withResolvers<string>();
    const started = Promise.withResolvers<void>();
    const { brain, scripts, permissions, registry } = fixture(undefined, async () => {
      started.resolve();
      return countdown.promise;
    });
    const challenge = await challengeFor(brain, item.message);
    await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    const reply = continueApproved(brain, item.message, challenge);
    await started.promise;
    assert.equal(scripts.length, 1);
    assert.match(scripts[0], /\$stop.Text = 'Stop'/);
    countdown.resolve("cancelled");
    assert.equal(await reply, "Power action cancelled.");
    assert.equal(scripts.length, 1);
    assert.equal(registry.takeTrace("approved")[0].ok, false);
  });
}

test("a missing or failed countdown never runs the power command", async () => {
  for (const output of ["", "requested", new Error("timeout")]) {
    const { brain, scripts, permissions } = fixture(undefined, async () => {
      if (output instanceof Error) throw output;
      return output;
    });
    const message = "Restart the PC";
    const challenge = await challengeFor(brain, message);
    await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    assert.match(await continueApproved(brain, message, challenge), /couldn't confirm/);
    assert.equal(scripts.length, 1);
  }
});

test("radio denied, unavailable or malformed readback does not claim success", async () => {
  for (const output of ["denied", "unavailable", "Allowed", ""]) {
    const { brain, permissions, scripts, registry } = fixture(undefined, async () => output);
    const message = "Turn on Bluetooth";
    const challenge = await challengeFor(brain, message);
    await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
    assert.match(await continueApproved(brain, message, challenge), /refused|unavailable|couldn't confirm/);
    assert.equal(scripts.length, 1);
    assert.equal(registry.takeTrace("approved")[0].ok, false);
  }
});

test("instructions, negation and multi-action requests cannot offer or run a risky action", async () => {
  const { brain, scripts, requests } = fixture({ action: "shutdown", level: null });
  for (const message of ["How do I shut down my PC?", "Do not restart my PC", "Turn Wi-Fi off on my phone",
    "Restart Chrome", "Turn Bluetooth on and turn Wi-Fi off", "Uninstall Windows", "Disable the firewall", "Turn off antivirus", "Change UAC"]) {
    await assert.rejects(brain.reply("local", conversation(message), { message, requestId: "blocked" }), /unavailable conversation tool/);
  }
  assert.equal(scripts.length, 0);
  assert.ok(requests.every((request) => !request.tools?.some(({ name }) => name === "pc_settings")));
});

test("the streamed voice request also requires a trusted power click", async () => {
  const { brain, scripts, requests } = fixture();
  const message = "Hey Bakshi, please restart the PC";
  await assert.rejects(async () => {
    for await (const _chunk of brain.replyStream("voice", conversation(message), { message, requestId: "voice" }, "voice")) {
      assert.fail("Unapproved power reply");
    }
  }, (error: unknown) => error instanceof PermissionRequiredError && error.challenge.risk === "consequential_write");
  assert.equal(scripts.length, 0);
  assert.equal(requests.length, 0);
});

test("bare power commands ask for the exact click approval", async () => {
  const { brain, scripts } = fixture();
  for (const [message, approval] of [["Sleep", "Put the PC to sleep"], ["Restart", "Restart the PC"], ["Shutdown", "Shut down the PC"]]) {
    const challenge = await challengeFor(brain, message);
    assert.equal(challenge.risk, "consequential_write");
    assert.equal(challenge.approvalSummary, approval);
  }
  assert.equal(scripts.length, 0);
});

test("a second risky approval cannot start while the first countdown is active", async () => {
  const countdown = Promise.withResolvers<string>();
  const started = Promise.withResolvers<void>();
  const { brain, scripts, permissions } = fixture(undefined, async () => {
    started.resolve();
    return countdown.promise;
  });
  const first = await challengeFor(brain, "Restart the PC", "first");
  const second = await challengeFor(brain, "Shut down the PC", "second");
  for (const challenge of [first, second]) {
    await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
  }
  const reply = continueApproved(brain, "Restart the PC", first, "first");
  await started.promise;
  assert.match(await continueApproved(brain, "Shut down the PC", second, "second"), /already running/);
  assert.equal(scripts.length, 1);
  countdown.resolve("cancelled");
  assert.equal(await reply, "Power action cancelled.");
  assert.equal(scripts.length, 1);
});

test("a completed countdown with an unconfirmed power request reports failure", async () => {
  const { brain, scripts, permissions, registry } = fixture(undefined, async (script) =>
    script.includes("$form.ShowDialog()") ? "elapsed" : "");
  const message = "Shut down the PC";
  const challenge = await challengeFor(brain, message);
  await permissions.decideWrite({ challengeId: challenge.id, approve: true, method: "authenticated_ui" });
  assert.match(await continueApproved(brain, message, challenge), /couldn't confirm/);
  assert.equal(scripts.length, 2);
  assert.equal(registry.takeTrace("approved")[0].ok, false);
});
