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
$candidates = @()
$envFile = Join-Path $repoRoot '.env.local'
if (Test-Path -LiteralPath $envFile -PathType Leaf) {
    $configured = Get-Content -LiteralPath $envFile |
        Where-Object { $_ -match '^\s*ULTRON_VOICE_PYTHON\s*=' } |
        Select-Object -Last 1
    if ($configured) {
        $configuredPath = ($configured -split '=', 2)[1].Trim().Trim('"').Trim("'")
        if ($configuredPath) { $candidates += $configuredPath }
    }
}
if ($env:ULTRON_VOICE_PYTHON) { $candidates += $env:ULTRON_VOICE_PYTHON }
if ($env:USERPROFILE) {
    $candidates += (Join-Path $env:USERPROFILE '.conda\envs\ultron-voice\python.exe')
}
$python = Get-Command python.exe -ErrorAction SilentlyContinue
if ($python) { $candidates += $python.Source }
$voicePython = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $voicePython) {
    throw 'Ultron voice Python was not found. Set ULTRON_VOICE_PYTHON to the reviewed environment executable.'
}

Push-Location $repoRoot
try {
    & $voicePython -m $Module @ModuleArguments
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
