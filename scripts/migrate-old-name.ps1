<#
One-time move-over from the product's old name (Ultron) to Bakshi.

The owner runs it once, with Bakshi stopped:
  npm run bakshi:migrate              # do it
  npm run bakshi:migrate -- -Plan     # only show what it would do

It renames, it never deletes data:
- setting names in .env.local that start with ULTRON_ become BAKSHI_ (values
  are kept as they are and are never read out or printed);
- old folders get their new names, only when the new one does not exist yet:
  the .ultron data folder, %LOCALAPPDATA%\Ultron (voice login),
  %LOCALAPPDATA%\UltronTmux (Agent Room wall), ~\.cache\ultron-voice (models),
  and the daily copy's update stamps;
- the old desktop shortcut Ultron.lnk is removed once Bakshi.lnk exists.

This file is the one place in the code that still knows the old name; see
docs/RENAME-TO-BAKSHI.md.
#>
param(
    [switch]$Plan,
    [string]$ProjectRoot = '',
    [string]$LocalAppData = $env:LOCALAPPDATA,
    [string]$UserProfile = $env:USERPROFILE,
    [string]$DesktopDir = ''
)

$script:OldEnvPattern = '(?m)^(\s*(?:export\s+)?)ULTRON_(?=[A-Za-z0-9_]*\s*=)'

function Get-OldNameEnvKeyCount {
    param([Parameter(Mandatory = $true)][string]$EnvPath)
    if (-not (Test-Path -LiteralPath $EnvPath -PathType Leaf)) { return 0 }
    return ([regex]::Matches([IO.File]::ReadAllText($EnvPath), $script:OldEnvPattern)).Count
}

function Get-OldNameMoves {
    param(
        [Parameter(Mandatory = $true)][string]$ProjectRoot,
        [string]$LocalAppData = '',
        [string]$UserProfile = ''
    )
    # Folder or file, its new name, what it is, and whether Bakshi must not start without it.
    $candidates = @()
    $candidates += , @((Join-Path $ProjectRoot '.ultron'), (Join-Path $ProjectRoot '.bakshi'), 'data folder', $true)
    $release = Join-Path (Split-Path -Parent $ProjectRoot) 'Ultron-Release'
    foreach ($root in @($ProjectRoot, $release) | Select-Object -Unique) {
        $candidates += , @((Join-Path $root '.ultron-release.json'), (Join-Path $root '.bakshi-release.json'), 'daily copy version stamp', $false)
        $candidates += , @((Join-Path $root 'node_modules\.ultron-lock-hash'), (Join-Path $root 'node_modules\.bakshi-lock-hash'), 'daily copy package stamp', $false)
    }
    if ($LocalAppData) {
        $candidates += , @((Join-Path $LocalAppData 'Ultron'), (Join-Path $LocalAppData 'Bakshi'), 'voice login (speaker profile)', $true)
        $candidates += , @((Join-Path $LocalAppData 'UltronTmux'), (Join-Path $LocalAppData 'BakshiTmux'), 'Agent Room wall (tmux)', $false)
    }
    if ($UserProfile) {
        $candidates += , @((Join-Path $UserProfile '.cache\ultron-voice'), (Join-Path $UserProfile '.cache\bakshi-voice'), 'voice model cache', $false)
    }
    foreach ($item in $candidates) {
        if (Test-Path -LiteralPath $item[0]) {
            [pscustomobject]@{ From = $item[0]; To = $item[1]; What = $item[2]; Blocking = $item[3] }
        }
    }
}

function Get-OldNameLeftovers {
    # What still uses the old name and would make Bakshi lose data or settings.
    param(
        [Parameter(Mandatory = $true)][string]$ProjectRoot,
        [string]$LocalAppData = $env:LOCALAPPDATA,
        [string]$UserProfile = $env:USERPROFILE
    )
    $found = @()
    $keys = Get-OldNameEnvKeyCount -EnvPath (Join-Path $ProjectRoot '.env.local')
    if ($keys -gt 0) { $found += "$keys setting name(s) in .env.local" }
    foreach ($move in Get-OldNameMoves -ProjectRoot $ProjectRoot -LocalAppData $LocalAppData -UserProfile $UserProfile) {
        if ($move.Blocking -and -not (Test-Path -LiteralPath $move.To)) { $found += "$($move.What) at $($move.From)" }
    }
    return $found
}

function Assert-NoOldNameLeftovers {
    param(
        [Parameter(Mandatory = $true)][string]$ProjectRoot,
        [string]$LocalAppData = $env:LOCALAPPDATA,
        [string]$UserProfile = $env:USERPROFILE
    )
    $found = @(Get-OldNameLeftovers -ProjectRoot $ProjectRoot -LocalAppData $LocalAppData -UserProfile $UserProfile)
    if ($found.Count) {
        throw ("Bakshi found settings saved under its old name: " + ($found -join '; ') +
            ". Run this once, then start again: npm run bakshi:migrate")
    }
}

function Rename-OldNameEnvKeys {
    param([Parameter(Mandatory = $true)][string]$EnvPath)
    $bytes = [IO.File]::ReadAllBytes($EnvPath)
    $hasBom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
    $text = [IO.File]::ReadAllText($EnvPath)
    $updated = [regex]::Replace($text, $script:OldEnvPattern, '${1}BAKSHI_')
    [IO.File]::WriteAllText($EnvPath, $updated, [Text.UTF8Encoding]::new($hasBom))
}

function Invoke-OldNameMigration {
    param(
        [switch]$Plan,
        [string]$ProjectRoot = '',
        [string]$LocalAppData = $env:LOCALAPPDATA,
        [string]$UserProfile = $env:USERPROFILE,
        [string]$DesktopDir = ''
    )
    $ErrorActionPreference = 'Stop'
    if (-not $ProjectRoot) { $ProjectRoot = Split-Path -Parent $PSScriptRoot }
    $ProjectRoot = [IO.Path]::GetFullPath($ProjectRoot).TrimEnd('\', '/')
    if (-not $DesktopDir) { $DesktopDir = [Environment]::GetFolderPath('Desktop') }
    $verb = if ($Plan) { 'Would rename' } else { 'Renamed' }
    $problems = 0
    $changes = 0

    $envPath = Join-Path $ProjectRoot '.env.local'
    $keys = Get-OldNameEnvKeyCount -EnvPath $envPath
    if ($keys -gt 0) {
        if (-not $Plan) { Rename-OldNameEnvKeys -EnvPath $envPath }
        Write-Host "$verb $keys setting name(s) in .env.local to BAKSHI_ (values unchanged, not shown)."
        $changes++
    }

    foreach ($move in Get-OldNameMoves -ProjectRoot $ProjectRoot -LocalAppData $LocalAppData -UserProfile $UserProfile) {
        if (Test-Path -LiteralPath $move.To) {
            Write-Host "Skipped $($move.What): both $($move.From) and $($move.To) exist. Keep the one you want and delete the other by hand."
            $problems++
            continue
        }
        if (-not $Plan) {
            try { Move-Item -LiteralPath $move.From -Destination $move.To -ErrorAction Stop }
            catch {
                Write-Host "Could not rename $($move.What) ($($move.From)): $($_.Exception.Message) Stop Bakshi and the old app, then run this again."
                $problems++
                continue
            }
        }
        Write-Host "$verb $($move.What): $($move.From) -> $($move.To)"
        $changes++
    }

    $oldShortcut = Join-Path $DesktopDir 'Ultron.lnk'
    if ($DesktopDir -and (Test-Path -LiteralPath $oldShortcut -PathType Leaf)) {
        if (Test-Path -LiteralPath (Join-Path $DesktopDir 'Bakshi.lnk') -PathType Leaf) {
            if (-not $Plan) { Remove-Item -LiteralPath $oldShortcut -Force }
            Write-Host "$(if ($Plan) { 'Would remove' } else { 'Removed' }) the old desktop shortcut Ultron.lnk (Bakshi.lnk is there)."
            $changes++
        } else {
            Write-Host 'Old desktop shortcut Ultron.lnk found. After updating, run npm run bakshi:shortcut, then run this again to remove the old one.'
        }
    }

    if (-not $changes -and -not $problems) { Write-Host 'Nothing left under the old name. All done.' }
    elseif (-not $problems -and -not $Plan) { Write-Host 'Done. Bakshi can start now.' }
    if ($problems) { $global:LASTEXITCODE = 1 } else { $global:LASTEXITCODE = 0 }
}

if ($MyInvocation.InvocationName -ne '.') {
    Invoke-OldNameMigration -Plan:$Plan -ProjectRoot $ProjectRoot -LocalAppData $LocalAppData -UserProfile $UserProfile -DesktopDir $DesktopDir
    exit $LASTEXITCODE
}
