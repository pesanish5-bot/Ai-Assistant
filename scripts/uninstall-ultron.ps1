<# Stop this Ultron checkout and remove its verified launch entries. #>
. (Join-Path $PSScriptRoot 'install-autostart.ps1')

function Invoke-UltronUninstall {
    param(
        [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot),
        [string]$Desktop = [Environment]::GetFolderPath('Desktop'),
        [hashtable]$Hooks = @{}
    )
    $ErrorActionPreference = 'Stop'
    $root = [IO.Path]::GetFullPath($ProjectRoot).TrimEnd('\','/')
    $stop = Join-Path $root 'scripts\stop-ultron.ps1'
    if (-not (Test-Path -LiteralPath $stop -PathType Leaf)) { throw 'Ultron stop script is missing. Nothing was removed.' }
    # The existing launcher verifies ownership of the active process tree.
    # Do not remove the shortcut if stop fails or belongs to another checkout.
    if ($Hooks.ContainsKey('Stop')) { & $Hooks.Stop $stop }
    else { & $stop }

    $autostartHooks = if ($Hooks.ContainsKey('Autostart')) { $Hooks.Autostart } else { @{} }
    try { Set-UltronAutostart -ProjectRoot $root -Hooks $autostartHooks -Remove }
    catch { Write-Output 'Could not verify or remove the Ultron sign-in task. Check Windows Task Scheduler.' }

    if (-not $Desktop) {
        Write-Output 'Desktop folder unavailable; no shortcut was removed.'
        return
    }
    $shortcutPath = Join-Path ([IO.Path]::GetFullPath($Desktop)) 'Ultron.lnk'
    $item = Get-Item -LiteralPath $shortcutPath -Force -ErrorAction SilentlyContinue
    if (-not $item) {
        Write-Output 'No Ultron shortcut to remove.'
        return
    }
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Write-Output 'Unexpected Ultron.lnk item; left unchanged.'
        return
    }

    $target = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $open = Join-Path $root 'scripts\open-ultron.ps1'
    $arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $open + '"'
    try {
        # Read the exact installer fingerprint, without launching or saving the link.
        if ($Hooks.ContainsKey('Shortcut')) { $shortcut = & $Hooks.Shortcut $shortcutPath }
        else { $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath) }
        $matches = $shortcut.TargetPath -eq $target -and $shortcut.Arguments -eq $arguments -and
                   $shortcut.WorkingDirectory -eq $root -and $shortcut.Description -ceq 'Start Ultron and open its window'
    } catch { $matches = $false }
    if (-not $matches) {
        Write-Output 'Ultron.lnk does not match the installer shortcut for this checkout; left unchanged.'
        return
    }

    Remove-Item -LiteralPath $shortcutPath
    Write-Output "Removed $shortcutPath"
    Write-Output 'Kept Ultron data, models, settings, repository, and release files.'
}

if ($MyInvocation.InvocationName -ne '.') { Invoke-UltronUninstall }
