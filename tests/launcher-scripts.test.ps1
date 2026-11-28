$ErrorActionPreference = 'Stop'

function Assert-LauncherTest {
    param(
        [Parameter(Mandatory = $true)][bool]$Condition,
        [Parameter(Mandatory = $true)][string]$Message
    )
    if (-not $Condition) { throw $Message }
}

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$startScript = Join-Path $repoRoot 'scripts\start-ultron.ps1'
$stopScript = Join-Path $repoRoot 'scripts\stop-ultron.ps1'

$parseErrors = @()
[System.Management.Automation.Language.Parser]::ParseFile($startScript, [ref]$null, [ref]$parseErrors) | Out-Null
Assert-LauncherTest ($parseErrors.Count -eq 0) "start-ultron.ps1 has parser errors: $($parseErrors -join '; ')"
$parseErrors = @()
[System.Management.Automation.Language.Parser]::ParseFile($stopScript, [ref]$null, [ref]$parseErrors) | Out-Null
Assert-LauncherTest ($parseErrors.Count -eq 0) "stop-ultron.ps1 has parser errors: $($parseErrors -join '; ')"

. $startScript
. $stopScript

# Use an ephemeral listener so this test never touches the active Ultron port.
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
try {
    $testPort = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
    Assert-LauncherTest (Test-LoopbackPortInUse -Port $testPort -TimeoutMilliseconds 100) `
        'The launcher did not detect an occupied loopback port.'
} finally {
    $listener.Stop()
}

if ([System.Net.Sockets.Socket]::OSSupportsIPv6) {
    $ipv6Listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::IPv6Loopback, 0)
    $ipv6Listener.Start()
    try {
        $ipv6TestPort = ([System.Net.IPEndPoint]$ipv6Listener.LocalEndpoint).Port
        Assert-LauncherTest (Test-LoopbackPortInUse -Port $ipv6TestPort -TimeoutMilliseconds 100) `
            'The launcher did not detect an occupied IPv6 loopback port.'
    } finally {
        $ipv6Listener.Stop()
    }
}

# Ensure duplicate environment-key casing is normalized for Start-Process.
# Some automation hosts inject both Path and PATH, which otherwise makes
# Windows PowerShell throw before it can launch a child process.
$effectivePathBefore = [System.Environment]::GetEnvironmentVariable('Path', 'Process')
$environmentSnapshots = @(Remove-DuplicateProcessEnvironmentKeys)
try {
    $child = Start-Process -FilePath (Get-Command cmd.exe).Source `
        -ArgumentList @('/d', '/c', 'exit 0') `
        -WindowStyle Hidden `
        -PassThru
    $child.WaitForExit()
    Assert-LauncherTest ($child.ExitCode -eq 0) 'A normalized child process did not exit cleanly.'
} finally {
    Restore-DuplicateProcessEnvironmentKeys -Snapshots $environmentSnapshots
}
Assert-LauncherTest (
    [System.Environment]::GetEnvironmentVariable('Path', 'Process') -eq $effectivePathBefore
) 'Environment normalization did not restore the effective Path value.'

# Exercise the same inherited process-environment channel used for a private,
# potentially multi-word speaker identity. No command-line quoting is involved.
$speakerOutputPath = Join-Path ([System.IO.Path]::GetTempPath()) ("ultron-speaker-{0}.out" -f [Guid]::NewGuid().ToString('N'))
$speakerErrorPath = Join-Path ([System.IO.Path]::GetTempPath()) ("ultron-speaker-{0}.err" -f [Guid]::NewGuid().ToString('N'))
$hadSpeakerName = Test-Path Env:ULTRON_SPEAKER_NAME
$previousSpeakerName = $env:ULTRON_SPEAKER_NAME
try {
    $env:ULTRON_SPEAKER_NAME = 'Test User'
    $readSpeakerCommand = "[Console]::Out.Write([Environment]::GetEnvironmentVariable('ULTRON_SPEAKER_NAME','Process'))"
    $encodedReadSpeakerCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($readSpeakerCommand))
    $speakerChild = Invoke-UltronChildProcess `
        -FilePath ([System.Diagnostics.Process]::GetCurrentProcess().Path) `
        -ArgumentList @('-NoProfile', '-NonInteractive', '-EncodedCommand', $encodedReadSpeakerCommand) `
        -WorkingDirectory $repoRoot `
        -StandardOutputPath $speakerOutputPath `
        -StandardErrorPath $speakerErrorPath
    $speakerChild.WaitForExit()
    $speakerChild.Refresh()
    Assert-LauncherTest $speakerChild.HasExited 'The speaker environment child did not exit cleanly.'
    $speakerRoundTrip = (Get-Content -Raw -LiteralPath $speakerOutputPath).Trim()
    Assert-LauncherTest ($speakerRoundTrip -eq 'Test User') `
        'A multi-word speaker identity did not survive the child-process environment round trip.'
} finally {
    if ($hadSpeakerName) {
        $env:ULTRON_SPEAKER_NAME = $previousSpeakerName
    } else {
        Remove-Item Env:ULTRON_SPEAKER_NAME -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $speakerOutputPath -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $speakerErrorPath -Force -ErrorAction SilentlyContinue
}

# Cloud credentials must stay out of the launcher's environment and out of the
# voice host. Next.js reads .env.local itself, so nothing else needs the keys.
foreach ($credentialName in @('GEMINI_API_KEY', 'OPENAI_API_KEY', 'HF_TOKEN', 'GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'DB_PASSWORD')) {
    Assert-LauncherTest (Test-UltronCredentialName -Name $credentialName) "$credentialName was not treated as a credential."
}
foreach ($plainName in @('ULTRON_DATA_DIR', 'ULTRON_LLM_MODEL', 'ULTRON_LOCAL_EVENT_TOKEN', 'ULTRON_MAX_OUTPUT_TOKENS', 'PATH')) {
    Assert-LauncherTest (-not (Test-UltronCredentialName -Name $plainName)) "$plainName was wrongly treated as a credential."
}

$envProjectRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("ultron-env-{0}" -f [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $envProjectRoot | Out-Null
$credentialOutputPath = Join-Path $envProjectRoot 'child.out'
$credentialErrorPath = Join-Path $envProjectRoot 'child.err'
try {
    Set-Content -LiteralPath (Join-Path $envProjectRoot '.env.local') -Encoding utf8 -Value @(
        'ULTRON_LAUNCHER_TEST_API_KEY=not-a-real-key',
        'ULTRON_LAUNCHER_TEST_PLAIN=plain-value'
    )
    Import-UltronLocalEnvironment -ProjectRoot $envProjectRoot
    Assert-LauncherTest ($env:ULTRON_LAUNCHER_TEST_PLAIN -eq 'plain-value') `
        'The launcher did not import a plain setting from .env.local.'
    Assert-LauncherTest (-not (Test-Path Env:ULTRON_LAUNCHER_TEST_API_KEY)) `
        'The launcher copied a credential from .env.local into its own environment.'

    # A key the user exported in their own shell must still not reach the voice host.
    $env:ULTRON_LAUNCHER_TEST_API_KEY = 'not-a-real-key'
    $env:ULTRON_LOCAL_EVENT_TOKEN = 'launcher-test-token'
    $readCredentialCommand = "[Console]::Out.Write(('{0}|{1}' -f [Environment]::GetEnvironmentVariable('ULTRON_LAUNCHER_TEST_API_KEY','Process'), [Environment]::GetEnvironmentVariable('ULTRON_LOCAL_EVENT_TOKEN','Process')))"
    $encodedReadCredentialCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($readCredentialCommand))
    $credentialChild = Invoke-UltronChildProcess `
        -FilePath ([System.Diagnostics.Process]::GetCurrentProcess().Path) `
        -ArgumentList @('-NoProfile', '-NonInteractive', '-EncodedCommand', $encodedReadCredentialCommand) `
        -WorkingDirectory $repoRoot `
        -StandardOutputPath $credentialOutputPath `
        -StandardErrorPath $credentialErrorPath `
        -WithoutCredentials
    $credentialChild.WaitForExit()
    $credentialRoundTrip = (Get-Content -Raw -LiteralPath $credentialOutputPath).Trim()
    Assert-LauncherTest ($credentialRoundTrip -eq '|launcher-test-token') `
        'The voice host child received a credential, or lost the local event token.'
    Assert-LauncherTest ($env:ULTRON_LAUNCHER_TEST_API_KEY -eq 'not-a-real-key') `
        'Withheld credentials were not restored in the launcher after the child started.'
} finally {
    Remove-Item Env:ULTRON_LAUNCHER_TEST_API_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:ULTRON_LAUNCHER_TEST_PLAIN -ErrorAction SilentlyContinue
    Remove-Item Env:ULTRON_LOCAL_EVENT_TOKEN -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $envProjectRoot -Recurse -Force -ErrorAction SilentlyContinue
}

$currentProcess = [System.Diagnostics.Process]::GetCurrentProcess()
$fingerprint = Get-UltronProcessFingerprint -Process $currentProcess -Role 'test_process'
Assert-UltronProcessFingerprint -Process $currentProcess -Fingerprint ([PSCustomObject]$fingerprint)
$jsonFingerprint = [PSCustomObject](($fingerprint | ConvertTo-Json | ConvertFrom-Json))
Assert-UltronProcessFingerprint -Process $currentProcess -Fingerprint $jsonFingerprint

$forgedFingerprint = [PSCustomObject]@{
    role = 'test_process'
    pid = $currentProcess.Id
    executable_path = (Join-Path $repoRoot 'not-the-current-process.exe')
    started_at_utc = $fingerprint.started_at_utc
}
$rejectedForgedFingerprint = $false
try {
    Assert-UltronProcessFingerprint -Process $currentProcess -Fingerprint $forgedFingerprint
} catch {
    $rejectedForgedFingerprint = $true
}
Assert-LauncherTest $rejectedForgedFingerprint 'The stopper accepted a forged process fingerprint.'

# A supervisor may exit on stop intent before the verified tree stop reaches it.
$finishedChild = Start-Process -FilePath (Get-Command cmd.exe).Source -ArgumentList @('/d', '/c', 'exit 0') -WindowStyle Hidden -PassThru
try {
    Assert-LauncherTest ($finishedChild.WaitForExit(5000)) 'The harmless stop-race fixture did not exit.'
    Stop-VerifiedUltronProcessTree -Process $finishedChild -Role 'test process'
} finally { $finishedChild.Dispose() }

$startText = Get-Content -Raw -LiteralPath $startScript
$stopText = Get-Content -Raw -LiteralPath $stopScript
Assert-LauncherTest ($startText -match 'voice\.supervisor.{0,8}\$server\.Id') 'The launcher must pass its HUD process to the voice supervisor.'
Assert-LauncherTest ($startText -match 'voice-supervisor\.stop') 'The launcher must clear stale supervisor stop intent.'
Assert-LauncherTest ($stopText -match '(?s)# Validate every live PID.*?voice-supervisor\.stop.*?Stop-VerifiedUltronProcessTree -Process') 'A verified deliberate stop must notify the supervisor before stopping either process tree.'
Assert-LauncherTest ($startText -match 'Invoke-UltronChildProcess\s+`\s*\r?\n\s*-FilePath\s+\$nodeCommand\.Source') `
    'The HUD server must be launched directly through node.exe.'
Assert-LauncherTest ($startText -notmatch '(?mi)^\s*(event_token|token)\s*=') `
    'Launcher state must not persist the local event token.'
Assert-LauncherTest ($startText -notmatch 'New-ScheduledTask|Register-ScheduledTask|CurrentVersion\\Run') `
    'The manual launcher must not register Windows startup persistence.'
Assert-LauncherTest ($startText -notmatch "--speaker-name") `
    'A multi-word speaker identity must not be passed through Start-Process ArgumentList.'
Assert-LauncherTest ($startText -match 'ULTRON_SPEAKER_NAME') `
    'The launcher must hand the private speaker identity to the Python host through its environment.'
Assert-LauncherTest ($startText -match 'ULTRON_ACTIVATION_READY_FILE') `
    'The launcher must provide an activation readiness channel to the Python host.'
Assert-LauncherTest ($startText -match 'did not confirm session and microphone readiness') `
    'The launcher must fail unless the activation host explicitly reports readiness.'

Assert-LauncherTest ($startText -match '(?ms)activation\.err\.log''\)[\s`]+-WithoutCredentials') `
    'The voice host must be started without credential environment variables.'

$stopText = Get-Content -Raw -LiteralPath $stopScript
$lockOpenIndex = $stopText.IndexOf('[System.IO.File]::Open(')
$stateCheckIndex = $stopText.IndexOf('Test-Path -LiteralPath $statePath')
Assert-LauncherTest ($lockOpenIndex -ge 0 -and $stateCheckIndex -gt $lockOpenIndex) `
    'The stopper must acquire the launcher lock before checking launcher state.'

# Portable discovery never needs to run Python or inspect the owner's folders.
$discoveryRoot = Join-Path ([IO.Path]::GetTempPath()) ('ultron-discovery-' + [Guid]::NewGuid().ToString('N'))
$savedPythonSetting = $env:ULTRON_VOICE_PYTHON
$savedDataSetting = $env:ULTRON_DATA_DIR
try {
    $project = Join-Path $discoveryRoot 'project with spaces'
    $data = Join-Path $discoveryRoot 'ultron\data'
    $profile = Join-Path $discoveryRoot 'fake-profile'
    $paths = @(
        (Join-Path $project 'explicit\python.exe'),
        (Join-Path $discoveryRoot 'ultron\python-env\Scripts\python.exe'),
        (Join-Path $discoveryRoot 'ultron\python-env\python.exe'),
        (Join-Path $profile '.conda\envs\ultron-voice\python.exe'),
        (Join-Path $discoveryRoot 'path-python\python.exe')
    )
    foreach ($candidate in $paths) {
        [void][IO.Directory]::CreateDirectory((Split-Path $candidate))
        [IO.File]::WriteAllText($candidate, '')
    }
    [IO.File]::WriteAllText((Join-Path $project '.env.local'), "ULTRON_DATA_DIR='../ultron/data'`nULTRON_VOICE_PYTHON='explicit/python.exe'`n")
    $env:ULTRON_VOICE_PYTHON = $paths[-1]
    $env:ULTRON_DATA_DIR = 'ignored-environment-folder'
    for ($index = 0; $index -lt $paths.Count; $index++) {
        $chosen = Resolve-UltronVoicePython -ProjectRoot $project -UserProfile $profile -PathPython $paths[-1]
        Assert-LauncherTest ($chosen -eq $paths[$index]) "Portable Python precedence failed at step $index."
        if ($index -eq 0) {
            [IO.File]::WriteAllText((Join-Path $project '.env.local'), "ULTRON_DATA_DIR='../ultron/data'`n")
            Remove-Item Env:ULTRON_VOICE_PYTHON
        }
        [IO.File]::Delete($paths[$index])
    }
    $missingRefused = $false
    try { Resolve-UltronVoicePython -ProjectRoot $project -UserProfile $profile -PathPython '' | Out-Null }
    catch { $missingRefused = $_.Exception.Message -match 'ULTRON_VOICE_PYTHON' }
    Assert-LauncherTest $missingRefused 'Missing Python needs an actionable setting name.'
    # An explicit broken path must not silently switch to an unrelated PATH executable.
    $env:ULTRON_VOICE_PYTHON = 'missing-python.exe'
    $invalidRefused = $false
    try { Resolve-UltronVoicePython -ProjectRoot $project -UserProfile $profile -PathPython (Get-Process -Id $PID).Path | Out-Null }
    catch { $invalidRefused = $_.Exception.Message -match 'ULTRON_VOICE_PYTHON' }
    Assert-LauncherTest $invalidRefused 'Broken explicit Python configuration must fail closed.'
    $voiceToolText = [IO.File]::ReadAllText((Join-Path $repoRoot 'scripts\voice-tool.ps1'))
    Assert-LauncherTest ($voiceToolText -match 'Resolve-UltronVoicePython') 'Voice tools must use the shared discovery helper.'
    Assert-LauncherTest ($startText -notmatch 'F:\\ultron\\python-env') 'Launcher still contains the owner-specific drive literal.'
} finally {
    [Environment]::SetEnvironmentVariable('ULTRON_VOICE_PYTHON', $savedPythonSetting)
    [Environment]::SetEnvironmentVariable('ULTRON_DATA_DIR', $savedDataSetting)
    $resolved = [IO.Path]::GetFullPath($discoveryRoot)
    if ($resolved.StartsWith([IO.Path]::GetFullPath([IO.Path]::GetTempPath()), [StringComparison]::OrdinalIgnoreCase) -and (Split-Path $resolved -Leaf) -match '^ultron-discovery-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}

Write-Host 'Launcher lifecycle and portable Python discovery tests passed.'
