$ErrorActionPreference = 'Stop'

function Assert-MigrateTest {
    param(
        [Parameter(Mandatory = $true)][bool]$Condition,
        [Parameter(Mandatory = $true)][string]$Message
    )
    if (-not $Condition) { throw $Message }
}

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$script = Join-Path $repoRoot 'scripts\migrate-old-name.ps1'
$parseErrors = @()
[System.Management.Automation.Language.Parser]::ParseFile($script, [ref]$null, [ref]$parseErrors) | Out-Null
Assert-MigrateTest ($parseErrors.Count -eq 0) "migrate-old-name.ps1 has parser errors: $($parseErrors -join '; ')"
& { . $script; Assert-MigrateTest ($null -ne (Get-Command Invoke-OldNameMigration -ErrorAction SilentlyContinue)) 'dot-sourcing must define the functions' }

$temp = Join-Path ([System.IO.Path]::GetTempPath()) ('bakshi-migrate-test-' + [Guid]::NewGuid().ToString('N'))
$project = Join-Path $temp 'Ai-Assistant'
$local = Join-Path $temp 'LocalAppData'
$home_ = Join-Path $temp 'home'
$desktop = Join-Path $temp 'Desktop'
foreach ($dir in @($project, $local, $home_, $desktop)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
try {
    . $script
    $envPath = Join-Path $project '.env.local'
    $secret = 'test-secret-value-1234'
    $original = "# keys`nULTRON_DATA_DIR=F:\data`nGEMINI_API_KEY=$secret`n  ULTRON_LLM_PROVIDER=gemini`nexport ULTRON_DEBUG=1`nMY_ULTRON_NOTE=keep`n"
    [IO.File]::WriteAllText($envPath, $original, [Text.UTF8Encoding]::new($true))
    New-Item -ItemType Directory -Path (Join-Path $project '.ultron\state') -Force | Out-Null
    Set-Content -LiteralPath (Join-Path $project '.ultron\state\memory.json') -Value '{}'
    New-Item -ItemType Directory -Path (Join-Path $local 'Ultron\Auth') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $local 'UltronTmux') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $home_ '.cache\ultron-voice\models') -Force | Out-Null
    Set-Content -LiteralPath (Join-Path $desktop 'Ultron.lnk') -Value 'old'

    # Leftovers are found and block start-up.
    $found = @(Get-OldNameLeftovers -ProjectRoot $project -LocalAppData $local -UserProfile $home_)
    Assert-MigrateTest ($found.Count -eq 3) "expected env keys, data folder and voice login as blocking leftovers, got: $($found -join ' | ')"
    Assert-MigrateTest (($found -join ' ') -notmatch [regex]::Escape($secret)) 'leftover report must never contain setting values'
    $threw = $false
    try { Assert-NoOldNameLeftovers -ProjectRoot $project -LocalAppData $local -UserProfile $home_ } catch { $threw = $_.Exception.Message -match 'bakshi:migrate' }
    Assert-MigrateTest $threw 'start-up check must refuse and name npm run bakshi:migrate'

    # -Plan changes nothing and prints no values.
    $planOutput = Invoke-OldNameMigration -Plan -ProjectRoot $project -LocalAppData $local -UserProfile $home_ -DesktopDir $desktop 6>&1 | Out-String
    Assert-MigrateTest ([IO.File]::ReadAllText($envPath) -eq $original.Replace("`n", "`n")) '-Plan must not change .env.local'
    Assert-MigrateTest (Test-Path -LiteralPath (Join-Path $local 'Ultron')) '-Plan must not rename folders'
    Assert-MigrateTest ($planOutput -match 'Would rename 3 setting name') "plan should count 3 setting names: $planOutput"
    Assert-MigrateTest ($planOutput -notmatch [regex]::Escape($secret) -and $planOutput -notmatch 'F:\\data') 'plan output must not print values'

    # The real run renames names only, keeps values, BOM and unrelated lines.
    $output = Invoke-OldNameMigration -ProjectRoot $project -LocalAppData $local -UserProfile $home_ -DesktopDir $desktop 6>&1 | Out-String
    $after = [IO.File]::ReadAllText($envPath)
    $expected = "# keys`nBAKSHI_DATA_DIR=F:\data`nGEMINI_API_KEY=$secret`n  BAKSHI_LLM_PROVIDER=gemini`nexport BAKSHI_DEBUG=1`nMY_ULTRON_NOTE=keep`n"
    Assert-MigrateTest ($after -eq $expected) "env names not renamed as expected: $after"
    $bytes = [IO.File]::ReadAllBytes($envPath)
    Assert-MigrateTest ($bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB) 'the BOM of .env.local must be kept'
    Assert-MigrateTest ($output -notmatch [regex]::Escape($secret)) 'migration output must not print values'
    Assert-MigrateTest (Test-Path -LiteralPath (Join-Path $project '.bakshi\state\memory.json')) 'data folder must be renamed with its contents'
    Assert-MigrateTest (Test-Path -LiteralPath (Join-Path $local 'Bakshi\Auth')) 'voice login folder must be renamed'
    Assert-MigrateTest (Test-Path -LiteralPath (Join-Path $local 'BakshiTmux')) 'tmux folder must be renamed'
    Assert-MigrateTest (Test-Path -LiteralPath (Join-Path $home_ '.cache\bakshi-voice\models')) 'model cache must be renamed'
    Assert-MigrateTest (Test-Path -LiteralPath (Join-Path $desktop 'Ultron.lnk')) 'old shortcut stays until Bakshi.lnk exists'
    Assert-MigrateTest ($output -match 'bakshi:shortcut') 'output should say how to make the new shortcut'
    Assert-MigrateTest (@(Get-OldNameLeftovers -ProjectRoot $project -LocalAppData $local -UserProfile $home_).Count -eq 0) 'nothing should be left after migrating'

    # With the new shortcut in place the old one is removed; a second run is a no-op.
    Set-Content -LiteralPath (Join-Path $desktop 'Bakshi.lnk') -Value 'new'
    Invoke-OldNameMigration -ProjectRoot $project -LocalAppData $local -UserProfile $home_ -DesktopDir $desktop 6>&1 | Out-Null
    Assert-MigrateTest (-not (Test-Path -LiteralPath (Join-Path $desktop 'Ultron.lnk'))) 'old shortcut must be removed once Bakshi.lnk exists'
    $again = Invoke-OldNameMigration -ProjectRoot $project -LocalAppData $local -UserProfile $home_ -DesktopDir $desktop 6>&1 | Out-String
    Assert-MigrateTest ($again -match 'All done') "second run should report nothing left: $again"

    # Both old and new folders: nothing is overwritten.
    New-Item -ItemType Directory -Path (Join-Path $local 'Ultron') -Force | Out-Null
    $both = Invoke-OldNameMigration -ProjectRoot $project -LocalAppData $local -UserProfile $home_ -DesktopDir $desktop 6>&1 | Out-String
    Assert-MigrateTest ($both -match 'Skipped' -and $LASTEXITCODE -eq 1) 'existing new folder must not be overwritten'
    Assert-MigrateTest (Test-Path -LiteralPath (Join-Path $local 'Bakshi\Auth')) 'existing new folder must be kept'
} finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host 'migrate-old-name tests passed.'
