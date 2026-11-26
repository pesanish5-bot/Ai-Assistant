<#
Moves the stable daily copy of Ultron (a separate git worktree, default
F:\ultron\Ultron-Release) to a tagged version, rebuilds it in production mode
and restarts Ultron from it. Development happens in this checkout; the release
copy only ever changes through this script, so the two cannot drift silently.

  powershell -File scripts\update-ultron.ps1               # newest v* tag
  powershell -File scripts\update-ultron.ps1 -Version v0.1.0
  powershell -File scripts\update-ultron.ps1 -Plan         # show steps, change nothing

Never downloads anything: when the tagged package-lock.json differs from what
this checkout has installed, it stops and asks for an approved `npm ci`.
#>
param(
    [string]$Version = '',
    [string]$ReleaseRoot = '',
    [switch]$NoRestart,
    [switch]$Plan
)

function Get-UltronCanonicalPath {
    param([Parameter(Mandatory = $true)][string]$Path)
    return [System.IO.Path]::GetFullPath($Path).TrimEnd('\', '/')
}

function Invoke-UltronGit {
    param(
        [Parameter(Mandatory = $true)][string]$Root,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )
    $safe = "safe.directory=$($Root.Replace('\', '/'))"
    $output = & git -c $safe -C $Root @Arguments 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "git $($Arguments -join ' ') failed: $($output -join ' ')"
    }
    return $output
}

function Test-UltronVersionName {
    param([string]$Name)
    return [bool]($Name -match '^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$')
}

function Resolve-UltronReleaseVersion {
    param(
        [Parameter(Mandatory = $true)][string]$RepoRoot,
        [string]$Requested = ''
    )
    if ($Requested) {
        if (-not (Test-UltronVersionName $Requested)) {
            throw "Version '$Requested' is not a version tag like v0.1.0."
        }
        $found = @(Invoke-UltronGit -Root $RepoRoot -Arguments @('tag', '--list', $Requested))
        if ($found.Count -eq 0 -or -not $found[0]) { throw "Version tag $Requested does not exist." }
        return $Requested
    }
    $tags = @(Invoke-UltronGit -Root $RepoRoot -Arguments @('tag', '--list', 'v*', '--sort=-v:refname') |
        Where-Object { Test-UltronVersionName ([string]$_) })
    if ($tags.Count -eq 0) { throw 'No version tags (v0.1.0 style) exist yet.' }
    return [string]$tags[0]
}

function Get-UltronFileHash {
    param([Parameter(Mandatory = $true)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return '' }
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Get-UltronRunningRoot {
    param([Parameter(Mandatory = $true)][string]$DataDir)
    $statePath = Join-Path $DataDir 'runtime\processes.json'
    if (-not (Test-Path -LiteralPath $statePath -PathType Leaf)) { return '' }
    try {
        $state = Get-Content -Raw -LiteralPath $statePath | ConvertFrom-Json
    } catch {
        throw 'Ultron launcher state is malformed; inspect it before updating.'
    }
    $alive = $false
    foreach ($processId in @($state.server_pid, $state.activation_pid)) {
        if ($processId -and (Get-Process -Id ([int]$processId) -ErrorAction SilentlyContinue)) { $alive = $true }
    }
    if (-not $alive -or -not $state.project_root) { return '' }
    return Get-UltronCanonicalPath ([string]$state.project_root)
}

function Read-UltronDataDir {
    param([Parameter(Mandatory = $true)][string]$RepoRoot)
    $envFile = Join-Path $RepoRoot '.env.local'
    if (Test-Path -LiteralPath $envFile -PathType Leaf) {
        foreach ($line in Get-Content -LiteralPath $envFile) {
            if ($line -match '^\s*ULTRON_DATA_DIR\s*=\s*(.+?)\s*$') {
                return Get-UltronCanonicalPath ($Matches[1].Trim('"', "'"))
            }
        }
    }
    return Join-Path $RepoRoot '.ultron'
}

function Update-Ultron {
    param(
        [string]$Version = '',
        [string]$ReleaseRoot = '',
        [switch]$NoRestart,
        [switch]$Plan,
        # Tests point this at a throwaway repository.
        [string]$RepoRoot = ''
    )
    $ErrorActionPreference = 'Stop'
    $repoRoot = if ($RepoRoot) { Get-UltronCanonicalPath $RepoRoot } else { Get-UltronCanonicalPath (Split-Path -Parent $PSScriptRoot) }
    if (-not $ReleaseRoot) { $ReleaseRoot = Join-Path (Split-Path -Parent $repoRoot) 'Ultron-Release' }
    $ReleaseRoot = Get-UltronCanonicalPath $ReleaseRoot
    if ($ReleaseRoot.Equals($repoRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw 'The release copy must be a different folder from this development checkout.'
    }

    $tag = Resolve-UltronReleaseVersion -RepoRoot $repoRoot -Requested $Version
    $commit = [string](Invoke-UltronGit -Root $repoRoot -Arguments @('rev-list', '-n', '1', $tag))
    $dataDir = Read-UltronDataDir -RepoRoot $repoRoot
    $runningRoot = Get-UltronRunningRoot -DataDir $dataDir
    $releaseExists = Test-Path -LiteralPath (Join-Path $ReleaseRoot '.git')

    $steps = @()
    if ($releaseExists) { $steps += "Move $ReleaseRoot to $tag ($($commit.Substring(0, 7)))" }
    else { $steps += "Create the release copy at $ReleaseRoot on $tag ($($commit.Substring(0, 7)))" }
    $steps += 'Copy dependencies from this checkout if the release needs them (no downloads)'
    $steps += 'Copy .env.local into the release copy if it is missing or different'
    $releaseRunning = $runningRoot -and $runningRoot.Equals($ReleaseRoot, [System.StringComparison]::OrdinalIgnoreCase)
    if ($releaseRunning -and -not $NoRestart) {
        $steps += 'Stop the running release (Ultron is offline during the build, a few minutes)'
    }
    $steps += 'Build the release in production mode'
    if (-not $NoRestart) {
        if ($runningRoot -and -not $releaseRunning) { $steps += "Stop Ultron running from $runningRoot" }
        $steps += 'Start Ultron from the release copy (-Production)'
    }

    Write-Host "Ultron update to $tag"
    $index = 1
    foreach ($step in $steps) { Write-Host ("  {0}. {1}" -f $index, $step); $index++ }
    if ($Plan) {
        Write-Host 'Plan only: nothing was changed.'
        return
    }

    # 1. Release worktree at the tag.
    if (-not $releaseExists) {
        Invoke-UltronGit -Root $repoRoot -Arguments @('worktree', 'add', '--detach', $ReleaseRoot, $tag) | Out-Null
    } else {
        $mainCommon = Get-UltronCanonicalPath (Join-Path $repoRoot ([string](Invoke-UltronGit -Root $repoRoot -Arguments @('rev-parse', '--git-common-dir'))))
        $releaseCommonRaw = [string](Invoke-UltronGit -Root $ReleaseRoot -Arguments @('rev-parse', '--git-common-dir'))
        $releaseCommon = if ([System.IO.Path]::IsPathRooted($releaseCommonRaw)) { Get-UltronCanonicalPath $releaseCommonRaw } else { Get-UltronCanonicalPath (Join-Path $ReleaseRoot $releaseCommonRaw) }
        if (-not $releaseCommon.Equals($mainCommon, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "$ReleaseRoot is not a worktree of this repository; nothing was changed."
        }
        $dirty = @(Invoke-UltronGit -Root $ReleaseRoot -Arguments @('status', '--porcelain', '--untracked-files=no'))
        if ($dirty.Count -gt 0 -and $dirty[0]) {
            throw "The release copy has local edits; it is only changed by this script. Inspect $ReleaseRoot first."
        }
        Invoke-UltronGit -Root $ReleaseRoot -Arguments @('checkout', '--quiet', '--detach', $tag) | Out-Null
    }

    # 2. Dependencies, copied from this checkout only when the lockfiles match.
    $releaseLock = Get-UltronFileHash (Join-Path $ReleaseRoot 'package-lock.json')
    $stampPath = Join-Path $ReleaseRoot 'node_modules\.ultron-lock-hash'
    $installed = ''
    if (Test-Path -LiteralPath $stampPath -PathType Leaf) { $installed = (Get-Content -Raw -LiteralPath $stampPath).Trim() }
    if ($installed -ne $releaseLock) {
        $devLock = Get-UltronFileHash (Join-Path $repoRoot 'package-lock.json')
        if ($devLock -ne $releaseLock -or -not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules\next\package.json'))) {
            throw "$tag needs different dependencies than this checkout has installed. Run an approved 'npm ci' in $ReleaseRoot, then retry."
        }
        Write-Host 'Copying dependencies from the development checkout...'
        & robocopy (Join-Path $repoRoot 'node_modules') (Join-Path $ReleaseRoot 'node_modules') /MIR /NFL /NDL /NP /R:1 /W:1 /MT:8 | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "Copying dependencies failed (robocopy exit $LASTEXITCODE)." }
        Set-Content -LiteralPath $stampPath -Value $releaseLock -Encoding ASCII
    }

    # 3. Local settings (contains keys: copied, never printed).
    $devEnv = Join-Path $repoRoot '.env.local'
    $releaseEnv = Join-Path $ReleaseRoot '.env.local'
    if ((Test-Path -LiteralPath $devEnv -PathType Leaf) -and ((Get-UltronFileHash $devEnv) -ne (Get-UltronFileHash $releaseEnv))) {
        Copy-Item -LiteralPath $devEnv -Destination $releaseEnv -Force
    }

    # 4. Build. A running release serves from .next, so stop it first.
    $releaseIsRunning = $runningRoot -and $runningRoot.Equals($ReleaseRoot, [System.StringComparison]::OrdinalIgnoreCase)
    if ($releaseIsRunning -and -not $NoRestart) {
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ReleaseRoot 'scripts\stop-ultron.ps1')
        if ($LASTEXITCODE -ne 0) { throw 'Stopping the running release failed; nothing else was changed.' }
        $runningRoot = ''
    } elseif ($releaseIsRunning) {
        throw 'The release copy is running; rebuilding it underneath would break it. Retry without -NoRestart.'
    }
    Write-Host 'Building the release (a few minutes)...'
    Push-Location $ReleaseRoot
    try {
        & node (Join-Path $ReleaseRoot 'node_modules\next\dist\bin\next') build
        if ($LASTEXITCODE -ne 0) { throw "The production build of $tag failed; Ultron was not restarted from it." }
    } finally {
        Pop-Location
    }
    @{ version = $tag; commit = $commit; built_at = [DateTimeOffset]::Now.ToString('o') } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $ReleaseRoot '.ultron-release.json') -Encoding UTF8

    # 5. Restart from the release copy.
    if (-not $NoRestart) {
        if ($runningRoot) {
            & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $runningRoot 'scripts\stop-ultron.ps1')
            if ($LASTEXITCODE -ne 0) { throw "Stopping Ultron from $runningRoot failed; the release was built but not started." }
        }
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ReleaseRoot 'scripts\start-ultron.ps1') -Production
        if ($LASTEXITCODE -ne 0) { throw 'Starting the release failed. Check the logs under the data folder runtime directory.' }
    }
    Write-Host "Ultron $tag is ready in $ReleaseRoot."
}

if ($MyInvocation.InvocationName -ne '.') {
    Update-Ultron @PSBoundParameters
}
