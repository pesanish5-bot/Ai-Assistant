$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$reportScript = Join-Path $repoRoot 'scripts\bakshi-report.ps1'
$script:reportAssertions = 0
function Assert-ReportTest {
    param([bool]$Condition,[string]$Message)
    if (-not $Condition) { throw $Message }
    $script:reportAssertions++
}
Assert-ReportTest (Test-Path -LiteralPath $reportScript) 'Problem report script is missing.'
$parseErrors = @()
[Management.Automation.Language.Parser]::ParseFile($reportScript,[ref]$null,[ref]$parseErrors) | Out-Null
Assert-ReportTest ($parseErrors.Count -eq 0) 'Problem report has parser errors.'
. $reportScript
Add-Type -AssemblyName System.IO.Compression.FileSystem
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('bakshi-report-test-' + [Guid]::NewGuid().ToString('N'))
try {
    $project = Join-Path $fixture 'project'
    $data = Join-Path $fixture 'data'
    [void][IO.Directory]::CreateDirectory($project)
    foreach ($dir in @('runtime','state\journal','vault','models')) { [void][IO.Directory]::CreateDirectory((Join-Path $data $dir)) }
    [IO.File]::WriteAllText((Join-Path $project '.env.local'), "BAKSHI_DATA_DIR='$data'`nGEMINI_API_KEY=test-secret-abc123`nBAKSHI_SPEAKER_NAME=Test Person`nFIRST_SECRET=same-size-A`nSECOND_SECRET=same-size-B`n")
    [IO.File]::WriteAllText((Join-Path $project 'package.json'), '{"version":"0.1.2"}')
    [IO.File]::WriteAllText((Join-Path $project '.bakshi-release.json'), '{"version":"v0.1.2","note":"test-secret-abc123"}')
    $privateLine = 'Bearer abc.def C:\Users\someone\x C:\\Users\\someone\\x C:/Users/someone/x someone@example.com Test Person test-secret-abc123 same-size-A same-size-B ' + $env:USERNAME + ' ' + $env:COMPUTERNAME
    $lines = @(1..999 | ForEach-Object { 'line-' + $_ }) + @($privateLine)
    [IO.File]::WriteAllLines((Join-Path $data 'runtime\activation.out.log'), $lines)
    foreach ($name in @('voice-status.json','voice-benchmark.json','activation-control.json')) {
        [IO.File]::WriteAllText((Join-Path $data ('runtime\' + $name)), ('{"detail":' + ($privateLine | ConvertTo-Json -Compress) + '}'))
    }
    [IO.File]::WriteAllText((Join-Path $data 'state\quiet-mode.json'), '{"enabled":false}')
    foreach ($name in @('state\conversations.json','state\journal\private.jsonl','state\reminders.json','runtime\processes.json','vault\private.md','models\secret.bin','runtime\capture.wav')) {
        [IO.File]::WriteAllText((Join-Path $data $name), 'DO-NOT-INCLUDE')
    }
    $hooks = @{
        Environment = @{}
        Doctor = { param($root,$folder) [pscustomobject]@{ checks=@(@{name='python';status='OK';message='Python 3.12.13';fix=''},@{name='node';status='OK';message='Node v24.18.0';fix=''});exitCode=0 } }
        Metadata = { @{ appVersion='0.1.2'; note='test-secret-abc123 Test Person Bearer abc.def' } }
    }
    $before = @(Get-ChildItem -LiteralPath $fixture -Recurse -Force | ForEach-Object { $_.FullName + ':' + $_.Length }) -join "`n"
    $noProbes = $hooks.Clone(); $noProbes.Doctor = { throw 'Preview must not launch the doctor.' }; $noProbes.Metadata = { throw 'Preview must not launch metadata probes.' }
    $previewText = Invoke-BakshiReport -ProjectRoot $project -DataRoot $data -Preview -Hooks $noProbes | Out-String
    $after = @(Get-ChildItem -LiteralPath $fixture -Recurse -Force | ForEach-Object { $_.FullName + ':' + $_.Length }) -join "`n"
    Assert-ReportTest ($before -eq $after) 'Preview wrote files or created its output directory.'
    Assert-ReportTest ($previewText -match 'not present') 'Missing optional files must be explained.'
    Assert-ReportTest ($previewText -notmatch 'test-secret-abc123|Test Person') 'Preview exposed private values.'
    $result = Invoke-BakshiReport -ProjectRoot $project -DataRoot $data -Hooks $hooks
    Assert-ReportTest (Test-Path -LiteralPath $result.Path) 'Report ZIP missing.'
    Assert-ReportTest ($result.Size -gt 0) 'Report size missing.'
    Assert-ReportTest ((Split-Path $result.Path -Parent) -eq (Join-Path $data 'reports')) 'Wrong default report directory.'
    $zip = [IO.Compression.ZipFile]::OpenRead($result.Path)
    try {
        $expected = @('doctor.json','metadata.json','.bakshi-release.json','runtime/voice-status.json','runtime/voice-benchmark.json','runtime/activation-control.json','runtime/activation.out.log','state/quiet-mode.json','README.txt')
        Assert-ReportTest ($zip.Entries.Count -eq $expected.Count) 'Report included unexpected files.'
        foreach ($entry in $zip.Entries) {
            Assert-ReportTest ($entry.FullName -in $expected) 'Private/unexpected ZIP entry.'
            $reader = [IO.StreamReader]::new($entry.Open())
            try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }
            Assert-ReportTest ($text -notmatch 'test-secret-abc123|Test Person|abc\.def|someone@example\.com|DO-NOT-INCLUDE|same-size-[AB]') 'Secret or excluded content leaked into ZIP.'
            Assert-ReportTest ($text -notmatch 'C:[\\/]+Users[\\/]+someone') 'Profile path leaked into ZIP.'
            foreach ($identity in @($env:USERNAME,$env:COMPUTERNAME)) {
                $withoutMarkers = $text -replace '\[(redacted|email|user|computer)\]|%USERPROFILE%', ''
                if ($identity) { Assert-ReportTest ($withoutMarkers.IndexOf($identity,[StringComparison]::OrdinalIgnoreCase) -lt 0) 'Windows identity leaked into ZIP.' }
            }
            if ($entry.FullName -eq 'runtime/activation.out.log') {
                $tail = @($text.TrimEnd("`r","`n") -split '\r?\n')
                Assert-ReportTest ($tail.Count -eq 400 -and $tail[0] -eq 'line-601') 'Report must include only the last 400 lines.'
                Assert-ReportTest ($text.Contains('%USERPROFILE%') -and $text.Contains('[email]') -and $text.Contains('Bearer [redacted]')) 'Required redaction placeholders missing.'
            }
            if ($entry.FullName.EndsWith('.json')) { $null = $text | ConvertFrom-Json }
            if ($entry.FullName -eq 'README.txt') { Assert-ReportTest ($text -match 'not present' -and $text -match 'excluded') 'README did not explain missing and excluded data.' }
        }
    } finally { $zip.Dispose() }
    $second = Invoke-BakshiReport -ProjectRoot $project -DataRoot $data -Hooks $hooks
    Assert-ReportTest ($second.Path -ne $result.Path -and (Test-Path -LiteralPath $result.Path)) 'A second report overwrote the first.'
    Assert-ReportTest (@(Get-ChildItem -LiteralPath (Join-Path $data 'reports') -Filter '*.tmp').Count -eq 0) 'Temporary archive left behind.'
    $override = Join-Path $fixture 'different reports'
    $third = Invoke-BakshiReport -ProjectRoot $project -DataRoot $data -OutputDirectory $override -Hooks $hooks
    Assert-ReportTest ((Split-Path $third.Path -Parent) -eq $override) 'Output directory override ignored.'
    # Encoding, size bounds and optional-file absence must not leak content or fail export.
    $unicodeLog = Join-Path $data 'runtime\server.err.log'
    [IO.File]::WriteAllText($unicodeLog,"first`r`nBearer utf16.token test-secret-abc123",[Text.Encoding]::Unicode)
    $unicodeText = Read-BakshiReportFile $unicodeLog -Tail
    Assert-ReportTest ($unicodeText -match '^first\nBearer') 'UTF-16 logs were decoded incorrectly.'
    $boundedLog = Join-Path $data 'runtime\server.out.log'
    [IO.File]::WriteAllText($boundedLog,(('x' * 3MB) + "`nlast-complete-line`n"))
    Assert-ReportTest ((Read-BakshiReportFile $boundedLog -Tail) -eq 'last-complete-line') 'Oversized log read was not bounded at a complete line.'
    $emptyData = Join-Path $fixture 'no-runtime-files'
    $emptyReport = Invoke-BakshiReport $project $emptyData -Hooks $hooks
    $emptyZip = [IO.Compression.ZipFile]::OpenRead($emptyReport.Path)
    try {
        Assert-ReportTest (@($emptyZip.Entries | Where-Object { $_.FullName.StartsWith('runtime/') }).Count -eq 0) 'Absent optional runtime files were fabricated.'
        Assert-ReportTest ($emptyZip.Entries.Count -eq 4) 'Unexpected entry for an empty data folder.'
    } finally { $emptyZip.Dispose() }
    $secretHooks = $hooks.Clone()
    $secretHooks.Environment = @{ EXTRA_TOKEN='inherited-token-private'; EXTRA_PASSWORD='inherited-password-private'; EXTRA_SECRET='inherited-secret-private' }
    $tokenText = 'inherited-token-private inherited-password-private inherited-secret-private'
    [IO.File]::WriteAllText((Join-Path $data 'runtime\activation.err.log'),$tokenText)
    [IO.File]::WriteAllText((Join-Path $data 'runtime\voice-status.json'),'{invalid json: test-secret-abc123')
    $withErrors = Invoke-BakshiReport $project $data -Hooks $secretHooks
    $errorZip = [IO.Compression.ZipFile]::OpenRead($withErrors.Path)
    try {
        foreach ($entry in $errorZip.Entries) {
            $reader = [IO.StreamReader]::new($entry.Open())
            try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }
            Assert-ReportTest ($text -notmatch 'inherited-(token|password|secret)-private|test-secret-abc123|utf16.token') 'Inherited credential or malformed source leaked.'
            if ($entry.FullName -eq 'runtime/voice-status.json') { Assert-ReportTest (($text | ConvertFrom-Json).reportNote -match 'omitted') 'Invalid JSON must produce an honest omission note.' }
        }
    } finally { $errorZip.Dispose() }
    $large = 'x' * 500000
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $cleaned = Protect-BakshiReportText $large
    $timer.Stop()
    Assert-ReportTest ($cleaned.Length -eq $large.Length -and $timer.Elapsed.TotalSeconds -lt 5) 'Redaction is unexpectedly slow on a long non-email log line.'
    Assert-ReportTest ((Protect-BakshiReportText 'first@example.com second@example.org') -eq '[email] [email]') 'Multiple email addresses were not masked.'
    Assert-ReportTest ((Protect-BakshiReportText 'Bearer [redacted]suffix') -eq 'Bearer [redacted]') 'A token that resembles a placeholder escaped masking.'
    Write-Host "Problem report: $script:reportAssertions assertions passed; fake data only."
} finally {
    $resolved = [IO.Path]::GetFullPath($fixture)
    if ($resolved.StartsWith([IO.Path]::GetFullPath([IO.Path]::GetTempPath()),[StringComparison]::OrdinalIgnoreCase) -and (Split-Path $resolved -Leaf) -match '^bakshi-report-test-[a-f0-9]{32}$') { Remove-Item -LiteralPath $resolved -Recurse -Force }
}
