param(
    [ValidateRange(1, 65535)]
    [int]$Port = 3000,
    [string]$SpeakerName = '',
    [int]$MicrophoneDevice = -1,
    [int]$OutputDevice = -1,
    [ValidateSet(1, 2)]
    [int]$ClapCount = 2,
    [switch]$OpenOnly,
    [switch]$Production,
    # Bind Next.js to the Tailscale IPv4 address only (never 0.0.0.0). Requires Tailscale installed.
    [switch]$Tailscale
)

function Test-LoopbackPortInUse {
    param(
        [int]$Port = 3000,
        [int]$TimeoutMilliseconds = 300
    )

    $endpoints = @(
        @([System.Net.Sockets.AddressFamily]::InterNetwork, [System.Net.IPAddress]::Loopback),
        @([System.Net.Sockets.AddressFamily]::InterNetworkV6, [System.Net.IPAddress]::IPv6Loopback)
    )
    foreach ($endpoint in $endpoints) {
        $client = [System.Net.Sockets.TcpClient]::new($endpoint[0])
        try {
            $connection = $client.ConnectAsync($endpoint[1], $Port)
            if ($connection.Wait($TimeoutMilliseconds) -and $client.Connected) {
                return $true
            }
        } catch {
            # A refused or unavailable address means this address is free.
        } finally {
            $client.Dispose()
        }
    }
    return $false
}

function Remove-DuplicateProcessEnvironmentKeys {
    # Start-Process rejects inherited environment blocks containing keys that
    # differ only by case (for example Path and PATH). Some hosts create such a
    # block, so normalize it around child launch. Effective values are restored;
    # Windows may canonicalize a duplicated key's casing in this short-lived host.
    $environment = [System.Environment]::GetEnvironmentVariables()
    $groups = @{}
    foreach ($keyObject in $environment.Keys) {
        $key = [string]$keyObject
        $normalized = $key.ToUpperInvariant()
        if (-not $groups.ContainsKey($normalized)) { $groups[$normalized] = @() }
        $groups[$normalized] += @{ name = $key; value = [string]$environment[$keyObject] }
    }

    $snapshots = @()
    foreach ($entries in $groups.Values) {
        if ($entries.Count -le 1) { continue }
        $snapshots += ,@($entries)
        foreach ($entry in $entries | Select-Object -Skip 1) {
            [System.Environment]::SetEnvironmentVariable($entry.name, $null, 'Process')
        }
    }
    return ,$snapshots
}

function Restore-DuplicateProcessEnvironmentKeys {
    param([object[]]$Snapshots)

    foreach ($entries in $Snapshots) {
        foreach ($entry in $entries) {
            [System.Environment]::SetEnvironmentVariable($entry.name, $null, 'Process')
        }
        foreach ($entry in $entries) {
            [System.Environment]::SetEnvironmentVariable($entry.name, $entry.value, 'Process')
        }
    }
}

function Invoke-BakshiChildProcess {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][object[]]$ArgumentList,
        [Parameter(Mandatory = $true)][string]$WorkingDirectory,
        [Parameter(Mandatory = $true)][string]$StandardOutputPath,
        [Parameter(Mandatory = $true)][string]$StandardErrorPath,
        # Start the child without any credential-like environment variables.
        [switch]$WithoutCredentials
    )

    $withheld = @{}
    if ($WithoutCredentials) {
        foreach ($entry in @(Get-ChildItem Env:)) {
            if (Test-BakshiCredentialName -Name $entry.Name) {
                $withheld[$entry.Name] = $entry.Value
                Remove-Item -LiteralPath "Env:$($entry.Name)" -ErrorAction SilentlyContinue
            }
        }
    }
    $snapshots = @(Remove-DuplicateProcessEnvironmentKeys)
    try {
        return Start-Process -FilePath $FilePath `
            -ArgumentList $ArgumentList `
            -WorkingDirectory $WorkingDirectory `
            -WindowStyle Hidden `
            -RedirectStandardOutput $StandardOutputPath `
            -RedirectStandardError $StandardErrorPath `
            -PassThru
    } finally {
        Restore-DuplicateProcessEnvironmentKeys -Snapshots $snapshots
        foreach ($name in $withheld.Keys) {
            Set-Item -LiteralPath "Env:$name" -Value $withheld[$name]
        }
    }
}

function Get-BakshiProcessFingerprint {
    param(
        [Parameter(Mandatory = $true)]
        [System.Diagnostics.Process]$Process,
        [Parameter(Mandatory = $true)]
        [string]$Role
    )

    $Process.Refresh()
    if ($Process.HasExited) {
        throw "The $Role process exited before launcher state could be recorded."
    }

    try {
        $executablePath = $Process.Path
        $startedAt = $Process.StartTime.ToUniversalTime().ToString('o')
    } catch {
        throw "The $Role process fingerprint could not be read safely."
    }

    return @{
        role = $Role
        pid = $Process.Id
        executable_path = [System.IO.Path]::GetFullPath($executablePath)
        started_at_utc = $startedAt
    }
}

function Stop-NewBakshiProcessTree {
    param([System.Diagnostics.Process]$Process)

    if (-not $Process) { return }
    $Process.Refresh()
    if ($Process.HasExited) { return }

    & taskkill.exe /PID $Process.Id /T /F 2>&1 | Out-Null
    try { $Process.WaitForExit(5000) | Out-Null } catch { }
}

function Get-BakshiTailscaleIPv4 {
    $tailscale = Get-Command tailscale.exe -ErrorAction SilentlyContinue
    if (-not $tailscale) {
        throw 'Tailscale is not installed or not on PATH. Install Tailscale on this PC and phone first.'
    }
    $ip = (& $tailscale.Source 'ip' '-4' 2>$null | Select-Object -First 1).Trim()
    if ($ip -notmatch '^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.\d{1,3}\.\d{1,3}$') {
        throw "Tailscale IPv4 was not available ($ip). Sign in to Tailscale and retry."
    }
    return $ip
}

function Test-BakshiCredentialName {
    # Names that look like credentials. They are never copied from .env.local
    # into the launcher's environment (Next.js reads that file itself), and they
    # are withheld from the voice host, which has no use for cloud keys.
    param([Parameter(Mandatory = $true)][string]$Name)
    if ($Name -eq 'BAKSHI_LOCAL_EVENT_TOKEN') { return $false }
    return $Name -match '(?i)(API_?KEY|SECRET|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL|(^|_)TOKEN$)'
}

function Import-BakshiLocalEnvironment {
    param([Parameter(Mandatory = $true)][string]$ProjectRoot)

    $envPath = Join-Path $ProjectRoot '.env.local'
    if (-not (Test-Path -LiteralPath $envPath -PathType Leaf)) { return }

    foreach ($rawLine in Get-Content -LiteralPath $envPath) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith('#')) { continue }
        $separator = $line.IndexOf('=')
        if ($separator -lt 1) { continue }
        $name = $line.Substring(0, $separator).Trim().TrimStart([char]0xFEFF)
        $value = $line.Substring($separator + 1).Trim()
        if ($value.StartsWith('"') -and $value.EndsWith('"') -and $value.Length -ge 2) {
            $value = $value.Substring(1, $value.Length - 2)
        } elseif ($value.StartsWith("'") -and $value.EndsWith("'") -and $value.Length -ge 2) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        if ($name -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { continue }
        if (Test-BakshiCredentialName -Name $name) { continue }
        Set-Item -Path "Env:$name" -Value $value
    }
}

function Resolve-BakshiDataDir {
    param([Parameter(Mandatory = $true)][string]$ProjectRoot)

    $configured = $env:BAKSHI_DATA_DIR
    if (-not $configured -or -not $configured.Trim()) {
        return (Join-Path $ProjectRoot '.bakshi')
    }
    $configured = $configured.Trim()
    if ([System.IO.Path]::IsPathRooted($configured)) {
        return [System.IO.Path]::GetFullPath($configured)
    }
    return [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot $configured))
}

function Resolve-BakshiVoicePython {
    param(
        [Parameter(Mandatory = $true)][string]$ProjectRoot,
        [string]$UserProfile = $env:USERPROFILE,
        [AllowEmptyString()][string]$PathPython
    )

    $ProjectRoot = [IO.Path]::GetFullPath($ProjectRoot)
    $configured = $env:BAKSHI_VOICE_PYTHON
    $dataSetting = $env:BAKSHI_DATA_DIR
    $envFile = Join-Path $ProjectRoot '.env.local'
    if (Test-Path -LiteralPath $envFile -PathType Leaf) {
        foreach ($rawLine in [IO.File]::ReadAllLines($envFile)) {
            $pair = $rawLine -split '=', 2
            $name = $pair[0].Trim().TrimStart([char]0xFEFF)
            if ($pair.Count -ne 2 -or $name -notin @('BAKSHI_VOICE_PYTHON','BAKSHI_DATA_DIR')) { continue }
            $value = $pair[1].Trim()
            if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) { $value = $value.Substring(1, $value.Length - 2) }
            if ($name -eq 'BAKSHI_VOICE_PYTHON') { $configured = $value } else { $dataSetting = $value }
        }
    }
    # Match Resolve-BakshiDataDir without changing the caller's process environment.
    if (-not $dataSetting -or -not $dataSetting.Trim()) { $data = Join-Path $ProjectRoot '.bakshi' }
    elseif ([IO.Path]::IsPathRooted($dataSetting.Trim())) { $data = [IO.Path]::GetFullPath($dataSetting.Trim()) }
    else { $data = [IO.Path]::GetFullPath((Join-Path $ProjectRoot $dataSetting.Trim())) }
    if ($configured -and $configured.Trim()) {
        $configured = $configured.Trim()
        if (-not [IO.Path]::IsPathRooted($configured)) { $configured = Join-Path $ProjectRoot $configured }
        if (-not (Test-Path -LiteralPath $configured -PathType Leaf)) {
            throw 'Configured Bakshi voice Python is missing. Connect its drive or correct BAKSHI_VOICE_PYTHON in .env.local.'
        }
        return [IO.Path]::GetFullPath($configured)
    }
    $parent = Split-Path ([IO.Path]::GetFullPath($data).TrimEnd('\','/')) -Parent
    $candidates = @(
        (Join-Path $parent 'python-env\Scripts\python.exe'),
        (Join-Path $parent 'python-env\python.exe')
    )
    if ($UserProfile) { $candidates += Join-Path $UserProfile '.conda\envs\bakshi-voice\python.exe' }
    if (-not $PSBoundParameters.ContainsKey('PathPython')) {
        $command = Get-Command python.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($command) { $PathPython = $command.Source }
    }
    if ($PathPython) { $candidates += $PathPython }
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { return [IO.Path]::GetFullPath($candidate) }
    }
    throw 'Bakshi voice Python was not found. Set BAKSHI_VOICE_PYTHON in .env.local to the reviewed Python 3.12 environment executable; see docs/SETUP.md.'
}

function Start-Bakshi {
    param(
        [ValidateRange(1, 65535)]
        [int]$Port = 3000,
        [string]$SpeakerName = '',
        [int]$MicrophoneDevice = -1,
        [int]$OutputDevice = -1,
        [ValidateSet(1, 2)]
        [int]$ClapCount = 2,
        [switch]$OpenOnly,
        [switch]$Production,
        [switch]$Tailscale
    )

    $ErrorActionPreference = 'Stop'
    $projectRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot)).TrimEnd('\', '/')
    # Settings or folders still under the product's old name would start Bakshi
    # without its memory, keys or voice login; stop and say how to move them.
    & { param($root) . (Join-Path $PSScriptRoot 'migrate-old-name.ps1'); Assert-NoOldNameLeftovers -ProjectRoot $root } $projectRoot
    Import-BakshiLocalEnvironment -ProjectRoot $projectRoot
    $dataDir = Resolve-BakshiDataDir -ProjectRoot $projectRoot
    $runtimeRoot = Join-Path $dataDir 'runtime'
    if ($dataDir -match '^([A-Za-z]):\\' -and -not (Test-Path -LiteralPath ($Matches[1] + ':\'))) {
        throw "Bakshi data drive is missing ($dataDir). Attach the Expansion SSD (or fix BAKSHI_DATA_DIR) and retry."
    }
    if ($env:BAKSHI_VOICE_MODEL_DIR -and -not (Test-Path -LiteralPath $env:BAKSHI_VOICE_MODEL_DIR)) {
        throw "Bakshi voice model directory is missing ($($env:BAKSHI_VOICE_MODEL_DIR)). Attach Expansion or fix BAKSHI_VOICE_MODEL_DIR."
    }
    $statePath = Join-Path $runtimeRoot 'processes.json'
    $lockPath = Join-Path $runtimeRoot 'launcher.lock'
    $nextCli = Join-Path $projectRoot 'node_modules\next\dist\bin\next'

    if (-not (Test-Path -LiteralPath $nextCli -PathType Leaf)) {
        throw 'Next.js dependencies are missing. Install the repository dependencies first.'
    }

    $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $nodeCommand -or -not (Test-Path -LiteralPath $nodeCommand.Source -PathType Leaf)) {
        throw 'Node.js was not found on PATH.'
    }

    $voicePython = Resolve-BakshiVoicePython -ProjectRoot $projectRoot

    New-Item -ItemType Directory -Path $runtimeRoot -Force | Out-Null
    try {
        $launcherLock = [System.IO.File]::Open(
            $lockPath,
            [System.IO.FileMode]::OpenOrCreate,
            [System.IO.FileAccess]::ReadWrite,
            [System.IO.FileShare]::None
        )
    } catch {
        throw 'Another Bakshi start or stop operation is already in progress.'
    }

    $server = $null
    $activation = $null
    $tokenBytes = $null
    $eventToken = $null
    $stateTemporaryPath = $null
    $activationReadyPath = Join-Path $runtimeRoot ("activation-ready.{0}.signal" -f [Guid]::NewGuid().ToString('N'))
    $normalizedSpeakerName = $SpeakerName.Trim()
    $hadPreviousToken = Test-Path Env:BAKSHI_LOCAL_EVENT_TOKEN
    $previousToken = $env:BAKSHI_LOCAL_EVENT_TOKEN
    $hadPreviousBaseUrl = Test-Path Env:BAKSHI_LOCAL_BASE_URL
    $previousBaseUrl = $env:BAKSHI_LOCAL_BASE_URL
    $bindHost = 'localhost'
    if ($Tailscale) {
        $bindHost = Get-BakshiTailscaleIPv4
    }
    $baseUrl = "http://${bindHost}:$Port"
    $hadPreviousSpeakerName = Test-Path Env:BAKSHI_SPEAKER_NAME
    $previousSpeakerName = $env:BAKSHI_SPEAKER_NAME
    $hadPreviousReadyFile = Test-Path Env:BAKSHI_ACTIVATION_READY_FILE
    $previousReadyFile = $env:BAKSHI_ACTIVATION_READY_FILE

    try {
        if (Test-Path -LiteralPath $statePath -PathType Leaf) {
            try {
                $oldState = Get-Content -Raw -LiteralPath $statePath | ConvertFrom-Json
            } catch {
                throw 'Bakshi launcher state is malformed. Inspect it before starting another instance.'
            }

            $recordedPids = @()
            if ($oldState.server -and $oldState.server.pid) { $recordedPids += [int]$oldState.server.pid }
            if ($oldState.activation -and $oldState.activation.pid) { $recordedPids += [int]$oldState.activation.pid }
            if ($oldState.server_pid) { $recordedPids += [int]$oldState.server_pid }
            if ($oldState.activation_pid) { $recordedPids += [int]$oldState.activation_pid }
            $live = @($recordedPids | Select-Object -Unique | Where-Object {
                $_ -gt 0 -and (Get-Process -Id $_ -ErrorAction SilentlyContinue)
            })
            if ($live.Count -gt 0) {
                throw 'Bakshi launcher state references a live process. Run scripts\stop-bakshi.ps1 first.'
            }
            Remove-Item -LiteralPath $statePath -Force
        }

        if (-not $Tailscale -and (Test-LoopbackPortInUse -Port $Port)) {
            throw "TCP port $Port already has a loopback listener. Choose another port with -Port."
        }

        $nextCommand = 'dev'
        if ($Production) {
            if (-not (Test-Path -LiteralPath (Join-Path $projectRoot '.next\BUILD_ID') -PathType Leaf)) {
                throw 'Production mode needs a build. Run npm run build first, or start without -Production.'
            }
            $nextCommand = 'start'
        }

        foreach ($logName in @('server.out.log', 'server.err.log', 'activation.out.log', 'activation.err.log')) {
            $logPath = Join-Path $runtimeRoot $logName
            if (Test-Path -LiteralPath $logPath -PathType Leaf) {
                Remove-Item -LiteralPath $logPath -Force
            }
        }

        $tokenBytes = New-Object byte[] 32
        $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($tokenBytes) } finally { $random.Dispose() }
        $eventToken = [Convert]::ToBase64String($tokenBytes)
        $env:BAKSHI_LOCAL_EVENT_TOKEN = $eventToken
        $env:BAKSHI_LOCAL_BASE_URL = $baseUrl

        # Launch Node directly so the stored PID owns the complete Next.js tree,
        # rather than pointing at a short-lived next.cmd wrapper.
        # Hostname is localhost OR the Tailscale IPv4 — never 0.0.0.0.
        $server = Invoke-BakshiChildProcess `
            -FilePath $nodeCommand.Source `
            -ArgumentList @("`"$nextCli`"", $nextCommand, '--hostname', $bindHost, '--port', $Port) `
            -WorkingDirectory $projectRoot `
            -StandardOutputPath (Join-Path $runtimeRoot 'server.out.log') `
            -StandardErrorPath (Join-Path $runtimeRoot 'server.err.log')

        $ready = $false
        foreach ($attempt in 1..40) {
            $server.Refresh()
            if ($server.HasExited) { throw 'Bakshi HUD server exited during startup.' }
            try {
                $readyEvent = @{
                    name = 'voice.listening'
                    timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
                    payload = @{ active = $false }
                } | ConvertTo-Json -Compress
                $response = Invoke-WebRequest `
                    -Uri "$baseUrl/api/interaction" `
                    -Method Post `
                    -Headers @{ Authorization = "Bearer $eventToken" } `
                    -ContentType 'application/json' `
                    -Body $readyEvent `
                    -UseBasicParsing `
                    -TimeoutSec 1
                if ($response.StatusCode -eq 200) { $ready = $true; break }
            } catch {
                Start-Sleep -Milliseconds 250
            }
        }
        if (-not $ready) {
            throw 'Bakshi HUD did not become ready with the launcher event token.'
        }

        # Speaker identity and the readiness channel travel in the inherited
        # process environment. Start-Process joins ArgumentList strings, which
        # can split a multi-word identity or a repository path containing spaces.
        if ($normalizedSpeakerName) {
            $env:BAKSHI_SPEAKER_NAME = $normalizedSpeakerName
        }
        $env:BAKSHI_ACTIVATION_READY_FILE = $activationReadyPath

        $supervisorStop = Join-Path $runtimeRoot 'voice-supervisor.stop'
        if (Test-Path -LiteralPath $supervisorStop) { Remove-Item -LiteralPath $supervisorStop -Force }
        $activationArguments = @('-m', 'voice.supervisor', $server.Id)
        if ($MicrophoneDevice -ge 0) { $activationArguments += @('--microphone-device', $MicrophoneDevice) }
        if ($OutputDevice -ge 0) { $activationArguments += @('--output-device', $OutputDevice) }
        $activationArguments += @('--clap-count', $ClapCount)
        if ($OpenOnly) { $activationArguments += '--open-only' }
        $activation = Invoke-BakshiChildProcess `
            -FilePath $voicePython `
            -ArgumentList $activationArguments `
            -WorkingDirectory $projectRoot `
            -StandardOutputPath (Join-Path $runtimeRoot 'activation.out.log') `
            -StandardErrorPath (Join-Path $runtimeRoot 'activation.err.log') `
            -WithoutCredentials

        $activationReady = $false
        foreach ($attempt in 1..80) {
            $activation.Refresh()
            if ($activation.HasExited) {
                throw 'Bakshi activation host exited before session and microphone readiness.'
            }
            if (Test-Path -LiteralPath $activationReadyPath -PathType Leaf) {
                $activationReady = $true
                break
            }
            Start-Sleep -Milliseconds 250
        }
        if (-not $activationReady) {
            throw 'Bakshi activation host did not confirm session and microphone readiness.'
        }

        # Catch a detector that fails immediately after opening the device.
        Start-Sleep -Milliseconds 200
        $activation.Refresh()
        if ($activation.HasExited -or -not (Test-Path -LiteralPath $activationReadyPath -PathType Leaf)) {
            throw 'Bakshi activation host exited immediately after becoming ready.'
        }
        Remove-Item -LiteralPath $activationReadyPath -Force

        $state = @{
            schema_version = 1
            project_root = $projectRoot
            base_url = $baseUrl
            started_at = [DateTimeOffset]::Now.ToString('o')
            server = Get-BakshiProcessFingerprint -Process $server -Role 'hud_server'
            # The verified activation process owns the replaceable voice workers.
            activation = Get-BakshiProcessFingerprint -Process $activation -Role 'activation_host'
            # Retained for concise status inspection and old tooling compatibility.
            server_pid = $server.Id
            activation_pid = $activation.Id
        }
        $stateTemporaryPath = Join-Path $runtimeRoot ("processes.{0}.tmp" -f [Guid]::NewGuid().ToString('N'))
        $state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $stateTemporaryPath -Encoding UTF8
        Move-Item -LiteralPath $stateTemporaryPath -Destination $statePath
        $stateTemporaryPath = $null

        Write-Host "Bakshi is running at $baseUrl"
        Write-Host "HUD server PID: $($server.Id); activation host PID: $($activation.Id)"
        if ($Tailscale) {
            try {
                $mintBody = @{ label = 'phone' } | ConvertTo-Json -Compress
                $mintResponse = Invoke-WebRequest `
                    -Uri "$baseUrl/api/remote/device-token" `
                    -Method Post `
                    -Headers @{ Authorization = "Bearer $eventToken" } `
                    -ContentType 'application/json' `
                    -Body $mintBody `
                    -UseBasicParsing `
                    -TimeoutSec 5
                $minted = $mintResponse.Content | ConvertFrom-Json
                Write-Host ''
                Write-Host '=== DEVICE TOKEN (shown once; store on the phone) ==='
                Write-Host $minted.token
                Write-Host "Open $baseUrl on the phone browser and paste the token."
                Write-Host 'Bakshi stores only a hash of this token.'
                Write-Host '====================================================='
            } catch {
                Write-Host 'Tailscale HUD is up, but the device token could not be minted automatically. Use POST /api/remote/device-token from the PC.'
            }
        }
        Write-Host 'No Windows startup entry, service, or credential provider was installed.'
        Write-Host 'Run scripts\stop-bakshi.ps1 to stop both process trees.'
    } catch {
        Stop-NewBakshiProcessTree -Process $activation
        Stop-NewBakshiProcessTree -Process $server
        if ($stateTemporaryPath -and (Test-Path -LiteralPath $stateTemporaryPath -PathType Leaf)) {
            Remove-Item -LiteralPath $stateTemporaryPath -Force -ErrorAction SilentlyContinue
        }
        throw
    } finally {
        if ($hadPreviousBaseUrl) {
            $env:BAKSHI_LOCAL_BASE_URL = $previousBaseUrl
        } else {
            Remove-Item Env:BAKSHI_LOCAL_BASE_URL -ErrorAction SilentlyContinue
        }
        if ($hadPreviousToken) {
            $env:BAKSHI_LOCAL_EVENT_TOKEN = $previousToken
        } else {
            Remove-Item Env:BAKSHI_LOCAL_EVENT_TOKEN -ErrorAction SilentlyContinue
        }
        if ($hadPreviousSpeakerName) {
            $env:BAKSHI_SPEAKER_NAME = $previousSpeakerName
        } else {
            Remove-Item Env:BAKSHI_SPEAKER_NAME -ErrorAction SilentlyContinue
        }
        if ($hadPreviousReadyFile) {
            $env:BAKSHI_ACTIVATION_READY_FILE = $previousReadyFile
        } else {
            Remove-Item Env:BAKSHI_ACTIVATION_READY_FILE -ErrorAction SilentlyContinue
        }
        if ($activationReadyPath -and (Test-Path -LiteralPath $activationReadyPath -PathType Leaf)) {
            Remove-Item -LiteralPath $activationReadyPath -Force -ErrorAction SilentlyContinue
        }
        if ($tokenBytes) { [Array]::Clear($tokenBytes, 0, $tokenBytes.Length) }
        $eventToken = $null
        $normalizedSpeakerName = $null
        if ($launcherLock) { $launcherLock.Dispose() }
    }
}

if ($MyInvocation.InvocationName -ne '.') {
    Start-Bakshi @PSBoundParameters
}
