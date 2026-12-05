$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$doctorScript = Join-Path $repoRoot 'scripts\bakshi-doctor.ps1'
$setupScript = Join-Path $repoRoot 'scripts\setup-bakshi.ps1'
$script:passed = 0
function Assert-SetupTest {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
    $script:passed++
}
foreach ($file in @($doctorScript, $setupScript)) {
    Assert-SetupTest (Test-Path -LiteralPath $file) "Missing setup component: $file"
    $errorsFound = @()
    [Management.Automation.Language.Parser]::ParseFile($file, [ref]$null, [ref]$errorsFound) | Out-Null
    Assert-SetupTest ($errorsFound.Count -eq 0) "Syntax errors in $file"
}
. $doctorScript
. $setupScript
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('bakshi-setup-test-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixture | Out-Null
try {
    $project = Join-Path $fixture 'project with spaces'
    $data = Join-Path $fixture 'private data'
    $python = Join-Path $fixture 'python-env\Scripts\python.exe'
    New-Item -ItemType Directory -Path $project,$data,(Split-Path $python), (Join-Path $project 'node_modules\next'),(Join-Path $project 'voice') -Force | Out-Null
    [IO.File]::WriteAllText($python, '')
    [IO.File]::WriteAllText((Join-Path $project 'package.json'), '{"dependencies":{"next":"16.4.5"}}')
    [IO.File]::WriteAllText((Join-Path $project 'node_modules\next\package.json'), '{"version":"16.4.5"}')
    [IO.File]::WriteAllText((Join-Path $project 'voice\requirements-stage3.txt'), "-r requirements-stage2.txt`nsherpa-onnx==1.13.5`n")
    [IO.File]::WriteAllText((Join-Path $project 'voice\requirements-stage2.txt'), "faster-whisper==1.2.1`nnumpy==2.5.2`nsounddevice==0.5.5`nsoundfile==0.14.0`n")
    $envPath = Join-Path $project '.env.local'
    $envText = "BAKSHI_DATA_DIR='$data'`nBAKSHI_VOICE_PYTHON='$python'`nBAKSHI_VOICE_MODEL_DIR=models`nBAKSHI_LLM_PROVIDER=gemini`nGEMINI_API_KEY=test-secret-value-123`n"
    [IO.File]::WriteAllText($envPath, $envText)
    [IO.File]::WriteAllText((Join-Path $project '.env.example'), "BAKSHI_LLM_PROVIDER=gemini`nGEMINI_API_KEY=`n")
    $hooks = @{
        Autostart = @{ Find = { $null } }
        Environment = @{}
        Platform = { @{ Windows = $true; Version = '10.0.22631'; PowerShell = 5 } }
        Disk = { param($path) 100 }
        FindCommand = { param($name) 'C:\fake\tool.exe' }
        Machine = { @{ Port = 'free'; Antivirus = @('Fake antivirus'); PortKnown = $true } }
        Model = { param($path,$kind,$minimum) $true }
        Run = {
            param($file,$arguments,$timeout,$working)
            if ($arguments -contains '--version') { return @{ ExitCode = 0; Output = 'v24.18.0' } }
            if ($arguments -contains '-c') {
                return @{ ExitCode = 0; Output = '{"python":"3.12.10","packages":{"faster-whisper":"1.2.1","numpy":"2.5.2","sounddevice":"0.5.5","soundfile":"0.14.0","sherpa-onnx":"1.13.5"},"imports_ok":true,"microphones":["Test mic"],"speakers":["Test speaker"],"devices_ok":true}' }
            }
            return @{ ExitCode = 0; Output = 'Test GPU' }
        }
        Elevated = { $false }
    }
    $healthy = Get-BakshiDoctorReport -ProjectRoot $project -DataRoot $data -Hooks $hooks
    $startup = $healthy.checks | Where-Object name -eq 'autostart'
    if ($startup.status -ne 'OK' -or $startup.message -notmatch 'Off') { throw 'Doctor did not report sign-in launch as Off.' }
    Assert-SetupTest ($healthy.exitCode -eq 0) 'Healthy fixture must exit 0.'
    Assert-SetupTest (@($healthy.checks | Where-Object status -eq 'FAIL').Count -eq 0) 'Healthy fixture has a FAIL.'
    $sharedSpaceChecks = @($healthy.checks | Where-Object name -like '*-space')
    Assert-SetupTest (($sharedSpaceChecks.name -join ',') -eq 'project-space,data-space') 'A shared model drive must not add a space check.'

    # An unused drive letter makes the separate-drive cases independent of the host's disks.
    $driveNames = [IO.DriveInfo]::GetDrives().Name
    $unusedDrive = 90..65 | ForEach-Object { '{0}:\' -f [char]$_ } | Where-Object { $_ -notin $driveNames } | Select-Object -First 1
    $separateModels = [IO.Path]::Combine($unusedDrive, 'model cache')
    try {
        [IO.File]::WriteAllText($envPath, $envText.Replace('BAKSHI_VOICE_MODEL_DIR=models', "BAKSHI_VOICE_MODEL_DIR='$separateModels'"))
        $diskHooks = $hooks.Clone()
        foreach ($status in @('WARN','OK')) {
            $modelFree = if ($status -eq 'WARN') { 9 } else { 10 }
            $diskHooks.Disk = {
                param($path)
                if ($path -eq $separateModels) { return $modelFree }
                return 100
            }.GetNewClosure()
            $diskReport = Get-BakshiDoctorReport $project $data -NoWriteProbe -Hooks $diskHooks
            $spaceChecks = @($diskReport.checks | Where-Object name -like '*-space')
            Assert-SetupTest (($spaceChecks.name -join ',') -eq 'project-space,data-space,model-space') 'A separate model drive needs exactly one additional space check.'
            $diskText = Write-BakshiDoctorReport $diskReport | Out-String
            Assert-SetupTest ($diskText.Contains("[$status] model-space:") -and $diskReport.exitCode -eq 0) "Expected $status for a model drive with $modelFree GiB free."
        }
        $sharedDataReport = Get-BakshiDoctorReport $project $unusedDrive -NoWriteProbe -Hooks $diskHooks
        Assert-SetupTest (@($sharedDataReport.checks | Where-Object name -eq 'model-space').Count -eq 0) 'The data drive must cover its model cache when the project is on another drive.'

        $diskHooks.Remove('Disk')
        $diskHooks.Remove('Model')
        $missingDriveReport = Get-BakshiDoctorReport $project $data -NoWriteProbe -Hooks $diskHooks
        $missingDriveCheck = $missingDriveReport.checks | Where-Object name -eq 'model-space'
        Assert-SetupTest ($missingDriveCheck.status -eq 'FAIL' -and $missingDriveCheck.fix -and $missingDriveReport.exitCode -eq 1) 'An unavailable model drive must produce an actionable failure.'
    } finally {
        [IO.File]::WriteAllText($envPath, $envText)
    }
    $kokoro = $healthy.checks | Where-Object name -eq 'kokoro-version'
    Assert-SetupTest ($kokoro.status -eq 'OK' -and $kokoro.message -match 'Kokoro v1\.0') 'Doctor must prefer healthy Kokoro v1.0 assets.'
    Assert-SetupTest (($healthy.checks | Where-Object name -eq 'kokoro-lexicon').status -eq 'OK') 'Doctor must check the v1.0 English lexicon.'
    foreach ($mode in @('new-only','old-only','missing','partial-preferred')) {
        $modelHooks = $hooks.Clone()
        $modelHooks.Model = {
            param($path,$kind,$minimum)
            if ($path -match 'kokoro-multi-lang-v1_0') {
                if ($mode -eq 'new-only') { return $path -notmatch 'LICENSE$' }
                if ($mode -eq 'partial-preferred') { return $path -notmatch 'voices\.bin$' }
                return $false
            }
            if ($path -match 'kokoro-en-v0_19') { return $mode -in @('old-only','partial-preferred') }
            return $true
        }.GetNewClosure()
        $probe = Get-BakshiDoctorReport -ProjectRoot $project -DataRoot $data -Hooks $modelHooks
        $kokoro = $probe.checks | Where-Object name -eq 'kokoro-version'
        switch ($mode) {
            'new-only' { Assert-SetupTest ($kokoro.status -eq 'OK' -and $probe.exitCode -eq 0) 'Complete v1.0 must work without legacy assets or a separate LICENSE file.' }
            'old-only' {
                Assert-SetupTest ($kokoro.status -eq 'WARN' -and $kokoro.message -match 'using the older English-only voice model' -and $probe.exitCode -eq 0) 'Older complete bundle must be a warning, not a failure.'
                Assert-SetupTest (($probe.checks | Where-Object name -eq 'kokoro-license').message -eq 'Expected asset present.') 'Legacy license check wording changed.'
            }
            'missing' { Assert-SetupTest ($kokoro.status -eq 'FAIL' -and $probe.exitCode -eq 1) 'Missing both models must fail.' }
            'partial-preferred' {
                Assert-SetupTest ($kokoro.status -eq 'FAIL' -and $probe.exitCode -eq 1) 'An incomplete but selected v1.0 must fail even with legacy assets present.'
                Assert-SetupTest (($probe.checks | Where-Object name -eq 'kokoro-voices').message -match 'kokoro-multi-lang-v1_0') 'Missing asset should identify the selected v1.0 bundle.'
            }
        }
    }
    Assert-SetupTest (@(Get-ChildItem -LiteralPath $data -Force).Count -eq 0) 'Doctor did not remove its own temp probe.'
    $json = Write-BakshiDoctorReport -Report $healthy -Json
    $parsed = $json | ConvertFrom-Json
    Assert-SetupTest ($parsed.checks.Count -gt 10) 'JSON checks missing.'
    foreach ($check in $parsed.checks) {
        foreach ($field in @('name','status','message','fix')) { Assert-SetupTest ($null -ne $check.$field) "Missing JSON field $field" }
    }
    $text = (Write-BakshiDoctorReport -Report $healthy | Out-String)
    Assert-SetupTest (($json + $text) -notmatch 'test-secret-value-123') 'Doctor exposed a key.'
    Assert-SetupTest ($text.TrimEnd().EndsWith('All required checks passed. Start Bakshi with: npm run bakshi:start')) 'Healthy doctor omitted the start instruction.'
    function New-DoctorStepFixture($Name, $Fix, $Status = 'FAIL') {
        [pscustomobject]@{name=$Name; status=$Status; message='Stubbed check'; fix=$Fix}
    }
    $nextStepsFixture = [pscustomobject]@{
        checks = @(
            (New-DoctorStepFixture microphone 'Connect a microphone.'),
            (New-DoctorStepFixture speaker 'Connect a microphone.'),
            (New-DoctorStepFixture silero 'Install the verified model.'),
            (New-DoctorStepFixture stt-model 'Install the verified model.'),
            (New-DoctorStepFixture env 'Fill the local configuration.'),
            (New-DoctorStepFixture python-packages 'Install the pinned packages.'),
            (New-DoctorStepFixture tailscale 'Ignore this optional fix.' WARN),
            (New-DoctorStepFixture python 'Install Python. Optional detail remains in the full report.'),
            (New-DoctorStepFixture node 'Install Node.js.')
        )
        exitCode = 1
    }
    $doctorText = @(Write-BakshiDoctorReport $nextStepsFixture)
    $expectedSteps = @(
        'Next steps:',
        '1. Install Node.js.',
        '2. Install Python.',
        '3. Install the pinned packages.',
        '4. Fill the local configuration.',
        '5. Install the verified model.',
        'Then run: npm run bakshi:start'
    )
    Assert-SetupTest (($doctorText[-7..-1] -join '|') -eq ($expectedSteps -join '|')) 'Doctor steps were out of order, duplicated, or not capped.'
    $micOnly = [pscustomobject]@{ checks=@($nextStepsFixture.checks[0],$nextStepsFixture.checks[1],$nextStepsFixture.checks[6]); exitCode=1 }
    $micText = @(Write-BakshiDoctorReport $micOnly)
    Assert-SetupTest (($micText[-3..-1] -join '|') -eq 'Next steps:|1. Connect a microphone.|Then run: npm run bakshi:start') 'Doctor should group mic/speaker fixes and skip warnings.'
    $otherFail = [pscustomobject]@{ checks=@((New-DoctorStepFixture port-3000 'Resolve the port conflict.')); exitCode=1 }
    Assert-SetupTest (@(Write-BakshiDoctorReport $otherFail)[-2] -eq '1. Resolve the port conflict.') 'Doctor omitted a required non-setup fix.'
    Assert-SetupTest ((Write-BakshiDoctorReport $nextStepsFixture -Json) -ceq ($nextStepsFixture | ConvertTo-Json -Depth 5)) 'Next steps changed the JSON format.'
    foreach ($case in @('env','key','node','python','model')) {
        $brokenHooks = $hooks.Clone()
        if ($case -eq 'env') { Move-Item -LiteralPath $envPath -Destination ($envPath + '.saved') }
        if ($case -eq 'key') { [IO.File]::WriteAllText($envPath, ($envText -replace 'test-secret-value-123','')) }
        if ($case -eq 'node') { $brokenHooks.Run = { param($file,$arguments,$timeout,$working) @{ ExitCode = 0; Output = 'v22.0.0' } } }
        if ($case -eq 'python') { [IO.File]::Move($python, $python + '.saved') }
        if ($case -eq 'model') { $brokenHooks.Model = { param($path,$kind,$minimum) $false } }
        try {
            $report = Get-BakshiDoctorReport -ProjectRoot $project -DataRoot $data -Hooks $brokenHooks
            $failures = @($report.checks | Where-Object status -eq 'FAIL')
            Assert-SetupTest ($report.exitCode -eq 1 -and $failures.Count -gt 0) "$case must fail."
            Assert-SetupTest (@($failures | Where-Object { -not $_.fix }).Count -eq 0) "$case needs a fix."
        } finally {
            if ($case -eq 'env') { Move-Item -LiteralPath ($envPath + '.saved') -Destination $envPath }
            if ($case -eq 'key') { [IO.File]::WriteAllText($envPath, $envText) }
            if ($case -eq 'python') { [IO.File]::Move($python + '.saved', $python) }
        }
    }
    $before = @(Get-ChildItem -LiteralPath $fixture -Recurse -Force | ForEach-Object { $_.FullName + ':' + $_.Length }) -join "`n"
    $savedEnv = [IO.File]::ReadAllText($envPath)
    $plan = Invoke-BakshiSetup -ProjectRoot $project -DataRoot $data -Hooks $hooks | Out-String
    $after = @(Get-ChildItem -LiteralPath $fixture -Recurse -Force | ForEach-Object { $_.FullName + ':' + $_.Length }) -join "`n"
    Assert-SetupTest ($before -eq $after) 'Plan-only setup changed files.'
    Assert-SetupTest ([IO.File]::ReadAllText($envPath) -eq $savedEnv) 'Setup overwrote .env.local.'
    Assert-SetupTest ($plan -notmatch 'test-secret-value-123') 'Setup printed a secret.'
    foreach ($fault in @('timeout','device','port','pins')) {
        $faultHooks = $hooks.Clone()
        if ($fault -eq 'timeout') { $faultHooks.Run = { @{ ExitCode=-1; Output='test-secret-value-123'; TimedOut=$true } } }
        if ($fault -eq 'device') { $faultHooks.Run = { param($f,$a) if ($a -contains '--version') { @{ExitCode=0;Output='v24.18.0'} } else { @{ExitCode=0;Output='{"python":"3.12.1","imports_ok":false,"devices_ok":false}'} } } }
        if ($fault -eq 'port') { $faultHooks.Machine = { @{ Port='other'; PortKnown=$true; Antivirus=@() } } }
        if ($fault -eq 'pins') { [IO.File]::WriteAllText((Join-Path $project 'voice\requirements-stage2.txt'), 'numpy==0.0.1') }
        try {
            $faultReport = Get-BakshiDoctorReport $project $data -Hooks $faultHooks
            Assert-SetupTest ($faultReport.exitCode -eq 1) "$fault was incorrectly marked healthy."
            Assert-SetupTest ((Write-BakshiDoctorReport $faultReport -Json) -notmatch 'test-secret-value-123') "$fault leaked native output."
        } finally {
            if ($fault -eq 'pins') { [IO.File]::WriteAllText((Join-Path $project 'voice\requirements-stage2.txt'), "faster-whisper==1.2.1`nnumpy==2.5.2`nsounddevice==0.5.5`nsoundfile==0.14.0`n") }
        }
    }
    # Even malicious device metadata and values inherited from the parent must be redacted.
    $privateHooks = $hooks.Clone()
    $privateHooks.Environment = @{ EXTRA_PASSWORD='private-inherited-value' }
    $privateHooks.Machine = { @{ Port='free'; PortKnown=$true; Antivirus=@('test-secret-value-123 private-inherited-value') } }
    $privateJson = Write-BakshiDoctorReport (Get-BakshiDoctorReport $project $data -Hooks $privateHooks) -Json
    Assert-SetupTest ($privateJson -notmatch 'test-secret-value-123|private-inherited-value') 'Metadata redaction failed.'
    # All actual install processes are stubbed; only temporary fixture files can change.
    $script:setupCalls = [Collections.Generic.List[object]]::new()
    $script:baseSetupRun = $hooks.Run
    $applyHooks = $hooks.Clone()
    $applyHooks.Run = {
        param($file,$arguments,$timeout,$working)
        $script:setupCalls.Add(@{file=$file; arguments=$arguments})
        if ($arguments -contains '-c' -and $arguments[-1] -like 'import sys;*') { return @{ExitCode=0;Output='3.12.10'} }
        return & $script:baseSetupRun $file $arguments $timeout $working
    }
    Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -Apply -Hooks $applyHooks | Out-Null
    Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains '-m' }).Count -eq 0) 'Healthy Apply unexpectedly installed or downloaded.'
    Assert-SetupTest ([IO.File]::ReadAllText($envPath) -eq $savedEnv) 'Apply modified existing environment settings.'
    $applyHooks.Model = { $false }
    $script:setupCalls.Clear()
    Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -Apply -Hooks $applyHooks | Out-Null
    Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains '-m' }).Count -eq 0) 'Models downloaded without -DownloadModels.'
    $script:setupCalls.Clear()
    Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -Apply -DownloadModels -Hooks $applyHooks | Out-Null
    Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains 'voice.stage2_stt_check' }).Count -eq 1) 'Explicit STT downloader not called exactly once.'
    Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains 'voice.download_stage3_models' }).Count -eq 1) 'Explicit VAD/TTS downloader not called exactly once.'
    Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains 'multi-lang' }).Count -eq 0) 'Default setup opted into multilingual download.'
    foreach ($switches in @(@{}, @{Apply=$true}, @{DownloadModels=$true})) {
        $script:setupCalls.Clear()
        $preview = Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -MultiLangVoice -Hooks $applyHooks @switches
        Assert-SetupTest (($preview -join " ") -match 'kokoro-multi-lang-v1_0.*350 MB') 'Multilingual setup preview did not name the download and size.'
        Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains '-m' }).Count -eq 0) 'Multilingual setup ran without both required switches.'
    }
    $script:setupCalls.Clear()
    Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -Apply -DownloadModels -MultiLangVoice -Hooks $applyHooks | Out-Null
    $multiCalls = @($script:setupCalls | Where-Object { $_.arguments -contains 'voice.download_stage3_models' })
    Assert-SetupTest ($multiCalls.Count -eq 1 -and $multiCalls[0].arguments[-2] -eq '--kokoro' -and $multiCalls[0].arguments[-1] -eq 'multi-lang') 'Multilingual setup did not request the optional bundle exactly once.'
    $englishHooks = $applyHooks.Clone()
    $englishHooks.Model = { param($path) $path -notlike '*kokoro-multi-lang-v1_0*' }
    $script:setupCalls.Clear()
    $englishOutput = Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -Apply -DownloadModels -MultiLangVoice -Hooks $englishHooks
    Assert-SetupTest (($englishOutput -join " ") -match 'Hindi and extra voices: not installed or incomplete') 'Doctor did not distinguish the English-only bundle.'
    Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains 'multi-lang' }).Count -eq 1) 'Healthy English setup prevented the opted-in download.'
    $script:setupCalls.Clear()
    $installedHooks = $applyHooks.Clone()
    $installedHooks.Model = $hooks.Model
    $installedOutput = Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -Apply -DownloadModels -MultiLangVoice -Hooks $installedHooks
    Assert-SetupTest (($installedOutput -join " ") -match 'Hindi and extra voices: installed') 'Doctor did not recognize installed multilingual voices.'
    Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains 'voice.download_stage3_models' }).Count -eq 0) 'Setup downloaded an already installed multilingual bundle.'
    # Setup must not replace dependencies while an application is using them.
    $busyHooks = $applyHooks.Clone(); $busyHooks.Machine = { @{Port='bakshi';PortKnown=$true;Antivirus=@()} }
    $blocked = $false
    try { Invoke-BakshiSetup $project $data -Apply -Hooks $busyHooks | Out-Null } catch { $blocked = $_.Exception.Message -match 'Stop Bakshi|port 3000' }
    Assert-SetupTest $blocked 'Apply must refuse a busy/unknown port.'
    # Real process boundary, harmless commands only: quote paths and strip inherited secrets.
    $stubFolder = Join-Path $fixture 'command with spaces'
    [void][IO.Directory]::CreateDirectory($stubFolder)
    $stubCommand = Join-Path $stubFolder 'npm.cmd'
    [IO.File]::WriteAllText($stubCommand, "@echo off`r`nif defined BAKSHI_SETUP_TEST_SECRET (echo leaked) else (echo isolated)`r`necho argument:%1`r`n")
    $previousSecret = [Environment]::GetEnvironmentVariable('BAKSHI_SETUP_TEST_SECRET')
    try {
        [Environment]::SetEnvironmentVariable('BAKSHI_SETUP_TEST_SECRET','test-secret-value-123')
        $cmdFile = Join-Path $env:SystemRoot 'System32\cmd.exe'
        $boundary = Invoke-BakshiSetupProcess $cmdFile @('/d','/s','/c',('""' + $stubCommand + '" ci"')) 5 $repoRoot
        Assert-SetupTest ($boundary.ExitCode -eq 0 -and $boundary.Output -match 'isolated' -and $boundary.Output -match 'argument:ci') 'npm.cmd process quoting or child credential isolation failed.'
    } finally { [Environment]::SetEnvironmentVariable('BAKSHI_SETUP_TEST_SECRET',$previousSecret) }
    $powershellExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $quoteProbe = 'param([string]$Value) Write-Output $Value'
    $quotePath = Join-Path $stubFolder 'arguments.ps1'
    [IO.File]::WriteAllText($quotePath, $quoteProbe)
    $argumentValue = 'value with spaces and trailing backslash\'
    $quoted = Invoke-BakshiSetupProcess $powershellExe @('-NoProfile','-File',$quotePath,$argumentValue) 5 $repoRoot
    Assert-SetupTest ($quoted.ExitCode -eq 0 -and $quoted.Output.Trim() -eq $argumentValue) 'Native argv quoting damaged a path with spaces or trailing backslashes.'
    $timed = Invoke-BakshiSetupProcess $powershellExe @('-NoProfile','-Command','Start-Sleep -Seconds 2') 1 $repoRoot
    Assert-SetupTest ($timed.TimedOut -and $timed.ExitCode -eq -1) 'External probe timeout was not enforced.'
    Start-Sleep -Seconds 2 # Own harmless timed-out probe exits naturally; never kill it.
    $copiedEnvHooks = $applyHooks.Clone(); $copiedEnvHooks.Model = $hooks.Model
    Move-Item -LiteralPath $envPath -Destination ($envPath + '.saved')
    try {
        Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -Apply -Hooks $copiedEnvHooks | Out-Null
        Assert-SetupTest ([IO.File]::ReadAllText($envPath) -eq [IO.File]::ReadAllText((Join-Path $project '.env.example'))) 'Missing env template was not copied exactly.'
    } finally { [IO.File]::Delete($envPath); Move-Item -LiteralPath ($envPath + '.saved') -Destination $envPath }
    # A broken Node install chooses ci with a lockfile, install without it;
    # neither path may enable dependency scripts or receive arbitrary arguments.
    $nextPath = Join-Path $project 'node_modules\next\package.json'
    $lockPath = Join-Path $project 'package-lock.json'
    foreach ($hasLock in @($true,$false)) {
        [IO.File]::WriteAllText($nextPath, '{"version":"0.0.1"}')
        if ($hasLock) { [IO.File]::WriteAllText($lockPath, '{}') }
        $script:setupCalls.Clear()
        Invoke-BakshiSetup $project $data -PythonEnv (Split-Path (Split-Path $python)) -Apply -Hooks $copiedEnvHooks | Out-Null
        $npmCalls = @($script:setupCalls | Where-Object { $_.arguments -contains '/c' })
        Assert-SetupTest ($npmCalls.Count -eq 1) 'Incorrect number of npm install actions.'
        $expectedVerb = ' install '
        if ($hasLock) { $expectedVerb = ' ci ' }
        Assert-SetupTest ($npmCalls[0].arguments[-1].Contains($expectedVerb) -and $npmCalls[0].arguments[-1].Contains('--ignore-scripts')) 'Incorrect npm install policy.'
        if ($hasLock) { [IO.File]::Delete($lockPath) }
    }
    [IO.File]::WriteAllText($nextPath, '{"version":"16.4.5"}')
    # New venv and pip are stubbed; a pre-existing unrelated folder must be refused.
    $newEnvironment = Join-Path $fixture 'new-python-env'
    $newHooks = $copiedEnvHooks.Clone()
    $newHooks.Run = {
        param($file,$arguments,$timeout,$working)
        $script:setupCalls.Add(@{file=$file;arguments=$arguments})
        if ($arguments -contains 'venv') {
            $scripts = Join-Path $arguments[-1] 'Scripts'
            [void][IO.Directory]::CreateDirectory($scripts)
            [IO.File]::WriteAllText((Join-Path $scripts 'python.exe'), '')
            [IO.File]::WriteAllText((Join-Path $arguments[-1] 'pyvenv.cfg'), 'version = 3.12.10')
            return @{ExitCode=0;Output=''}
        }
        if ($arguments -contains 'pip') { return @{ExitCode=0;Output=''} }
        if ($arguments -contains '-c' -and $arguments[-1] -like 'import sys;*') { return @{ExitCode=0;Output='3.12.10'} }
        return & $script:baseSetupRun $file $arguments $timeout $working
    }
    $script:setupCalls.Clear()
    Invoke-BakshiSetup $project $data -PythonEnv $newEnvironment -Apply -Hooks $newHooks | Out-Null
    Assert-SetupTest (Test-Path -LiteralPath (Join-Path $newEnvironment 'Scripts\python.exe')) 'New venv action was not completed.'
    Assert-SetupTest (@($script:setupCalls | Where-Object { $_.arguments -contains 'pip' }).Count -eq 1) 'Pinned requirements not installed in newly created venv.'
    $unrelatedEnvironment = Join-Path $fixture 'unrelated-folder'
    [void][IO.Directory]::CreateDirectory($unrelatedEnvironment)
    $refusedFolder = $false
    try { Invoke-BakshiSetup $project $data -PythonEnv $unrelatedEnvironment -Apply -Hooks $newHooks | Out-Null }
    catch { $refusedFolder = $_.Exception.Message -match 'nothing will be replaced' }
    Assert-SetupTest $refusedFolder 'An existing unrelated Python folder must not be overwritten.'
    Assert-SetupTest ([IO.File]::ReadAllText($envPath) -eq $savedEnv) 'New venv setup rewrote existing configuration.'
    $elevated = $hooks.Clone(); $elevated.Elevated = { $true }
    $refused = $false
    try { Invoke-BakshiSetup -ProjectRoot $project -DataRoot $data -Apply -Hooks $elevated | Out-Null }
    catch { $refused = $_.Exception.Message -match 'administrator|elevated' }
    Assert-SetupTest $refused 'Setup must refuse administrator execution.'
    Write-Host "Setup scripts: $script:passed assertions passed. No installs or downloads performed."
} finally {
    $resolved = [IO.Path]::GetFullPath($fixture)
    $temporary = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if ($resolved.StartsWith($temporary, [StringComparison]::OrdinalIgnoreCase) -and (Split-Path $resolved -Leaf) -match '^bakshi-setup-test-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
