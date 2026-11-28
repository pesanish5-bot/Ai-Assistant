import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PermissionChallenge } from "./permissions.ts";

const execFileAsync = promisify(execFile);

export function formatNativeWriteApproval(challenge: PermissionChallenge): string | null {
  const summary = challenge.approvalSummary?.trim();
  // A generic tool description is not sufficient to approve a write.
  if (!summary || summary.length > 700 || /[\u0000-\u001f]/u.test(summary)) return null;
  return [
    "Ultron wants to do this, once:",
    "",
    summary,
    "",
    "Yes = allow it once.   No = cancel.",
    "(This box is the real approval; the card in the Ultron window only shows what will happen.)",
    "",
    `Tool: ${challenge.toolName} · Risk: ${challenge.risk}`,
  ].join("\n");
}

/**
 * A Yes/No MessageBox owned by an invisible topmost form, so it opens above the
 * Ultron window instead of behind it; No is the default button.
 */
export function nativeApprovalScript(body: string, title: string): string {
  const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
  return [
    "Add-Type -AssemblyName System.Windows.Forms;",
    "$owner = New-Object System.Windows.Forms.Form;",
    "$owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.Opacity = 0;",
    "$owner.StartPosition = 'CenterScreen'; $owner.Show(); $owner.Activate();",
    `$result = [System.Windows.Forms.MessageBox]::Show($owner, ${quote(body)}, ${quote(title)}, 'YesNo', 'Warning', 'Button2');`,
    "$owner.Close();",
    "if ($result -eq 'Yes') { exit 0 } else { exit 1 }",
  ].join(" ");
}

/**
 * Shows a Windows MessageBox owned by the Next process (which holds the launcher
 * event token). Browser loopback clicks are not a trusted write channel.
 */
export async function promptNativeWriteApproval(challenge: PermissionChallenge): Promise<boolean> {
  if (process.platform !== "win32") return false;

  const title = "Ultron approval";
  const body = formatNativeWriteApproval(challenge);
  if (!body) return false;
  const script = nativeApprovalScript(body, title);

  try {
    await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
      { windowsHide: false, timeout: 5 * 60 * 1000 },
    );
    return true;
  } catch (error) {
    const code = (error as { code?: number | string }).code;
    if (code === 1) return false;
    return false;
  }
}
