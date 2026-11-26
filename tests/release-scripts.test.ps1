$ErrorActionPreference = 'Stop'

function Assert-ReleaseTest {
    param(
        [Parameter(Mandatory = $true)][bool]$Condition,
        [Parameter(Mandatory = $true)][string]$Message
    )
    if (-not $Condition) { throw $Message }
}

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$scripts = @('update-ultron.ps1', 'open-ultron.ps1', 'install-shortcut.ps1') | ForEach-Object { Join-Path $repoRoot "scripts\$_" }
foreach ($script in $scripts) {
    $parseErrors = @()
    [System.Management.Automation.Language.Parser]::ParseFile($script, [ref]$null, [ref]$parseErrors) | Out-Null
    Assert-ReleaseTest ($parseErrors.Count -eq 0) "$script has parser errors: $($parseErrors -join '; ')"
}
foreach ($script in $scripts) { . $script }

# Version names.
foreach ($good in @('v0.1.0', 'v1.20.3', 'v0.2.0-preview.1')) {
    Assert-ReleaseTest (Test-UltronVersionName $good) "$good should be a valid version"
}
foreach ($bad in @('0.1.0', 'v1.2', 'v1.2.3; rm', 'latest', '')) {
    Assert-ReleaseTest (-not (Test-UltronVersionName $bad)) "'$bad' should be rejected"
}

$temp = Join-Path ([System.IO.Path]::GetTempPath()) ("ultron-release-test-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
    # A throwaway repository with tags; newest must be chosen by version, not text.
    $repo = Join-Path $temp 'repo'
    New-Item -ItemType Directory -Path $repo | Out-Null
    $safe = "safe.directory=$($repo.Replace('\', '/'))"
    & git -c $safe -C $repo init --quiet
    Set-Content -LiteralPath (Join-Path $repo 'package-lock.json') -Value '{}'
    & git -c $safe -C $repo add . | Out-Null
    & git -c $safe -c user.name=test -c user.email=test@example.invalid -C $repo commit --quiet -m init
    foreach ($tag in @('v0.2.0', 'v0.10.0', 'v0.9.1', 'not-a-version')) { & git -c $safe -C $repo tag $tag }

    Assert-ReleaseTest ((Resolve-UltronReleaseVersion -RepoRoot $repo) -eq 'v0.10.0') 'newest tag should be v0.10.0'
    Assert-ReleaseTest ((Resolve-UltronReleaseVersion -RepoRoot $repo -Requested 'v0.2.0') -eq 'v0.2.0') 'explicit tag should be used'
    $threw = $false
    try { Resolve-UltronReleaseVersion -RepoRoot $repo -Requested 'v9.9.9' | Out-Null } catch { $threw = $true }
    Assert-ReleaseTest $threw 'a missing tag must be refused'
    $threw = $false
    try { Resolve-UltronReleaseVersion -RepoRoot $repo -Requested 'main' | Out-Null } catch { $threw = $true }
    Assert-ReleaseTest $threw 'a non-version ref must be refused'

    # -Plan changes nothing.
    $release = Join-Path $temp 'release'
    $before = @(Get-ChildItem -LiteralPath $temp -Recurse -Force | ForEach-Object { $_.FullName })
    $planOutput = Update-Ultron -RepoRoot $repo -ReleaseRoot $release -Plan 6>&1 | Out-String
    $after = @(Get-ChildItem -LiteralPath $temp -Recurse -Force | ForEach-Object { $_.FullName })
    Assert-ReleaseTest (-not (Test-Path -LiteralPath $release)) '-Plan must not create the release copy'
    Assert-ReleaseTest ($before.Count -eq $after.Count) '-Plan must not change any files'
    Assert-ReleaseTest ($planOutput -match 'v0\.10\.0' -and $planOutput -match 'Plan only') 'plan output should name the version'

    # The release copy may never be the development checkout itself.
    $threw = $false
    try { Update-Ultron -RepoRoot $repo -ReleaseRoot $repo -Plan 6>&1 | Out-Null } catch { $threw = $true }
    Assert-ReleaseTest $threw 'release root equal to the repo must be refused'

    # Desktop shortcut into a temporary "desktop".
    $desktop = Join-Path $temp 'desktop'
    New-Item -ItemType Directory -Path $desktop | Out-Null
    $link = Install-UltronShortcut -Root $repoRoot -Desktop $desktop 6>&1 | Select-Object -Last 1
    $linkPath = Join-Path $desktop 'Ultron.lnk'
    Assert-ReleaseTest (Test-Path -LiteralPath $linkPath) 'shortcut should be created'
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($linkPath)
    Assert-ReleaseTest ($shortcut.Arguments -match 'open-ultron\.ps1' -and $shortcut.Arguments -match '-WindowStyle Hidden') 'shortcut should run open-ultron hidden'
    Install-UltronShortcut -Root $repoRoot -Desktop $desktop -Remove 6>&1 | Out-Null
    Assert-ReleaseTest (-not (Test-Path -LiteralPath $linkPath)) 'shortcut should be removed'

    # Nothing listens on an ephemeral closed port.
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start(); $freePort = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port; $listener.Stop()
    Assert-ReleaseTest (-not (Test-UltronHudResponding -Port $freePort -TimeoutSec 1)) 'no HUD on a closed port'
} finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host 'Release script tests passed.'
