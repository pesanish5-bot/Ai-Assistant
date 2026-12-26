import { spawn } from "node:child_process";
import { loadConfig } from "../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PICK_FOLDER = `
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen' }
$owner.Show(); $owner.Activate()
$dialog = New-Object Windows.Forms.FolderBrowserDialog -Property @{ Description = 'Choose the folder with your course files'; ShowNewFolderButton = $false }
if ($dialog.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($dialog.SelectedPath) }
$owner.Close()
`;
let picking = false;

function view() {
  const { studyFiles, studyPapers, studyPlan } = getBakshiRuntime();
  return { ...studyFiles.view(), made: studyPapers.view(), plan: studyPlan.started ? studyPlan.view() : null, calendar: studyPlan.calendar() };
}

/** The normal Windows folder window, on this PC. Empty when the owner cancels. */
async function pickFolder(): Promise<string> {
  const child = spawn("powershell.exe", ["-NoProfile", "-STA", "-EncodedCommand", Buffer.from(PICK_FOLDER, "utf16le").toString("base64")],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"], timeout: 5 * 60_000 });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (part: string) => { output += part; });
  await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
  return output.trim();
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  return hudSettingsResponse(view());
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  if (!(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return hudSettingsResponse({ error: "Change course files from the Bakshi HUD or an authorized device." }, 401);
  }
  const input = await readHudSettingsJson(request, 512) as Record<string, unknown> | null;
  const files = getBakshiRuntime().studyFiles;
  if (input?.action === "remove" && typeof input.id === "string") {
    return await files.remove(input.id) ? hudSettingsResponse(view()) : hudSettingsResponse({ error: "That is not in the list." }, 404);
  }
  if (input?.action === "delete-pdf" && typeof input.id === "string") {
    return getBakshiRuntime().studyPapers.remove(input.id) ? hudSettingsResponse(view()) : hudSettingsResponse({ error: "That PDF is not here any more." }, 404);
  }
  if (input?.action === "stop-pdf") {
    getBakshiRuntime().studyPapers.stop();
    return hudSettingsResponse(view());
  }
  if (input?.action === "forget-plan") {
    getBakshiRuntime().studyPlan.forget();
    return hudSettingsResponse(view());
  }
  if (input?.action === "folder") {
    // The path only ever comes from the Windows folder window, never from the request.
    if (auth.remote) return hudSettingsResponse({ error: "Choose a folder on the PC itself. From here you can add files." }, 403);
    if (picking) return hudSettingsResponse({ error: "The folder window is already open. Look behind this window." }, 409);
    picking = true;
    try {
      const folder = await pickFolder();
      if (folder) await files.addFolder(folder);
      return hudSettingsResponse(view());
    } catch (error) {
      return hudSettingsResponse({ error: error instanceof Error && !("code" in error) ? error.message : "The folder could not be added." }, 400);
    } finally { picking = false; }
  }
  return hudSettingsResponse({ error: "Expected a course file action." }, 400);
}
