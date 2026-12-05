param(
    [string]$ProjectRoot = (Split-Path $PSScriptRoot -Parent),
    [string]$DataRoot = '',
    [switch]$Json,
    # For a strictly no-write report, including setup's default preview.
    [switch]$NoWriteProbe
)

. (Join-Path $PSScriptRoot 'install-autostart.ps1')

function Resolve-BakshiLocalPath {
    param([string]$Path, [string]$Base)
    if (-not $Path -or $Path.StartsWith('\\') -or $Path.Contains('::')) { throw 'Use a local Windows drive path.' }
    if (-not [IO.Path]::IsPathRooted($Path)) { $Path = Join-Path $Base $Path }
    $resolved = [IO.Path]::GetFullPath($Path)
    if ($resolved -notmatch '^[a-zA-Z]:\\') { throw 'Use a local Windows drive path.' }
    $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($resolved))
    if ($drive.DriveType -eq 'Network') { throw 'Network drives are not supported by this local setup tool.' }
    return $resolved
}

function Get-BakshiSetupContext {
    param([string]$ProjectRoot, [string]$DataRoot, [hashtable]$Hooks = @{})
    $root = Resolve-BakshiLocalPath $ProjectRoot (Get-Location).Path
    $settings = @{}
    $environment = [Environment]::GetEnvironmentVariables()
    if ($Hooks.ContainsKey('Environment')) { $environment = $Hooks.Environment }
    foreach ($name in $environment.Keys) { $settings[[string]$name] = [string]$environment[$name] }
    $envFile = Join-Path $root '.env.local'
    if (Test-Path -LiteralPath $envFile -PathType Leaf) {
        foreach ($line in [IO.File]::ReadAllLines($envFile)) {
            if ($line.Trim().StartsWith('#') -or -not $line.Contains('=')) { continue }
            $pair = $line -split '=', 2
            $name = $pair[0].Trim().TrimStart([char]0xfeff)
            if ($name -notmatch '^[a-zA-Z_][a-zA-Z0-9_]*$') { continue }
            $value = $pair[1].Trim()
            if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) { $value = $value.Substring(1, $value.Length - 2) }
            $settings[$name] = $value
        }
    }
    if (-not $DataRoot) { $DataRoot = $settings.BAKSHI_DATA_DIR }
    if (-not $DataRoot) { $DataRoot = '.bakshi' }
    $data = Resolve-BakshiLocalPath $DataRoot $root
    $modelRoot = $settings.BAKSHI_VOICE_MODEL_DIR
    if (-not $modelRoot) { $modelRoot = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.cache\bakshi-voice\models' }
    $modelRoot = Resolve-BakshiLocalPath $modelRoot $root
    $python = $settings.BAKSHI_VOICE_PYTHON
    if (-not $python) {
        $python = Join-Path (Split-Path $data -Parent) 'python-env\Scripts\python.exe'
        $conda = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.conda\envs\bakshi-voice\python.exe'
        if (-not (Test-Path -LiteralPath $python) -and (Test-Path -LiteralPath $conda)) { $python = $conda }
    }
    $python = Resolve-BakshiLocalPath $python $root
    $model = $settings.BAKSHI_VOICE_STT_MODEL
    if (-not $model) { $model = 'small' }
    $secrets = @($settings.Keys | Where-Object { $_ -match 'KEY|TOKEN|SECRET|PASSWORD' } | ForEach-Object { $settings[$_] } | Where-Object { $_ })
    # Retain inherited secrets for redaction even when the file overrides them.
    $secrets += @($environment.Keys | Where-Object { $_ -match 'KEY|TOKEN|SECRET|PASSWORD' } | ForEach-Object { [string]$environment[$_] } | Where-Object { $_ })
    return @{ Root = $root; Data = $data; Models = $modelRoot; Python = $python; Model = $model; Settings = $settings; Secrets = $secrets }
}

function ConvertTo-BakshiProcessArgument {
    param([string]$Value)
    # Windows CRT quoting; no shell evaluation. Always quote, including empty args.
    return '"' + ([regex]::Replace([regex]::Replace($Value, '(\\*)"', '$1$1\"'), '(\\+)$', '$1$1')) + '"'
}

function Invoke-BakshiSetupProcess {
    param([string]$File, [string[]]$Arguments, [int]$TimeoutSeconds = 20, [string]$WorkingDirectory, [hashtable]$Hooks = @{}, [switch]$AllowNetwork)
    if ($Hooks.ContainsKey('Run')) { return & $Hooks.Run $File $Arguments $TimeoutSeconds $WorkingDirectory }
    $process = [Diagnostics.Process]::new()
    try {
        $info = [Diagnostics.ProcessStartInfo]::new()
        $info.FileName = $File
        $info.Arguments = ($Arguments | ForEach-Object { ConvertTo-BakshiProcessArgument $_ }) -join ' '
        if ([IO.Path]::GetFileName($File) -ieq 'cmd.exe') {
            # cmd uses different /c quoting from CRT programs such as Python.
            if ($Arguments.Count -ne 4 -or ($Arguments[0..2] -join ' ') -ne '/d /s /c') { throw 'Unsupported shell invocation.' }
            $info.Arguments = '/d /s /c ' + $Arguments[3]
        }
        $info.UseShellExecute = $false; $info.CreateNoWindow = $true
        $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
        $info.WorkingDirectory = $WorkingDirectory
        foreach ($name in @($info.EnvironmentVariables.Keys)) {
            if ($name -match 'KEY|TOKEN|SECRET|PASSWORD|^NODE_OPTIONS$|^PYTHONPATH$|^PYTHONSTARTUP$') { $info.EnvironmentVariables.Remove($name) }
        }
        $info.EnvironmentVariables['PYTHONDONTWRITEBYTECODE'] = '1'
        if (-not $AllowNetwork) {
            $info.EnvironmentVariables['HF_HUB_OFFLINE'] = '1'
            $info.EnvironmentVariables['TRANSFORMERS_OFFLINE'] = '1'
        }
        $process.StartInfo = $info
        [void]$process.Start()
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
            # Never kill a process. The caller reports that it might still be running.
            return @{ ExitCode = -1; Output = ''; TimedOut = $true }
        }
        if (-not $stdout.Wait(1000) -or -not $stderr.Wait(1000)) { return @{ ExitCode = -1; Output = ''; TimedOut = $true } }
        return @{ ExitCode = $process.ExitCode; Output = $stdout.Result; TimedOut = $false }
    } catch {
        # Native errors can include paths or credentials; do not echo raw exceptions.
        return @{ ExitCode = -1; Output = ''; TimedOut = $false }
    } finally { $process.Dispose() }
}

function Find-BakshiSetupCommand {
    param([string]$Name, [hashtable]$Hooks = @{})
    if ($Hooks.ContainsKey('FindCommand')) { return & $Hooks.FindCommand $Name }
    $command = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return $command.Source }
    return $null
}

function Test-BakshiSetupElevated {
    param([hashtable]$Hooks = @{})
    if ($Hooks.ContainsKey('Elevated')) { return & $Hooks.Elevated }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    try { return ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
    finally { $identity.Dispose() }
}

function Get-BakshiMachineReport {
    param($Context, [hashtable]$Hooks = @{})
    if ($Hooks.ContainsKey('Machine')) { return & $Hooks.Machine }
    # OS metadata only. No HTTP requests, audio streams, or changes to Windows.
    $dataLiteral = $Context.Data.Replace("'", "''")
    $rootLiteral = $Context.Root.Replace("'", "''")
    $probe = @'
$ErrorActionPreference = 'Stop'
$result = @{ Port = 'unknown'; PortKnown = $false; BakshiRoot = ''; Antivirus = @(); AntivirusKnown = $false }
try {
    $connections = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq 3000)
    $result.PortKnown = $true
    $result.Port = 'free'
    if ($connections.Count) {
        $result.Port = 'other'
        $statePath = Join-Path '__DATA__' 'runtime\processes.json'
        if (Test-Path -LiteralPath $statePath) {
            $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
            # Any Bakshi sharing this data folder counts (e.g. the release copy), as long
            # as its server fingerprint verifies. ConvertFrom-Json may already have parsed
            # the timestamp as DateTime, so compare instants, not strings (see stop-bakshi).
            if ($state.project_root -and $state.server -and $state.server.pid) {
                $server = Get-Process -Id ([int]$state.server.pid) -ErrorAction Stop
                if ($state.server.started_at_utc -is [DateTime]) { $expectedStart = $state.server.started_at_utc.ToUniversalTime() }
                else { $expectedStart = [DateTimeOffset]::Parse([string]$state.server.started_at_utc, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).UtcDateTime }
                $sameStart = [Math]::Abs(($server.StartTime.ToUniversalTime() - $expectedStart).TotalSeconds) -le 1
                if ($server.Path -and ($server.Path -ieq [string]$state.server.executable_path) -and $sameStart) {
                    $allMatch = $true
                    foreach ($connection in $connections) {
                        $current = [int]$connection.OwningProcess
                        $matched = $false
                        for ($i = 0; $i -lt 6 -and $current -gt 0; $i++) {
                            if ($current -eq $server.Id) { $matched = $true; break }
                            $current = [int](Get-CimInstance Win32_Process -Filter "ProcessId=$current").ParentProcessId
                        }
                        if (-not $matched) { $allMatch = $false }
                    }
                    if ($allMatch) { $result.Port = 'bakshi'; $result.BakshiRoot = [string]$state.project_root }
                }
            }
        }
    }
} catch { }
try {
    $result.Antivirus = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | Select-Object -ExpandProperty displayName)
    $result.AntivirusKnown = $true
} catch { }
$result | ConvertTo-Json -Compress
'@
    $probe = $probe.Replace('__DATA__', $dataLiteral).Replace('__ROOT__', $rootLiteral)
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($probe))
    $result = Invoke-BakshiSetupProcess (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') @('-NoProfile','-NonInteractive','-EncodedCommand',$encoded) 12 $Context.Root $Hooks
    if ($result.ExitCode -eq 0) { try { return $result.Output | ConvertFrom-Json } catch { } }
    return @{ Port = 'unknown'; PortKnown = $false; Antivirus = @(); AntivirusKnown = $false }
}

function Test-BakshiModelAsset {
    param([string]$Path, [string]$Kind, [long]$Minimum, [hashtable]$Hooks = @{})
    if ($Hooks.ContainsKey('Model')) { return & $Hooks.Model $Path $Kind $Minimum }
    if ($Kind -eq 'directory') { return (Test-Path -LiteralPath $Path -PathType Container) }
    return ((Test-Path -LiteralPath $Path -PathType Leaf) -and (Get-Item -LiteralPath $Path).Length -ge $Minimum)
}

function Get-BakshiDoctorReport {
    param([string]$ProjectRoot, [string]$DataRoot = '', [switch]$NoWriteProbe, [hashtable]$Hooks = @{})
    $ErrorActionPreference = 'Stop'
    $context = Get-BakshiSetupContext $ProjectRoot $DataRoot $Hooks
    $checks = [Collections.Generic.List[object]]::new()
    function Add-DoctorCheck {
        param([string]$Name, [string]$Status, [string]$Message, [string]$Fix = '')
        # Redact before returning any report object, not just before printing it.
        $fields = @($Name, $Message, $Fix)
        for ($i = 0; $i -lt $fields.Count; $i++) {
            foreach ($secret in $context.Secrets) { $fields[$i] = $fields[$i].Replace($secret, '[redacted]') }
            $fields[$i] = $fields[$i] -replace '[\x00-\x1f\x7f]', ' '
        }
        $checks.Add([pscustomobject]@{ name = $fields[0]; status = $Status; message = $fields[1]; fix = $fields[2] })
    }
    $platform = @{ Windows = ($env:OS -eq 'Windows_NT'); Version = [Environment]::OSVersion.Version.ToString(); PowerShell = $PSVersionTable.PSVersion.Major }
    if ($Hooks.ContainsKey('Platform')) { $platform = & $Hooks.Platform }
    if ($platform.Windows -and [version]$platform.Version -ge [version]'10.0.10240') { Add-DoctorCheck windows OK 'Windows 10/11 kernel detected.' }
    else { Add-DoctorCheck windows FAIL 'Windows 10/11 required.' 'Use a supported Windows 10/11 PC.' }
    if ($platform.PowerShell -ge 5) { Add-DoctorCheck powershell OK 'PowerShell 5 or newer.' }
    else { Add-DoctorCheck powershell FAIL 'PowerShell is too old.' 'Use Windows PowerShell 5.1 or newer.' }
    $spacePaths = [ordered]@{ project = $context.Root; data = $context.Data }
    $modelDrive = [IO.Path]::GetPathRoot($context.Models)
    if ($modelDrive -notin @([IO.Path]::GetPathRoot($context.Root), [IO.Path]::GetPathRoot($context.Data))) {
        $spacePaths.Add('model', $context.Models)
    }
    foreach ($item in $spacePaths.GetEnumerator()) {
        $checkName = $item.Key + '-space'
        try {
            if ($Hooks.ContainsKey('Disk')) { $free = & $Hooks.Disk $item.Value }
            else {
                $freeBytes = ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($item.Value))).AvailableFreeSpace
                # PowerShell can return null when the property getter fails.
                if ($null -eq $freeBytes) { throw 'Drive unavailable.' }
                $free = $freeBytes / 1GB
            }
            if ($free -lt 10) { Add-DoctorCheck $checkName WARN ('{0:N1} GB free; below 10 GB.' -f $free) 'Free space or select a larger local drive before installing models.' }
            else { Add-DoctorCheck $checkName OK ('{0:N1} GB free.' -f $free) }
        } catch { Add-DoctorCheck $checkName FAIL 'Drive unavailable.' 'Connect the configured drive or correct the folder path.' }
    }
    if (Test-Path -LiteralPath (Join-Path $context.Root '.env.local') -PathType Leaf) { Add-DoctorCheck env OK '.env.local present; values are not displayed.' }
    else { Add-DoctorCheck env FAIL '.env.local missing.' 'Run scripts\setup-bakshi.ps1 -Apply to copy .env.example, then fill it privately.' }
    $provider = $context.Settings.BAKSHI_LLM_PROVIDER
    $keyNames = @{ gemini='GEMINI_API_KEY'; openai='OPENAI_API_KEY'; anthropic='ANTHROPIC_API_KEY'; openrouter='OPENROUTER_API_KEY'; 'openai-compatible'='BAKSHI_LLM_COMPAT_API_KEY' }
    if ($provider -in @('local','disabled')) { Add-DoctorCheck provider WARN "Provider $provider selected; no cloud key required." 'Use gemini plus GEMINI_API_KEY for cloud conversation, or configure the selected local endpoint.' }
    elseif ($provider -and $keyNames.ContainsKey($provider)) {
        Add-DoctorCheck provider OK "Provider $provider configured (not an API connectivity test)."
        $keyName = $keyNames[$provider]
        if (-not [string]::IsNullOrWhiteSpace($context.Settings[$keyName])) { Add-DoctorCheck provider-key OK "$keyName present." }
        else { Add-DoctorCheck provider-key FAIL "$keyName missing." "Set $keyName privately in .env.local; never paste it into chat or source control." }
    } else { Add-DoctorCheck provider FAIL 'BAKSHI_LLM_PROVIDER missing or unsupported.' 'Set BAKSHI_LLM_PROVIDER in .env.local; supported names are listed in .env.example.' }
    $node = Find-BakshiSetupCommand 'node.exe' $Hooks
    $nodeResult = $null
    if ($node) { $nodeResult = Invoke-BakshiSetupProcess $node @('--version') 8 $context.Root $Hooks }
    if ($nodeResult -and $nodeResult.ExitCode -eq 0 -and $nodeResult.Output.Trim() -match '^v(\d+)\.\d+\.\d+$' -and [int]$Matches[1] -ge 24) { Add-DoctorCheck node OK ('Node ' + $nodeResult.Output.Trim() + '.') }
    else { Add-DoctorCheck node FAIL 'Node 24+ missing, too old, or probe failed.' 'Install Node.js 24 LTS from https://nodejs.org/en/download, reopen PowerShell, and retry.' }
    try {
        $manifest = [IO.File]::ReadAllText((Join-Path $context.Root 'package.json')) | ConvertFrom-Json
        $next = [IO.File]::ReadAllText((Join-Path $context.Root 'node_modules\next\package.json')) | ConvertFrom-Json
        if ($next.version -ne $manifest.dependencies.next) { throw 'mismatch' }
        foreach ($group in @($manifest.dependencies,$manifest.devDependencies)) {
            foreach ($dependency in $group.PSObject.Properties) {
                if ($dependency.Value -notmatch '^\d+\.\d+\.\d+$') { continue }
                if ($dependency.Name -notmatch '^(@[a-z0-9._-]+/)?[a-z0-9._-]+$') { throw 'Invalid dependency name.' }
                $installed = [IO.File]::ReadAllText((Join-Path $context.Root ('node_modules\' + $dependency.Name + '\package.json'))) | ConvertFrom-Json
                if ($installed.version -ne $dependency.Value) { throw 'Dependency version mismatch.' }
            }
        }
        Add-DoctorCheck node-packages OK ('Next.js ' + $next.version + ' and exact dependency pins match package.json (ranges not evaluated).')
    } catch { Add-DoctorCheck node-packages FAIL 'Next.js dependencies missing or do not match package.json.' 'Run scripts\setup-bakshi.ps1 -Apply (npm ci when package-lock.json exists).' }
    $pythonProbe = @'
import importlib, importlib.metadata, json, sys
r = dict(python='.'.join(map(str,sys.version_info[:3])), packages={}, imports_ok=True, devices_ok=False, microphones=[], speakers=[])
for module, distribution in [('faster_whisper','faster-whisper'),('numpy','numpy'),('sounddevice','sounddevice'),('soundfile','soundfile'),('sherpa_onnx','sherpa-onnx')]:
    try:
        importlib.import_module(module)
        r['packages'][distribution] = importlib.metadata.version(distribution)
    except Exception:
        r['imports_ok'] = False
try:
    r['packages']['sherpa-onnx-bin'] = importlib.metadata.version('sherpa-onnx-bin')
except Exception:
    pass
try:
    import sounddevice as sd
    for d in sd.query_devices():
        if d['max_input_channels'] > 0: r['microphones'].append(d['name'])
        if d['max_output_channels'] > 0: r['speakers'].append(d['name'])
    r['devices_ok'] = True
except Exception:
    pass
print(json.dumps(r))
'@
    $pythonData = $null
    if (Test-Path -LiteralPath $context.Python -PathType Leaf) {
        $result = Invoke-BakshiSetupProcess $context.Python @('-I','-B','-c',$pythonProbe) 25 $context.Root $Hooks
        if ($result.ExitCode -eq 0) { try { $pythonData = $result.Output | ConvertFrom-Json } catch { } }
    }
    if ($pythonData -and $pythonData.python -match '^3\.12\.\d+$') { Add-DoctorCheck python OK ('Python ' + $pythonData.python + '.') }
    else { Add-DoctorCheck python FAIL 'Configured Python unavailable, not 3.12.x, or probe timed out.' 'Install Python 3.12 from https://www.python.org/downloads/windows/; run setup -Apply and set BAKSHI_VOICE_PYTHON to its executable. A timed-out probe may still be running; inspect it before retrying.' }
    $pins = @{}
    foreach ($requirements in @('requirements-stage2.txt','requirements-stage3.txt')) {
        $path = Join-Path $context.Root ('voice\' + $requirements)
        if (Test-Path -LiteralPath $path) {
            foreach ($line in [IO.File]::ReadAllLines($path)) { if ($line -match '^([\w-]+)==([\d.]+)\s*$') { $pins[$Matches[1]] = $Matches[2] } }
        }
    }
    $badPackages = @()
    foreach ($name in @('faster-whisper','numpy','sounddevice','soundfile','sherpa-onnx') + @($pins.Keys | Where-Object { $_ -eq 'sherpa-onnx-bin' })) {
        if (-not $pins[$name] -or -not $pythonData -or $pythonData.packages.$name -ne $pins[$name]) { $badPackages += $name }
    }
    if ($pythonData -and $pythonData.imports_ok -and $badPackages.Count -eq 0) { Add-DoctorCheck python-packages OK 'Required voice imports and pinned package versions match.' }
    else { Add-DoctorCheck python-packages FAIL 'Voice imports or pinned versions missing/mismatched.' 'Run scripts\setup-bakshi.ps1 -Apply to install voice/requirements-stage3.txt in the selected Python environment.' }
    foreach ($kind in @('microphones','speakers')) {
        $names = @()
        if ($pythonData) { $names = @($pythonData.$kind | Where-Object { $_ } | Select-Object -Unique) }
        if ($pythonData -and $pythonData.devices_ok -and $names.Count) { Add-DoctorCheck $kind OK ($names -join '; ') }
        else { Add-DoctorCheck $kind FAIL 'No usable device names returned; no audio was captured or played.' 'Connect a microphone/speaker, check Windows Settings > System > Sound and microphone permissions, then retry.' }
    }
    $whisperPresent = $false
    if ($context.Model -in @('base','small','medium','large-v3-turbo','distil-large-v3')) {
        if ($Hooks.ContainsKey('Model')) { $whisperPresent = Test-BakshiModelAsset $context.Models 'whisper' 1000000 $Hooks }
        elseif (Test-Path -LiteralPath $context.Models -PathType Container) {
            foreach ($cache in @(Get-ChildItem -LiteralPath $context.Models -Directory -Filter ('models--*--faster-whisper-' + $context.Model))) {
                $snapshots = Join-Path $cache.FullName 'snapshots'
                if (-not (Test-Path -LiteralPath $snapshots)) { continue }
                foreach ($snapshot in @(Get-ChildItem -LiteralPath $snapshots -Directory)) {
                    if ((Test-BakshiModelAsset (Join-Path $snapshot.FullName 'model.bin') file 1000000) -and (Test-BakshiModelAsset (Join-Path $snapshot.FullName 'config.json') file 2) -and (Test-BakshiModelAsset (Join-Path $snapshot.FullName 'tokenizer.json') file 2)) { $whisperPresent = $true }
                }
            }
        }
    }
    if ($whisperPresent) { Add-DoctorCheck stt-model OK ('Selected faster-whisper ' + $context.Model + ' assets present; not loaded or accuracy-tested.') }
    else { Add-DoctorCheck stt-model FAIL 'Selected faster-whisper cache missing/incomplete or model unsupported.' 'Set BAKSHI_VOICE_MODEL_DIR and BAKSHI_VOICE_STT_MODEL correctly; run setup -Apply -DownloadModels.' }
    $newKokoro = 'sherpa-onnx\kokoro-multi-lang-v1_0'
    $oldKokoro = 'sherpa-onnx\kokoro-en-v0_19'
    # Match the voice host's selection, then validate the whole selected bundle.
    # A partial v1.0 with both selection files still shadows an installed v0.19.
    # Build asset paths even when the configured drive is disconnected.
    $prefersV1 = (Test-BakshiModelAsset ([IO.Path]::Combine($context.Models, "$newKokoro\model.onnx")) file 0 $Hooks) -and
                 (Test-BakshiModelAsset ([IO.Path]::Combine($context.Models, "$newKokoro\lexicon-us-en.txt")) file 0 $Hooks)
    $kokoroRoot = if ($prefersV1) { $newKokoro } else { $oldKokoro }
    $v1Fix = 'Complete the reviewed Kokoro v1.0 bundle in BAKSHI_VOICE_MODEL_DIR before starting voice.'
    $legacyFix = 'Run setup -Apply -DownloadModels after checking BAKSHI_VOICE_MODEL_DIR.'
    $assets = @(
        @('silero','sherpa-onnx\silero_vad.onnx','file',200000),
        @('kokoro-model',"$kokoroRoot\model.onnx",'file',$(if ($prefersV1) { 1 } else { 300000000 })),
        @('kokoro-voices',"$kokoroRoot\voices.bin",'file',$(if ($prefersV1) { 1 } else { 5000000 })),
        @('kokoro-tokens',"$kokoroRoot\tokens.txt",'file',$(if ($prefersV1) { 1 } else { 500 })),
        @('kokoro-license',"$kokoroRoot\LICENSE",'file',1000),
        @('kokoro-language',"$kokoroRoot\espeak-ng-data",'directory',0)
    )
    if ($prefersV1) { $assets += ,@('kokoro-lexicon',"$kokoroRoot\lexicon-us-en.txt",'file',1) }
    $kokoroReady = $true
    foreach ($asset in $assets) {
        if (Test-BakshiModelAsset ([IO.Path]::Combine($context.Models, $asset[1])) $asset[2] $asset[3] $Hooks) { Add-DoctorCheck $asset[0] OK 'Expected asset present.' }
        elseif ($prefersV1 -and $asset[0] -eq 'kokoro-license') {
            Add-DoctorCheck $asset[0] WARN ('Missing or incomplete ' + $asset[1] + '.') 'Review the v1.0 source license before redistributing the model.'
        }
        else {
            $fix = $legacyFix
            if ($asset[0] -like 'kokoro-*') {
                $kokoroReady = $false
                if ($prefersV1) { $fix = $v1Fix }
            }
            Add-DoctorCheck $asset[0] FAIL ('Missing or incomplete ' + $asset[1] + '.') $fix
        }
    }
    if ($prefersV1 -and $kokoroReady) { Add-DoctorCheck kokoro-version OK 'Kokoro v1.0 multilingual voice assets present; not loaded or playback-tested.' }
    elseif ($prefersV1) { Add-DoctorCheck kokoro-version FAIL 'Kokoro v1.0 is selected but incomplete; voice will not fall back automatically.' $v1Fix }
    elseif ($kokoroReady) { Add-DoctorCheck kokoro-version WARN 'Kokoro v1.0 is not selected; using the older English-only voice model.' }
    else { Add-DoctorCheck kokoro-version FAIL 'No usable Kokoro voice model bundle found.' $legacyFix }
    if (-not (Test-Path -LiteralPath $context.Data -PathType Container)) { Add-DoctorCheck data-directory FAIL 'Data directory missing.' 'Connect its drive, or run scripts\setup-bakshi.ps1 -Apply to create it.' }
    elseif ($NoWriteProbe) { Add-DoctorCheck data-directory WARN 'Data directory exists; writability intentionally not tested (no-write mode).' 'Run doctor without -NoWriteProbe only when a temporary write/delete probe is permitted.' }
    else {
        $probePath = Join-Path $context.Data ('.bakshi-doctor-' + [Guid]::NewGuid().ToString('N') + '.tmp')
        $created = $false
        try {
            $stream = [IO.File]::Open($probePath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
            $created = $true; $stream.Dispose()
            [IO.File]::Delete($probePath); $created = $false
            Add-DoctorCheck data-directory OK 'Data directory writable; temporary probe removed.'
        } catch { Add-DoctorCheck data-directory FAIL 'Data directory not writable or temporary probe could not be removed.' 'Check folder permissions and drive health; remove only the .bakshi-doctor-*.tmp file created by this run if left behind.' }
        finally { if ($created) { try { [IO.File]::Delete($probePath) } catch { } } }
    }
    $machine = Get-BakshiMachineReport $context $Hooks
    if ($machine.PortKnown -and $machine.Port -eq 'free') { Add-DoctorCheck port-3000 OK 'Port 3000 is free.' }
    elseif ($machine.PortKnown -and $machine.Port -eq 'bakshi') {
        $where = ''
        if ($machine.BakshiRoot) { $where = ' (started from ' + $machine.BakshiRoot + ')' }
        Add-DoctorCheck port-3000 OK ('Port 3000 belongs to the fingerprint-verified running Bakshi server' + $where + '.')
    }
    else { Add-DoctorCheck port-3000 FAIL 'Port 3000 occupied by an unverified process, or OS inspection unavailable.' 'Inspect port 3000 in Windows Resource Monitor. Do not terminate unknown processes; resolve the conflict before starting Bakshi.' }
    $gpu = Find-BakshiSetupCommand 'nvidia-smi.exe' $Hooks
    $gpuResult = $null
    if ($gpu) { $gpuResult = Invoke-BakshiSetupProcess $gpu @('--query-gpu=name','--format=csv,noheader') 8 $context.Root $Hooks }
    if ($gpuResult -and $gpuResult.ExitCode -eq 0 -and $gpuResult.Output.Trim()) { Add-DoctorCheck gpu OK ($gpuResult.Output.Trim() + '; CUDA inference not tested.') }
    else { Add-DoctorCheck gpu WARN 'NVIDIA GPU probe unavailable; CPU speech may be slower.' 'Use CPU mode, or install the official NVIDIA driver and follow the existing voice GPU setup guide.' }
    if (Find-BakshiSetupCommand 'tailscale.exe' $Hooks) { Add-DoctorCheck tailscale OK 'Tailscale executable found; connectivity not tested.' }
    else { Add-DoctorCheck tailscale WARN 'Optional Tailscale not installed.' 'Skip for local-only use; install from https://tailscale.com/download only if remote access is wanted.' }
    $autostartHooks = if ($Hooks.ContainsKey('Autostart')) { $Hooks.Autostart } else { @{} }
    switch (Get-BakshiAutostartStatus $context.Root $autostartHooks) {
        On { Add-DoctorCheck autostart OK 'On for this account; sign-in launch not tested.' }
        Off { Add-DoctorCheck autostart OK 'Off (opt-in).' }
        ReleaseMissing { Add-DoctorCheck autostart WARN 'A sign-in task exists, but its release launcher is missing.' }
        Unverified { Add-DoctorCheck autostart WARN 'A same-name task exists but did not match this release and account.' }
        default { Add-DoctorCheck autostart WARN 'Windows sign-in task status could not be read.' }
    }
    $avNames = @($machine.Antivirus | Where-Object { $_ -and $_ -notmatch '^(Microsoft |Windows )Defender' })
    if ($avNames.Count) { Add-DoctorCheck antivirus WARN ('Third-party antivirus: ' + ($avNames -join '; ') + '. Some products block unsigned electron.exe.') 'Review the exact executable and source yourself. If trusted, use your antivirus vendor instructions for a narrowly scoped allow rule; never disable protection.' }
    elseif ($machine.AntivirusKnown) { Add-DoctorCheck antivirus OK 'No third-party antivirus reported by Windows Security Center.' }
    else { Add-DoctorCheck antivirus WARN 'Windows Security Center antivirus query unavailable.' 'Check Windows Security manually if the desktop island fails to start; do not disable protection.' }
    $failed = @($checks | Where-Object status -eq FAIL).Count
    return [pscustomobject]@{ checks = @($checks.ToArray()); exitCode = [int]($failed -gt 0) }
}

function Write-BakshiDoctorReport {
    param($Report, [switch]$Json)
    if ($Json) { return ($Report | ConvertTo-Json -Depth 5) }
    foreach ($check in $Report.checks) {
        $line = '[' + $check.status + '] ' + $check.name + ': ' + $check.message
        if ($check.fix) { $line += ' Fix: ' + $check.fix }
        Write-Output $line
    }
    $multilingual = $Report.checks | Where-Object name -eq 'kokoro-version'
    if ($multilingual) {
        if ($multilingual.status -eq 'OK') { Write-Output 'Hindi and extra voices: installed (playback not tested).' }
        else { Write-Output 'Hindi and extra voices: not installed or incomplete (add with setup -Apply -DownloadModels -MultiLangVoice, about 350 MB).' }
    }
    $ok = @($Report.checks | Where-Object status -eq OK).Count
    $warn = @($Report.checks | Where-Object status -eq WARN).Count
    $fail = @($Report.checks | Where-Object status -eq FAIL).Count
    Write-Output "Summary: $ok OK, $warn WARN, $fail FAIL. Exit $($Report.exitCode)."
    if ($fail -eq 0) {
        Write-Output 'All required checks passed. Start Bakshi with: npm run bakshi:start'
        return
    }

    Write-Output 'Next steps:'
    $failedChecks = @($Report.checks | Where-Object { $_.status -eq 'FAIL' -and $_.fix })
    $orderedChecks = $failedChecks | Sort-Object {
        switch -Regex ($_.name) {
            '^node$' { 1; break }
            '^python$' { 2; break }
            '^(node|python)-packages$' { 3; break }
            '^(env|provider|provider-key)$' { 4; break }
            '^(stt-model|silero|kokoro-)' { 5; break }
            '^(microphone|speaker)$' { 6; break }
            default { 7 }
        }
    }
    $seen = @{}
    $step = 0
    foreach ($check in $orderedChecks) {
        # The detailed line above retains any secondary sentences or caveats.
        $fix = ($check.fix -split '(?<=\.)\s+', 2)[0].Trim()
        if (-not $fix -or $seen.ContainsKey($fix)) { continue }
        $seen[$fix] = $true
        $step++
        Write-Output "$step. $fix"
        if ($step -eq 5) { break }
    }
    Write-Output 'Then run: npm run bakshi:start'
}

if ($MyInvocation.InvocationName -ne '.') {
    try {
        $report = Get-BakshiDoctorReport -ProjectRoot $ProjectRoot -DataRoot $DataRoot -NoWriteProbe:$NoWriteProbe
        Write-BakshiDoctorReport -Report $report -Json:$Json
        exit $report.exitCode
    } catch {
        $report = [pscustomobject]@{ checks = @([pscustomobject]@{ name='configuration'; status='FAIL'; message='Cannot inspect local configuration safely.'; fix='Check local drive paths and file permissions; UNC/network paths are not supported.' }); exitCode=1 }
        Write-BakshiDoctorReport -Report $report -Json:$Json
        exit 1
    }
}
