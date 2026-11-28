[CmdletBinding()]
param()

# Dot-source start-ultron.ps1 to reuse Resolve-UltronVoicePython
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $PSScriptRoot 'start-ultron.ps1')
$voicePython = Resolve-UltronVoicePython -ProjectRoot $repoRoot

Push-Location $repoRoot
try {
    & $voicePython -m unittest discover -s voice/tests -p 'test_*.py'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}