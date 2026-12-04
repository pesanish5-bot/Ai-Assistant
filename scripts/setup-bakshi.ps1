param(
    [string]$ProjectRoot = (Split-Path $PSScriptRoot -Parent),
    [string]$DataRoot = '',
    [string]$PythonEnv = '',
    [switch]$Apply,
    [switch]$DownloadModels,
    [switch]$MultiLangVoice
)

. (Join-Path $PSScriptRoot 'bakshi-doctor.ps1') -ProjectRoot $ProjectRoot -DataRoot $DataRoot

function Stop-BakshiSetup {
    param([string]$Message)
    # Only authored, secret-free messages are allowed through the CLI error boundary.
    $script:BakshiSetupPublicError = $Message
    throw $Message
}

function Invoke-BakshiSetup {
    param([string]$ProjectRoot, [string]$DataRoot = '', [string]$PythonEnv = '', [switch]$Apply, [switch]$DownloadModels, [switch]$MultiLangVoice, [hashtable]$Hooks = @{})
    $ErrorActionPreference = 'Stop'
    $script:BakshiSetupPublicError = ''
    if (Test-BakshiSetupElevated $Hooks) { Stop-BakshiSetup 'Do not run setup as administrator. Open a normal, non-elevated PowerShell window.' }
    $context = Get-BakshiSetupContext $ProjectRoot $DataRoot $Hooks
    if (-not $PythonEnv) { $PythonEnv = Join-Path (Split-Path $context.Data -Parent) 'python-env' }
    $PythonEnv = Resolve-BakshiLocalPath $PythonEnv $context.Root
    $targetPython = Join-Path $PythonEnv 'Scripts\python.exe'
    $report = Get-BakshiDoctorReport -ProjectRoot $context.Root -DataRoot $context.Data -NoWriteProbe -Hooks $Hooks
    Write-BakshiDoctorReport $report
    $failedNames = @($report.checks | Where-Object status -eq FAIL | ForEach-Object name)
    Write-Output 'Plan (no changes without -Apply):'
    if ('node-packages' -in $failedNames) { Write-Output '1. Install Node dependencies using the lockfile, with dependency scripts disabled.' }
    if ('python' -in $failedNames -or 'python-packages' -in $failedNames -or -not (Test-Path -LiteralPath $targetPython)) { Write-Output '2. Create a Python 3.12 venv if needed, then install pinned voice requirements.' }
    if ('env' -in $failedNames) { Write-Output '3. Copy .env.example to .env.local only if missing. Fill settings privately afterward.' }
    if (-not (Test-Path -LiteralPath $context.Data -PathType Container)) { Write-Output '4. Create the configured data directory.' }
    if (@($failedNames | Where-Object { $_ -match '^(stt-model|silero|kokoro-)' }).Count) { Write-Output '5. Download missing voice models ONLY with -Apply -DownloadModels (several GB; network required).' }
    if ($MultiLangVoice) {
        Write-Output 'Optional voice download: kokoro-multi-lang-v1_0 (Hindi and extra voices, about 350 MB).'
        if (-not ($Apply -and $DownloadModels)) {
            Write-Output '-MultiLangVoice does nothing without BOTH -Apply and -DownloadModels.'
            $script:BakshiSetupExitCode = $report.exitCode
            return
        }
    }
    Write-Output 'Manual: correct failed prerequisites, set BAKSHI_VOICE_PYTHON and BAKSHI_VOICE_MODEL_DIR, and fill the provider key in .env.local. Never share keys.'
    if (-not $Apply) {
        if ($DownloadModels) { Write-Output '-DownloadModels alone does nothing; -Apply is also required.' }
        $script:BakshiSetupExitCode = $report.exitCode
        return
    }
    $port = $report.checks | Where-Object name -eq 'port-3000'
    if ($port.status -ne 'OK' -or $port.message -ne 'Port 3000 is free.') { Stop-BakshiSetup 'Stop Bakshi normally and resolve any port 3000 conflict before -Apply. Setup never stops applications for you.' }
    if ('windows' -in $failedNames -or 'powershell' -in $failedNames -or 'node' -in $failedNames) { Stop-BakshiSetup 'Install the required Windows, PowerShell and Node versions first. Setup never installs those prerequisites.' }
    # Changes are allowed only in local, non-linked directories explicitly chosen by the user.
    foreach ($path in @($context.Root,$context.Data,$context.Models,$PythonEnv)) {
        $part = $path
        while ($part) {
            if ((Test-Path -LiteralPath $part) -and ((Get-Item -LiteralPath $part -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { Stop-BakshiSetup 'Setup refuses linked/junction paths. Choose ordinary local directories.' }
            $part = Split-Path $part -Parent
        }
    }
    function Run-SetupStep {
        param([string]$Label, [string]$File, [string[]]$Arguments, [int]$Timeout = 900)
        Write-Output $Label
        $result = Invoke-BakshiSetupProcess $File $Arguments $Timeout $context.Root $Hooks -AllowNetwork
        if ($result.TimedOut) { Stop-BakshiSetup 'Setup step timed out. Its child may still be running; inspect Task Manager before retrying. No process was killed.' }
        if ($result.ExitCode -ne 0) { Stop-BakshiSetup 'Setup step failed. Native output was withheld to avoid exposing credentials; check the prerequisite and retry manually in a normal terminal.' }
    }
    if ('node-packages' -in $failedNames) {
        $npm = Find-BakshiSetupCommand 'npm.cmd' $Hooks
        if (-not $npm -or $npm -match '["%&|<>^!\r\n]') { Stop-BakshiSetup 'Cannot safely locate npm.cmd. Install Node.js 24 and reopen PowerShell.' }
        $verb = 'install'
        if (Test-Path -LiteralPath (Join-Path $context.Root 'package-lock.json')) { $verb = 'ci' }
        # cmd.exe is necessary for npm.cmd; its only variable input is a validated executable path.
        $command = '""' + $npm + '" ' + $verb + ' --ignore-scripts --no-audit --no-fund"'
        Run-SetupStep 'Installing Node dependencies; lifecycle scripts remain disabled.' (Join-Path $env:SystemRoot 'System32\cmd.exe') @('/d','/s','/c',$command)
        Write-Output 'Electron postinstall was NOT run. Review its source and authorize that optional download separately; see docs/SETUP.md.'
    }
    if (-not (Test-Path -LiteralPath $targetPython -PathType Leaf)) {
        if (Test-Path -LiteralPath $PythonEnv) { Stop-BakshiSetup 'The selected Python environment directory already exists but is not a recognized venv. Choose an empty new path with -PythonEnv; nothing will be replaced.' }
        $launcher = Find-BakshiSetupCommand 'py.exe' $Hooks
        $prefix = @('-3.12')
        if (-not $launcher) { $launcher = Find-BakshiSetupCommand 'python3.12.exe' $Hooks; $prefix = @() }
        if (-not $launcher) { Stop-BakshiSetup 'Install Python 3.12 from https://www.python.org/downloads/windows/ with its launcher. Setup does not install Python.' }
        $version = Invoke-BakshiSetupProcess $launcher ($prefix + @('-I','-B','-c','import sys; print(".".join(map(str,sys.version_info[:3])))')) 10 $context.Root $Hooks
        if ($version.ExitCode -ne 0 -or $version.Output.Trim() -notmatch '^3\.12\.\d+$') { Stop-BakshiSetup 'Python 3.12 launcher check failed; install Python 3.12 before continuing.' }
        Run-SetupStep 'Creating a new Python 3.12 virtual environment.' $launcher ($prefix + @('-I','-B','-m','venv',$PythonEnv)) 120
    }
    $version = Invoke-BakshiSetupProcess $targetPython @('-I','-B','-c','import sys; print(".".join(map(str,sys.version_info[:3])))') 10 $context.Root $Hooks
    if ($version.ExitCode -ne 0 -or $version.Output.Trim() -notmatch '^3\.12\.\d+$') { Stop-BakshiSetup 'Selected virtual environment is not Python 3.12. Choose another -PythonEnv; existing environments are never replaced.' }
    if ($targetPython -ne $context.Python -or 'python-packages' -in $failedNames) {
        Run-SetupStep 'Installing pinned voice dependencies into the selected virtual environment.' $targetPython @('-I','-B','-m','pip','install','-r',(Join-Path $context.Root 'voice\requirements-stage3.txt'))
    }
    $envPath = Join-Path $context.Root '.env.local'
    if (-not (Test-Path -LiteralPath $envPath)) {
        Write-Output 'Copying .env.example to a NEW .env.local; existing files are never overwritten.'
        [IO.File]::Copy((Join-Path $context.Root '.env.example'), $envPath, $false)
    }
    if (-not (Test-Path -LiteralPath $context.Data -PathType Container)) {
        Write-Output 'Creating the selected data directory.'
        [void][IO.Directory]::CreateDirectory($context.Data)
    }
    if ($DownloadModels) {
        if ($context.Model -notin @('base','small','medium','large-v3-turbo','distil-large-v3')) { Stop-BakshiSetup 'Unsupported STT model; fix BAKSHI_VOICE_STT_MODEL before downloading.' }
        # These modules need the reviewed repository on sys.path; -B still prevents pyc writes.
        if ('stt-model' -in $failedNames) { Run-SetupStep 'Downloading the selected faster-whisper model using the existing Bakshi downloader.' $targetPython @('-B','-m','voice.stage2_stt_check','--download-only','--model',$context.Model,'--model-dir',$context.Models) 1800 }
        $needsStage3 = @($failedNames | Where-Object { $_ -match '^(silero|kokoro-)' }).Count -gt 0
        $multilingualReady = ($report.checks | Where-Object name -eq 'kokoro-version').status -eq 'OK'
        if ($needsStage3 -or ($MultiLangVoice -and -not $multilingualReady)) {
            $stage3Args = @('-B','-m','voice.download_stage3_models','--model-dir',$context.Models)
            if ($MultiLangVoice) { $stage3Args += @('--kokoro','multi-lang') }
            Run-SetupStep 'Downloading validated Silero/Kokoro assets using the existing Bakshi downloader.' $targetPython $stage3Args 1800
        }
    } else { Write-Output 'Model downloads skipped: -DownloadModels was not supplied.' }
    Write-Output ('Privately set BAKSHI_VOICE_PYTHON to the chosen environment Scripts\python.exe and BAKSHI_VOICE_MODEL_DIR to the chosen model folder. Existing .env.local was not changed.')
    $finalReport = Get-BakshiDoctorReport -ProjectRoot $context.Root -DataRoot $context.Data -Hooks $Hooks
    Write-BakshiDoctorReport $finalReport
    $script:BakshiSetupExitCode = $finalReport.exitCode
}

if ($MyInvocation.InvocationName -ne '.') {
    try {
        Invoke-BakshiSetup -ProjectRoot $ProjectRoot -DataRoot $DataRoot -PythonEnv $PythonEnv -Apply:$Apply -DownloadModels:$DownloadModels -MultiLangVoice:$MultiLangVoice
        exit $script:BakshiSetupExitCode
    } catch {
        # Only fixed, authored errors above are displayed; no provider keys or native stderr.
        if ($script:BakshiSetupPublicError) { Write-Output $script:BakshiSetupPublicError }
        else { Write-Output 'Setup stopped safely. Check prerequisites, non-elevated permissions, ordinary local paths, and docs/SETUP.md. No existing environment file was overwritten.' }
        exit 1
    }
}
