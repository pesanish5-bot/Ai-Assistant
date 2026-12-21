import { ConsoleLogger, type Logger } from "../observability.ts";
import { warmPowerShellRunner } from "./windowsHelper.ts";

// Windows virtual-key codes. The helper never accepts arbitrary keys or scripts.
const MEDIA_KEYS = {
  play_pause: 0xB3,
  next: 0xB0,
  previous: 0xB1,
  volume_up: 0xAF,
  volume_down: 0xAE,
  mute: 0xAD,
} as const;

export type PcMediaAction = keyof typeof MEDIA_KEYS | "now_playing";
export const PC_MEDIA_ACTIONS = Object.freeze([...Object.keys(MEDIA_KEYS), "now_playing"]);

export function pcMediaAction(value: unknown): PcMediaAction {
  if (typeof value !== "string" || !PC_MEDIA_ACTIONS.includes(value)) throw new Error("Malformed PC media action.");
  return value as PcMediaAction;
}

// Add-Type uses Windows' own .NET Framework compiler. The shared warm helper
// retains the compiled type between requests, with no executable download.
const KEY_SOURCE = String.raw`
using System;
using System.Runtime.InteropServices;

public static class BakshiMediaKeys {
    [DllImport("user32.dll")]
    private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

    public static void Press(byte key) {
        if (key != 0xB3 && key != 0xB0 && key != 0xB1 && key != 0xAF && key != 0xAE && key != 0xAD)
            throw new ArgumentException("Invalid media key.");
        keybd_event(key, 0, 1, UIntPtr.Zero);
        keybd_event(key, 0, 3, UIntPtr.Zero); // extended key + key up
    }
}`;

function keyScript(key: number): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    "if (-not ('BakshiMediaKeys' -as [type])) {",
    "Add-Type -TypeDefinition @'",
    KEY_SOURCE,
    "'@",
    "}",
    `[BakshiMediaKeys]::Press(${key})`,
    "Write-Output 'sent'",
  ].join("\n");
}

// Windows PowerShell 5.1 projects WinRT types but needs AsTask to await them.
// Return only the current session's title and artist, or null for no session.
const NOW_PLAYING_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$propertiesType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1'
} | Select-Object -First 1
function Await-Operation($operation, $resultType) {
    $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
    if (-not $task.Wait(3000)) { throw 'Media session request timed out.' }
    $task.Result
}
$manager = Await-Operation ($managerType::RequestAsync()) $managerType
$session = $manager.GetCurrentSession()
if ($null -eq $session) { Write-Output 'null'; return }
$properties = Await-Operation ($session.TryGetMediaPropertiesAsync()) $propertiesType
if ($null -eq $properties) { throw 'Media properties unavailable.' }
@{ title = [string]$properties.Title; artist = [string]$properties.Artist } | ConvertTo-Json -Compress
`;

export interface NowPlaying {
  title: string;
  artist: string;
}

export function parseNowPlaying(stdout: string): NowPlaying | null {
  const value: unknown = JSON.parse(stdout);
  if (value === null) return null;
  if (!value || typeof value !== "object" || !("title" in value) || !("artist" in value)
    || typeof value.title !== "string" || typeof value.artist !== "string") {
    throw new Error("Invalid current media session response.");
  }
  const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300);
  return { title: clean(value.title), artist: clean(value.artist) };
}

type MediaRunner = (script: string) => Promise<string>;

async function runMediaScript(script: string): Promise<string> {
  if (process.platform !== "win32") throw new Error("PC media controls require Windows.");
  const { stdout } = await warmPowerShellRunner("powershell.exe", ["-Command", script], { timeout: 8_000 });
  return stdout;
}

const KEY_REPLIES: Record<keyof typeof MEDIA_KEYS, string> = {
  play_pause: "Sent the play/pause key.",
  next: "Sent the next track key.",
  previous: "Sent the previous track key.",
  volume_up: "Sent the volume up key.",
  volume_down: "Sent the volume down key.",
  mute: "Sent the mute toggle key.",
};

/** This local tool has no approval flow. Only the seven fixed actions are accepted. */
export function createPcMediaTool(run: MediaRunner = runMediaScript, logger: Logger = new ConsoleLogger()) {
  return {
    name: "pc_media" as const,
    async execute(input: unknown, requestId: string): Promise<string> {
      if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 1 || !Object.hasOwn(input, "action") || !("action" in input)) {
        throw new Error("Malformed PC media input.");
      }
      const action = pcMediaAction(input.action);
      try {
        let reply: string;
        if (action === "now_playing") {
          const media = parseNowPlaying(await run(NOW_PLAYING_SCRIPT));
          const label = media && [media.title, media.artist].filter(Boolean).join(" — ");
          reply = media === null ? "Windows has no current media session."
            : label ? `Current media: ${label}.` : "The current media session has no title or artist.";
        } else {
          if ((await run(keyScript(MEDIA_KEYS[action]))).trim() !== "sent") throw new Error("No media key result.");
          // keybd_event has no return value; only claim dispatch of the key,
          // not a player's response or the resulting volume level.
          reply = KEY_REPLIES[action];
        }
        logger.log("info", "pc_media.action", { requestId, action, succeeded: true });
        return reply;
      } catch {
        logger.log("warn", "pc_media.action", { requestId, action, succeeded: false });
        return action === "now_playing" ? "I couldn't read the Windows media session." : "I couldn't send that Windows media key.";
      }
    },
  };
}
