<#
Desktop entry point: start Bakshi from this folder if it is not running, then
open the HUD in its own Edge app window (no address bar, no typing localhost).
Uses production mode when this folder has a build (the release copy), else dev.
Errors are shown in a message box because the shortcut runs without a console.
#>
param(
    [ValidateRange(1, 65535)]
    [int]$Port = 3000
)

function Test-BakshiHudResponding {
    param([int]$Port = 3000, [int]$TimeoutSec = 2)
    try {
        $response = Invoke-WebRequest -Uri "http://localhost:$Port/api/activation" -UseBasicParsing -TimeoutSec $TimeoutSec
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

function Find-BakshiEdge {
    $candidates = @()
    foreach ($root in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA)) {
        if ($root) { $candidates += (Join-Path $root 'Microsoft\Edge\Application\msedge.exe') }
    }
    $onPath = Get-Command msedge.exe -ErrorAction SilentlyContinue
    if ($onPath) { $candidates += $onPath.Source }
    return $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}

function Show-BakshiError {
    param([Parameter(Mandatory = $true)][string]$Message)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show($Message, 'Bakshi', 'OK', 'Error') | Out-Null
    } catch {
        Write-Error $Message
    }
}

function Open-Bakshi {
    param([int]$Port = 3000)
    $ErrorActionPreference = 'Stop'
    $root = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot)).TrimEnd('\', '/')
    try {
        if (-not (Test-BakshiHudResponding -Port $Port)) {
            $startArguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $root 'scripts\start-bakshi.ps1'), '-Port', $Port)
            if (Test-Path -LiteralPath (Join-Path $root '.next\BUILD_ID') -PathType Leaf) { $startArguments += '-Production' }
            $output = & powershell @startArguments 2>&1
            if ($LASTEXITCODE -ne 0 -or -not (Test-BakshiHudResponding -Port $Port -TimeoutSec 10)) {
                throw "Bakshi could not start.`n`n$(($output | Select-Object -Last 4) -join "`n")"
            }
        }
        $edge = Find-BakshiEdge
        if (-not $edge) { throw 'Microsoft Edge was not found, so the Bakshi window cannot open. Bakshi is running at http://localhost:' + $Port }
        Start-Process -FilePath $edge -ArgumentList @("--app=http://localhost:$Port/", '--new-window', '--no-first-run') | Out-Null
    } catch {
        Show-BakshiError -Message $_.Exception.Message
        exit 1
    }
}

if ($MyInvocation.InvocationName -ne '.') {
    Open-Bakshi @PSBoundParameters
}
