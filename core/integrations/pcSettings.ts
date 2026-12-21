import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ConsoleLogger, type Logger } from "../observability.ts";
import type { ToolRegistry } from "../tools.ts";
import { warmPowerShellRunner } from "./windowsHelper.ts";

export const PC_SETTINGS_ACTIONS = Object.freeze([
  "brightness_up", "brightness_down", "brightness_set", "dark_mode", "light_mode",
  "focus_on", "focus_off", "battery", "disk_space", "lock",
  "wifi_on", "wifi_off", "bluetooth_on", "bluetooth_off", "sleep", "restart", "shutdown",
] as const);
export type PcSettingsAction = typeof PC_SETTINGS_ACTIONS[number];
export type PcSettingsInput = { action: "brightness_set"; level: number }
  | { action: Exclude<PcSettingsAction, "brightness_set"> };

const RADIO_LABELS = {
  wifi_on: "Turn Wi-Fi on", wifi_off: "Turn Wi-Fi off",
  bluetooth_on: "Turn Bluetooth on", bluetooth_off: "Turn Bluetooth off",
} as const;
const POWER_LABELS = { sleep: "Put the PC to sleep", restart: "Restart the PC", shutdown: "Shut down the PC" } as const;
type RadioAction = keyof typeof RADIO_LABELS;
type PowerAction = keyof typeof POWER_LABELS;

function isRadioAction(action: PcSettingsAction): action is RadioAction {
  return Object.hasOwn(RADIO_LABELS, action);
}

export function isPowerAction(action: PcSettingsAction): action is PowerAction {
  return Object.hasOwn(POWER_LABELS, action);
}

export function isRiskyPcSettingsAction(action: PcSettingsAction): action is RadioAction | PowerAction {
  return isRadioAction(action) || isPowerAction(action);
}

export function isBrightnessLevel(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

export function pcSettingsInput(input: unknown): PcSettingsInput {
  if (!input || typeof input !== "object" || Array.isArray(input) || !Object.hasOwn(input, "action")
    || Object.keys(input).some((key) => key !== "action" && key !== "level")) {
    throw new Error("Malformed PC settings input.");
  }
  const { action, level } = input as Record<string, unknown>;
  if (!PC_SETTINGS_ACTIONS.includes(action as PcSettingsAction)) throw new Error("Malformed PC settings action.");
  if (action === "brightness_set") {
    if (!isBrightnessLevel(level)) throw new Error("Brightness must be a whole percentage from 0 to 100.");
    return { action, level };
  }
  if (level !== undefined && level !== null) throw new Error("Only brightness_set accepts a level.");
  return { action: action as Exclude<PcSettingsAction, "brightness_set"> };
}

// Relative adjustments are ten percentage points, clamped at 0 and 100.
// Read back the reported level because monitor hardware may round.
function brightnessScript(input: PcSettingsInput): string {
  const target = input.action === "brightness_set" ? String(input.level)
    : input.action === "brightness_up" ? "[Math]::Min(100, $current + 10)" : "[Math]::Max(0, $current - 10)";
  return String.raw`
$ErrorActionPreference = 'Stop'
try {
    $methods = @(Get-WmiObject -Namespace root\wmi -Class WmiMonitorBrightnessMethods -Filter 'Active = TRUE')
    $monitors = @(Get-WmiObject -Namespace root\wmi -Class WmiMonitorBrightness -Filter 'Active = TRUE')
} catch [System.Management.ManagementException] {
    if ($_.Exception.ErrorCode -in @('NotSupported', 'InvalidClass', 'InvalidNamespace')) {
        Write-Output 'unsupported'; return
    }
    throw
}
if (-not $methods.Count -or -not $monitors.Count) { Write-Output 'unsupported'; return }
foreach ($method in $methods) {
    $monitor = $monitors | Where-Object { $_.InstanceName -eq $method.InstanceName } | Select-Object -First 1
    if ($null -eq $monitor -or $null -eq $monitor.CurrentBrightness) { throw 'Brightness is unavailable.' }
    $current = [int]$monitor.CurrentBrightness
    $target = ${target}
    $result = $method.WmiSetBrightness(0, [byte]$target)
    if ($null -eq $result.ReturnValue -or $result.ReturnValue -ne 0) { throw 'Brightness change failed.' }
}
$readback = @(Get-WmiObject -Namespace root\wmi -Class WmiMonitorBrightness -Filter 'Active = TRUE')
$levels = @(foreach ($method in $methods) {
    $monitor = $readback | Where-Object { $_.InstanceName -eq $method.InstanceName } | Select-Object -First 1
    if ($null -eq $monitor -or $null -eq $monitor.CurrentBrightness) { throw 'Brightness readback failed.' }
    [int]$monitor.CurrentBrightness
})
ConvertTo-Json -InputObject $levels -Compress
`;
}

const NATIVE_SOURCE = String.raw`
using System;
using System.Runtime.InteropServices;

public static class BakshiPcSettingsNative {
    [DllImport("user32.dll")]
    public static extern bool LockWorkStation();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, UIntPtr wParam,
        string lParam, uint flags, uint timeout, out UIntPtr result);

    public static void NotifyThemeChanged() {
        UIntPtr result;
        SendMessageTimeout(new IntPtr(0xffff), 0x001a, UIntPtr.Zero, "ImmersiveColorSet", 2, 100, out result);
    }
}`;

const NATIVE_PREAMBLE = `
$ErrorActionPreference = 'Stop'
if (-not ('BakshiPcSettingsNative' -as [type])) {
Add-Type -TypeDefinition @'
${NATIVE_SOURCE}
'@
}
`;

function themeScript(light: boolean): string {
  return NATIVE_PREAMBLE + String.raw`
$path = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
$value = ${light ? 1 : 0}
foreach ($name in @('AppsUseLightTheme', 'SystemUsesLightTheme')) {
    New-ItemProperty -Path $path -Name $name -PropertyType DWord -Value $value -Force | Out-Null
}
$settings = Get-ItemProperty -Path $path
if ($settings.AppsUseLightTheme -ne $value -or $settings.SystemUsesLightTheme -ne $value) { throw 'Theme readback failed.' }
[BakshiPcSettingsNative]::NotifyThemeChanged()
Write-Output 'confirmed'
`;
}

// Use the fixed Windows Settings controls for notification state. Only the exact
// Settings process and unambiguous controls can be acted on.
function focusScript(enabled: boolean): string {
  return String.raw`
$ErrorActionPreference = 'Stop'
$enable = ${enabled ? "$true" : "$false"}
$build = [int](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').CurrentBuildNumber
$modern = $build -ge 22621 # Windows 11 22H2 introduced Do not disturb
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$element = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]
$toggle = [System.Windows.Automation.TogglePattern]
$selection = [System.Windows.Automation.SelectionItemPattern]
$radio = [System.Windows.Automation.ControlType]::RadioButton
$session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
function Find-Controls($root, $name) {
    $condition = New-Object System.Windows.Automation.PropertyCondition($element::NameProperty, $name)
    $root.FindAll($scope::Descendants, $condition)
}
if ($modern) { Start-Process 'ms-settings:notifications' } else { Start-Process 'ms-settings:quiethours' }
$deadline = [DateTime]::UtcNow.AddSeconds(4)
do {
    $settingsExe = Join-Path $env:SystemRoot 'ImmersiveControlPanel\SystemSettings.exe'
    $processes = @(Get-Process -Name SystemSettings -ErrorAction SilentlyContinue | Where-Object {
        $_.SessionId -eq $session -and $_.Path -eq $settingsExe
    })
    foreach ($process in $processes) {
        $condition = New-Object System.Windows.Automation.PropertyCondition($element::ProcessIdProperty, $process.Id)
        $windows = $element::RootElement.FindAll($scope::Children, [System.Windows.Automation.Condition]::TrueCondition)
        foreach ($window in $windows) {
            # The Settings UI can be hosted inside ApplicationFrameHost.
            $root = $null
            if ($window.Current.ProcessId -eq $process.Id) { $root = $window }
            elseif ($window.Current.ClassName -eq 'ApplicationFrameWindow') { $root = $window.FindFirst($scope::Descendants, $condition) }
            if ($null -eq $root) { continue }
            if ($modern) {
                $controls = @(Find-Controls $root 'Do not disturb' | Where-Object {
                    $_.Current.ProcessId -eq $process.Id -and $_.Current.IsEnabled -and
                    $_.GetSupportedPatterns().Id -contains $toggle::Pattern.Id
                })
                if ($controls.Count -ne 1) { continue }
                $pattern = $controls[0].GetCurrentPattern($toggle::Pattern)
                $desired = if ($enable) { 'On' } else { 'Off' }
                $before = [string]$pattern.Current.ToggleState
                if ($before -notin @('On', 'Off')) { throw 'Unknown Do not disturb state.' }
                if ($before -ne $desired) { $pattern.Toggle() }
                for ($i = 0; $i -lt 10; $i++) {
                    if ([string]$pattern.Current.ToggleState -eq $desired) { Write-Output 'confirmed'; return }
                    Start-Sleep -Milliseconds 100
                }
                throw 'Do not disturb readback failed.'
            }
            $off = @(Find-Controls $root 'Off' | Where-Object { $_.Current.ProcessId -eq $process.Id -and $_.Current.ControlType -eq $radio })
            $on = @(Find-Controls $root 'Priority only' | Where-Object { $_.Current.ProcessId -eq $process.Id -and $_.Current.ControlType -eq $radio })
            $alarms = @(Find-Controls $root 'Alarms only' | Where-Object { $_.Current.ProcessId -eq $process.Id -and $_.Current.ControlType -eq $radio })
            if ($off.Count -ne 1 -or $on.Count -ne 1 -or $alarms.Count -ne 1) { continue }
            if ($enable -and $alarms[0].GetCurrentPattern($selection::Pattern).Current.IsSelected) { Write-Output 'confirmed'; return }
            $control = if ($enable) { $on[0] } else { $off[0] }
            if (-not $control.Current.IsEnabled) { throw 'Focus assist is unavailable.' }
            $pattern = $control.GetCurrentPattern($selection::Pattern)
            if (-not $pattern.Current.IsSelected) { $pattern.Select() }
            for ($i = 0; $i -lt 10; $i++) {
                if ($pattern.Current.IsSelected) { Write-Output 'confirmed'; return }
                Start-Sleep -Milliseconds 100
            }
            throw 'Focus assist readback failed.'
        }
    }
    Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)
Write-Output 'unavailable'
`;
}

const BATTERY_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$levels = @(Get-CimInstance -ClassName Win32_Battery | ForEach-Object {
    if ($null -eq $_.EstimatedChargeRemaining) { throw 'Battery level unavailable.' }
    $_.EstimatedChargeRemaining
})
ConvertTo-Json -InputObject $levels -Compress
`;

const DISK_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$drives = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady } | ForEach-Object {
    @{ drive = $_.Name.TrimEnd('\'); free = $_.AvailableFreeSpace; total = $_.TotalSize }
})
ConvertTo-Json -InputObject $drives -Compress
`;

const LOCK_SCRIPT = NATIVE_PREAMBLE + `
if (-not [BakshiPcSettingsNative]::LockWorkStation()) { throw 'Lock request failed.' }
Write-Output 'requested'
`;


function radioScript(action: RadioAction): string {
  const kind = action.startsWith("wifi") ? "WiFi" : "Bluetooth";
  const state = action.endsWith("_on") ? "On" : "Off";
  return String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$radioType = [Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType=WindowsRuntime]
$accessType = [Windows.Devices.Radios.RadioAccessStatus, Windows.System.Devices, ContentType=WindowsRuntime]
$stateType = [Windows.Devices.Radios.RadioState, Windows.System.Devices, ContentType=WindowsRuntime]
$listType = [System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1'
} | Select-Object -First 1
function Await-Operation($operation, $resultType) {
    $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
    if (-not $task.Wait(3000)) { throw 'Radio operation timed out.' }
    $task.Result
}
$radios = @(Await-Operation ($radioType::GetRadiosAsync()) $listType | Where-Object { [string]$_.Kind -eq '${kind}' })
if (-not $radios.Count) { Write-Output 'unavailable'; return }
if (@($radios | Where-Object { [string]$_.State -notin @('On', 'Off') }).Count) { Write-Output 'unavailable'; return }
$access = Await-Operation ($radioType::RequestAccessAsync()) $accessType
if ([string]$access -ne 'Allowed') { Write-Output 'denied'; return }
$desired = $stateType::${state}
foreach ($radio in $radios) {
    if ($radio.State -eq $desired) { continue }
    $result = Await-Operation ($radio.SetStateAsync($desired)) $accessType
    if ([string]$result -ne 'Allowed') { Write-Output 'denied'; return }
}
for ($i = 0; $i -lt 20; $i++) {
    if (-not @($radios | Where-Object { $_.State -ne $desired }).Count) { Write-Output 'confirmed'; return }
    Start-Sleep -Milliseconds 100
}
throw 'Radio state readback failed.'
`;
}

// The native window stays above other windows and starts timing only when shown.
// Stop, Escape or closing the window returns Cancel; only the timer returns OK.
function countdownScript(action: PowerAction): string {
  return String.raw`
$ErrorActionPreference = 'Stop'
if (-not [Environment]::UserInteractive) { throw 'No interactive desktop for the countdown.' }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Bakshi - ${POWER_LABELS[action]}'
$form.ClientSize = New-Object System.Drawing.Size(440, 130)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.TopMost = $true
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$label = New-Object System.Windows.Forms.Label
$label.AutoSize = $true
$label.Location = New-Object System.Drawing.Point(20, 20)
$label.Text = '${POWER_LABELS[action]} in 10 seconds.'
$form.Controls.Add($label)
$stop = New-Object System.Windows.Forms.Button
$stop.Text = 'Stop'
$stop.Location = New-Object System.Drawing.Point(170, 65)
$stop.Size = New-Object System.Drawing.Size(100, 40)
$stop.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
$form.Controls.Add($stop)
$form.CancelButton = $stop
$clock = New-Object System.Diagnostics.Stopwatch
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$form.Add_Shown({ $clock.Start(); $timer.Start() })
$timer.Add_Tick({
    $remaining = [Math]::Ceiling(10 - $clock.Elapsed.TotalSeconds)
    if ($remaining -le 0) {
        $timer.Stop()
        $form.DialogResult = [System.Windows.Forms.DialogResult]::OK
    } else {
        $label.Text = '${POWER_LABELS[action]} in ' + $remaining + ' seconds.'
    }
})
try {
    $result = $form.ShowDialog()
    if ($result -eq [System.Windows.Forms.DialogResult]::OK -and $clock.Elapsed.TotalSeconds -ge 10) {
        Write-Output 'elapsed'
    } else { Write-Output 'cancelled' }
} finally {
    $timer.Dispose()
    $form.Dispose()
}
`;
}

function powerScript(action: PowerAction): string {
  if (action === "sleep") return String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
if (-not [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)) { throw 'Sleep request failed.' }
Write-Output 'requested'
`;
  return String.raw`
$ErrorActionPreference = 'Stop'
& (Join-Path $env:SystemRoot 'System32\shutdown.exe') ${action === "restart" ? "/r" : "/s"} /t 0
if ($LASTEXITCODE -ne 0) { throw 'Power request failed.' }
Write-Output 'requested'
`;
}

function parseLevels(stdout: string): number[] {
  const levels: unknown = JSON.parse(stdout);
  if (!Array.isArray(levels) || !levels.every(isBrightnessLevel)) throw new Error("Invalid percentage response.");
  return levels;
}

function parseDiskSpace(stdout: string): string {
  const drives: unknown = JSON.parse(stdout);
  if (!Array.isArray(drives)) throw new Error("Invalid disk response.");
  if (!drives.length) return "Windows found no ready fixed drives.";
  const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1) + " GiB";
  const lines = drives.map((drive: unknown) => {
    if (!drive || typeof drive !== "object") throw new Error("Invalid disk response.");
    const { drive: name, free, total } = drive as Record<string, unknown>;
    if (typeof name !== "string" || !/^[A-Z]:$/i.test(name) || typeof free !== "number" || typeof total !== "number"
      || !Number.isSafeInteger(free) || !Number.isSafeInteger(total) || free < 0 || total <= 0 || free > total) {
      throw new Error("Invalid disk response.");
    }
    return `${name.toUpperCase()} has ${gib(free)} free of ${gib(total)}`;
  });
  return lines.join(". ") + ".";
}

type SettingsRunner = (script: string, timeoutMs?: number) => Promise<string>;

async function runSettingsScript(script: string, timeoutMs?: number): Promise<string> {
  if (process.platform !== "win32") throw new Error("PC settings require Windows.");
  // Risky requests have bounded lifetimes and must not wait in the warm queue.
  // The countdown also needs its own interactive STA process.
  if (timeoutMs !== undefined) {
    const { stdout } = await promisify(execFile)("powershell.exe",
      ["-NoProfile", "-NonInteractive", "-STA", "-Command", script],
      { timeout: timeoutMs, windowsHide: true });
    return stdout;
  }
  const { stdout } = await warmPowerShellRunner("powershell.exe", ["-Command", script], { timeout: 8_000 });
  return stdout;
}

const FAILURE_REPLIES: Record<PcSettingsAction, string> = {
  brightness_up: "I couldn't confirm the brightness change.",
  brightness_down: "I couldn't confirm the brightness change.",
  brightness_set: "I couldn't confirm the brightness change.",
  dark_mode: "I couldn't confirm the Windows dark mode setting.",
  light_mode: "I couldn't confirm the Windows light mode setting.",
  focus_on: "I couldn't confirm Do not disturb is on.",
  focus_off: "I couldn't confirm Do not disturb is off.",
  battery: "I couldn't read the Windows battery level.",
  disk_space: "I couldn't read the Windows disk space.",
  lock: "I couldn't request a Windows lock.",
  wifi_on: "I couldn't confirm Wi-Fi is on.",
  wifi_off: "I couldn't confirm Wi-Fi is off.",
  bluetooth_on: "I couldn't confirm Bluetooth is on.",
  bluetooth_off: "I couldn't confirm Bluetooth is off.",
  sleep: "I couldn't confirm the Windows sleep request.",
  restart: "I couldn't confirm the Windows restart request.",
  shutdown: "I couldn't confirm the Windows shutdown request.",
};

/** Low-risk settings execute locally; risky settings can run only through the registered approval tools. */
function approvedSettingsAction(value: unknown, power: boolean): RadioAction | PowerAction {
  const { action } = pcSettingsInput(value);
  if (power ? isPowerAction(action) : isRadioAction(action)) return action as RadioAction | PowerAction;
  throw new Error("PC settings action does not match the approval tool.");
}

export function createPcSettingsTool(run: SettingsRunner = runSettingsScript, logger: Logger = new ConsoleLogger()) {
  let riskyActionRunning = false;
  async function executeApproved(action: RadioAction | PowerAction, requestId: string): Promise<{ succeeded: boolean; reply: string }> {
    if (riskyActionRunning) return { succeeded: false, reply: "Another approved PC settings action is already running." };
    riskyActionRunning = true;
    let succeeded = false;
    try {
      if (isPowerAction(action)) {
        const countdown = (await run(countdownScript(action), 20_000)).trim();
        if (countdown === "cancelled") throw new DOMException("Power action cancelled.", "AbortError");
        if (countdown !== "elapsed") throw new Error("Countdown did not finish.");
        if ((await run(powerScript(action), 8_000)).trim() !== "requested") throw new Error("Power request was not confirmed.");
        succeeded = true;
        return { succeeded, reply: `Windows accepted the request to ${POWER_LABELS[action].toLowerCase()}.` };
      }
      const output = (await run(radioScript(action), 20_000)).trim();
      const radio = action.startsWith("wifi") ? "Wi-Fi" : "Bluetooth";
      if (output === "unavailable") return { succeeded, reply: `${radio} radio control is unavailable in Windows.` };
      if (output === "denied") return { succeeded, reply: `Windows refused the ${radio} change. I couldn't confirm the requested state.` };
      if (output !== "confirmed") throw new Error("Radio state was not confirmed.");
      succeeded = true;
      return { succeeded, reply: `${radio} is ${action.endsWith("_on") ? "on" : "off"}.` };
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      return { succeeded, reply: FAILURE_REPLIES[action] };
    } finally {
      riskyActionRunning = false;
      logger.log(succeeded ? "info" : "warn", "pc_settings.action", { requestId, action, succeeded });
    }
  }
  return {
    name: "pc_settings" as const,
    register(registry: ToolRegistry): void {
      registry.register({
        name: "pc_settings.radio",
        description: "Change a Windows radio. This may disconnect Bakshi or nearby devices.",
        risk: "reversible_write",
        permissionScope: "pc_settings.radio",
        approvalSummary: (value) => RADIO_LABELS[approvedSettingsAction(value, false) as RadioAction],
        timeoutMs: 30_000,
        execute: (value, context) => executeApproved(approvedSettingsAction(value, false), context.requestId),
      });
      registry.register({
        name: "pc_settings.power",
        description: "Change the PC power state after a visible 10-second countdown. Click Stop to cancel.",
        risk: "consequential_write",
        permissionScope: "pc_settings.power",
        approvalSummary: (value) => POWER_LABELS[approvedSettingsAction(value, true) as PowerAction],
        timeoutMs: 40_000,
        execute: (value, context) => executeApproved(approvedSettingsAction(value, true), context.requestId),
      });
    },
    async execute(value: unknown, requestId: string): Promise<string> {
      const input = pcSettingsInput(value);
      const { action } = input;
      if (isRiskyPcSettingsAction(action)) throw new Error("PC settings action requires approval.");
      let succeeded = false;
      try {
        switch (action) {
          case "brightness_up":
          case "brightness_down":
          case "brightness_set": {
            const output = (await run(brightnessScript(input))).trim();
            if (output === "unsupported") return "This screen doesn't support Windows brightness control.";
            const levels = parseLevels(output);
            if (!levels.length) throw new Error("Missing brightness levels.");
            succeeded = true;
            return `Screen brightness now ${levels.map((level) => `${level}%`).join(", ")}.`;
          }
          case "dark_mode":
          case "light_mode":
            if ((await run(themeScript(action === "light_mode"))).trim() !== "confirmed") break;
            succeeded = true;
            return `Windows ${action === "dark_mode" ? "dark" : "light"} mode is set.`;
          case "focus_on":
          case "focus_off": {
            const output = (await run(focusScript(action === "focus_on"))).trim();
            if (output === "unavailable") return "I couldn't find the Do not disturb or Focus assist control in Windows Settings.";
            if (output !== "confirmed") break;
            succeeded = true;
            return `Windows Do not disturb is ${action === "focus_on" ? "on" : "off"}.`;
          }
          case "battery": {
            const levels = parseLevels(await run(BATTERY_SCRIPT));
            succeeded = true;
            if (!levels.length) return "Windows reports no battery.";
            return `Battery ${levels.length === 1 ? "level" : "levels"}: ${levels.map((level) => `${level}%`).join(", ")}.`;
          }
          case "disk_space": {
            const reply = parseDiskSpace(await run(DISK_SCRIPT));
            succeeded = true;
            return reply;
          }
          case "lock":
            if ((await run(LOCK_SCRIPT)).trim() !== "requested") break;
            succeeded = true;
            return "Windows accepted the workstation lock request.";
        }
        return FAILURE_REPLIES[action];
      } catch {
        return FAILURE_REPLIES[action];
      } finally {
        logger.log(succeeded ? "info" : "warn", "pc_settings.action", {
          requestId, action, succeeded, ...(input.action === "brightness_set" ? { level: input.level } : {}),
        });
      }
    },
  };
}
