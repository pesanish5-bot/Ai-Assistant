<#
Creates (or with -Remove deletes) an "Ultron" shortcut on the current user's
desktop that runs scripts\open-ultron.ps1 from the release copy. Nothing is
added to Windows startup; that stays a separate, explicit choice.

  powershell -File scripts\install-shortcut.ps1
  powershell -File scripts\install-shortcut.ps1 -Root F:\ultron\Ultron-Release
  powershell -File scripts\install-shortcut.ps1 -Remove
#>
param(
    [string]$Root = '',
    [string]$Desktop = '',
    [switch]$Remove
)

function Install-UltronShortcut {
    param(
        [string]$Root = '',
        [string]$Desktop = '',
        [switch]$Remove
    )
    $ErrorActionPreference = 'Stop'
    $repoRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot)).TrimEnd('\', '/')
    if (-not $Root) {
        $release = Join-Path (Split-Path -Parent $repoRoot) 'Ultron-Release'
        $Root = if (Test-Path -LiteralPath (Join-Path $release 'scripts\open-ultron.ps1')) { $release } else { $repoRoot }
    }
    $Root = [System.IO.Path]::GetFullPath($Root).TrimEnd('\', '/')
    if (-not $Desktop) { $Desktop = [Environment]::GetFolderPath('Desktop') }
    $shortcutPath = Join-Path $Desktop 'Ultron.lnk'

    if ($Remove) {
        if (Test-Path -LiteralPath $shortcutPath) { Remove-Item -LiteralPath $shortcutPath -Force; Write-Host "Removed $shortcutPath" }
        else { Write-Host 'No Ultron shortcut to remove.' }
        return $shortcutPath
    }

    $openScript = Join-Path $Root 'scripts\open-ultron.ps1'
    if (-not (Test-Path -LiteralPath $openScript -PathType Leaf)) { throw "$openScript was not found." }
    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $powershell
    $shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$openScript`""
    $shortcut.WorkingDirectory = $Root
    $shortcut.Description = 'Start Ultron and open its window'
    $icon = Join-Path $Root 'public\ultron.ico'
    if (Test-Path -LiteralPath $icon -PathType Leaf) { $shortcut.IconLocation = "$icon,0" }
    $shortcut.Save()
    Write-Host "Created $shortcutPath -> $openScript"
    return $shortcutPath
}

if ($MyInvocation.InvocationName -ne '.') {
    Install-UltronShortcut @PSBoundParameters | Out-Null
}
