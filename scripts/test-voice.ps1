[CmdletBinding()]
param()

# Uses the same voice Python lookup as the launcher (Resolve-BakshiVoicePython).
$ErrorActionPreference = 'Stop'
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $PSScriptRoot 'start-bakshi.ps1')
$voicePython = Resolve-BakshiVoicePython -ProjectRoot $repoRoot

Push-Location $repoRoot
try {
    & $voicePython -m unittest discover -s voice/tests -p 'test_*.py'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}
