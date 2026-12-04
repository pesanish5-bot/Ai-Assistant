[CmdletBinding()]
param(
    # A module inside the voice package, for example voice.doctor.
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidatePattern('^voice\.[a-z_]+$')]
    [string]$Module,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ModuleArguments = @()
)

# Runs one voice command-line tool with the same Python the voice host uses.
$ErrorActionPreference = 'Stop'
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $PSScriptRoot 'start-bakshi.ps1')
$voicePython = Resolve-BakshiVoicePython -ProjectRoot $repoRoot

Push-Location $repoRoot
try {
    & $voicePython -m $Module @ModuleArguments
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
