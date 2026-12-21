import { ConsoleLogger, type Logger } from "../observability.ts";
import { warmPowerShellRunner } from "./windowsHelper.ts";

export const PC_SETTINGS_ACTIONS = Object.freeze([
  "brightness_up", "brightness_down", "brightness_set", "dark_mode", "light_mode",
  "focus_on", "focus_off", "battery", "disk_space", "lock",
] as const);
export type PcSettingsAction = typeof PC_SETTINGS_ACTIONS[number];
export type PcSettingsInput = { action: "brightness_set"; level: number }
  | { action: Exclude<PcSettingsAction, "brightness_set"> };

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

type SettingsRunner = (script: string) => Promise<string>;

async function runSettingsScript(script: string): Promise<string> {
  if (process.platform !== "win32") throw new Error("PC settings require Windows.");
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
};

/** The fixed settings actions are local and approval-free. No raw script or target is accepted. */
export function createPcSettingsTool(run: SettingsRunner = runSettingsScript, logger: Logger = new ConsoleLogger()) {
  return {
    name: "pc_settings" as const,
    async execute(value: unknown, requestId: string): Promise<string> {
      const input = pcSettingsInput(value);
      const { action } = input;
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
