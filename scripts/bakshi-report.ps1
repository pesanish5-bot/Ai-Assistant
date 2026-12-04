param(
    [string]$ProjectRoot = (Split-Path $PSScriptRoot -Parent),
    [string]$DataRoot = '',
    [string]$OutputDirectory = '',
    [switch]$Preview
)

. (Join-Path $PSScriptRoot 'bakshi-doctor.ps1') -ProjectRoot $ProjectRoot -DataRoot $DataRoot

function Protect-BakshiReportText {
    param([AllowEmptyString()][string]$Text, [string[]]$Secrets = @())
    foreach ($secret in @($Secrets | Where-Object { $_ } | Select-Object -Unique | Sort-Object Length -Descending)) {
        # Escaped forms first so removing a raw backslash cannot damage JSON escaping.
        $encoded = ConvertTo-Json -InputObject $secret -Compress
        $escaped = $secret.Replace('\','\\').Replace('"','\"')
        foreach ($value in @($encoded.Substring(1,$encoded.Length - 2),$escaped,$secret) | Select-Object -Unique) {
            $Text = $Text.Replace($value, '[redacted]')
        }
    }
    $Text = [regex]::Replace($Text, '(?i)\bBearer[ \t]+[^\s"''<>]+', 'Bearer [redacted]')
    # Scan around @ rather than a backtracking email regex over megabyte log lines.
    $builder = [Text.StringBuilder]::new()
    $cursor = 0; $search = 0
    while (($at = $Text.IndexOf('@',$search)) -ge 0) {
        $left = $at; $right = $at + 1
        while ($left -gt $cursor -and ([char]::IsLetterOrDigit($Text[$left-1]) -or '.!#$%&''*+/=?^_`{|}~-'.IndexOf($Text[$left-1]) -ge 0)) { $left-- }
        while ($right -lt $Text.Length -and ([char]::IsLetterOrDigit($Text[$right]) -or '.-[]:'.IndexOf($Text[$right]) -ge 0)) { $right++ }
        if ($left -lt $at -and $right -gt $at + 1) {
            [void]$builder.Append($Text.Substring($cursor,$left-$cursor)); [void]$builder.Append('[email]')
            $cursor = $right; $search = $right
        } else { $search = $at + 1 }
    }
    [void]$builder.Append($Text.Substring($cursor))
    $Text = $builder.ToString()
    if ($env:USERPROFILE) {
        foreach ($profile in @($env:USERPROFILE.Replace('\','\\'),$env:USERPROFILE.Replace('\','/'),$env:USERPROFILE)) {
            $Text = [regex]::Replace($Text,[regex]::Escape($profile),'%USERPROFILE%',[Text.RegularExpressions.RegexOptions]::IgnoreCase)
        }
    }
    # Also mask other user-profile names in diagnostics, including JSON-escaped paths.
    $Text = [regex]::Replace($Text,'(?i)[a-z]:(?:\\+|/)Users(?:\\+|/)[^\\/\r\n"''<>]+','%USERPROFILE%')
    foreach ($identity in @(@($env:USERNAME,'[user]'),@($env:COMPUTERNAME,'[computer]'))) {
        if ($identity[0]) {
            $pattern = '(?i)(?<![\p{L}\p{N}_\[%])' + [regex]::Escape($identity[0]) + '(?![\p{L}\p{N}_%])'
            $Text = [regex]::Replace($Text,$pattern,$identity[1])
        }
    }
    return $Text
}

function Test-BakshiReportPath {
    param([string]$Path)
    $part = $Path
    while ($part) {
        if ((Test-Path -LiteralPath $part) -and ((Get-Item -LiteralPath $part -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
        $part = Split-Path $part -Parent
    }
    return $true
}

function Read-BakshiReportFile {
    param([string]$Path, [switch]$Tail)
    # Bound memory use, permit logs currently open for writing, and stage no raw text.
    $limit = 2MB
    $stream = [IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
    $reader = $null
    try {
        if (-not $Tail -and $stream.Length -gt $limit) { throw 'Report JSON exceeds the read limit.' }
        $header = New-Object byte[] 3
        $count = $stream.Read($header,0,3)
        $encoding = [Text.Encoding]::UTF8
        if ($count -ge 2 -and $header[0] -eq 255 -and $header[1] -eq 254) { $encoding = [Text.Encoding]::Unicode }
        elseif ($count -ge 2 -and $header[0] -eq 254 -and $header[1] -eq 255) { $encoding = [Text.Encoding]::BigEndianUnicode }
        $offset = 0L
        if ($Tail -and $stream.Length -gt $limit) { $offset = $stream.Length - $limit; $offset -= $offset % 2 }
        [void]$stream.Seek($offset,[IO.SeekOrigin]::Begin)
        $size = [int][Math]::Min($limit, $stream.Length - $offset)
        $bytes = New-Object byte[] $size
        $read = 0
        while ($read -lt $size) {
            $received = $stream.Read($bytes,$read,$size - $read)
            if ($received -eq 0) { break }
            $read += $received
        }
        $text = $encoding.GetString($bytes,0,$read).TrimStart([char]0xfeff)
        if ($Tail) {
            $reader = [IO.StringReader]::new($text)
            if ($offset -gt 0) { [void]$reader.ReadLine() }
            $lines = [Collections.Generic.Queue[string]]::new()
            while ($null -ne ($line = $reader.ReadLine())) {
                $lines.Enqueue($line)
                if ($lines.Count -gt 400) { [void]$lines.Dequeue() }
            }
            return ($lines.ToArray() -join "`n")
        }
        return $text
    } finally {
        if ($reader) { $reader.Dispose() }
        $stream.Dispose()
    }
}

function Get-BakshiReportSecrets {
    param($Context)
    $secrets = @($Context.Secrets)
    foreach ($name in $Context.Settings.Keys) { if ($name -match 'SPEAKER_NAME') { $secrets += $Context.Settings[$name] } }
    $environment = [Environment]::GetEnvironmentVariables()
    foreach ($name in $environment.Keys) { if ($name -match 'KEY|TOKEN|SECRET|PASSWORD|SPEAKER_NAME') { $secrets += [string]$environment[$name] } }
    return $secrets
}

function Get-BakshiReportDoctor {
    param($Context,[hashtable]$Hooks)
    if ($Hooks.ContainsKey('Doctor')) { return & $Hooks.Doctor $Context.Root $Context.Data }
    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $result = Invoke-BakshiSetupProcess $powershell @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',(Join-Path $PSScriptRoot 'bakshi-doctor.ps1'),'-ProjectRoot',$Context.Root,'-DataRoot',$Context.Data,'-Json','-NoWriteProbe') 65 $Context.Root
    if ($result.ExitCode -in @(0,1) -and $result.Output.Length -le 2MB) {
        try { return ($result.Output | ConvertFrom-Json -ErrorAction Stop) } catch { }
    }
    return @{ checks=@(@{name='doctor';status='FAIL';message='Diagnostic unavailable or timed out; a timed-out probe may still be running.';fix='Run the doctor privately and check Task Manager before retrying.'});exitCode=1 }
}

function Get-BakshiReportMetadata {
    param($Context,$Doctor,[hashtable]$Hooks)
    if ($Hooks.ContainsKey('Metadata')) { return & $Hooks.Metadata }
    $version = 'not present'
    $manifest = Join-Path $Context.Root 'package.json'
    if ((Test-Path -LiteralPath $manifest -PathType Leaf) -and (Test-BakshiReportPath $manifest)) {
        try { $version = (Read-BakshiReportFile $manifest | ConvertFrom-Json -ErrorAction Stop).version } catch { $version='unavailable' }
    }
    $metadata = [ordered]@{ appVersion=$version; gitCommit='unavailable'; gitTag='unavailable'; windows=[Environment]::OSVersion.Version.ToString(); powershell=$PSVersionTable.PSVersion.ToString(); node='unavailable'; python='unavailable' }
    foreach ($name in @('node','python')) {
        $check = $Doctor.checks | Where-Object name -eq $name | Select-Object -First 1
        if ($check) { $metadata[$name] = $check.message }
    }
    $git = Find-BakshiSetupCommand 'git.exe'
    if ($git) {
        foreach ($item in @(@('gitCommit',@('rev-parse','--short=12','HEAD')),@('gitTag',@('describe','--tags','--exact-match','HEAD')))) {
            $result = Invoke-BakshiSetupProcess $git (@('-c',('safe.directory=' + $Context.Root.Replace('\','/')),'-C',$Context.Root) + $item[1]) 5 $Context.Root
            if ($result.ExitCode -eq 0 -and $result.Output.Length -lt 256) { $metadata[$item[0]] = $result.Output.Trim() }
        }
    }
    return $metadata
}

function Invoke-BakshiReport {
    param([string]$ProjectRoot,[string]$DataRoot = '',[string]$OutputDirectory = '',[switch]$Preview,[hashtable]$Hooks = @{})
    $ErrorActionPreference = 'Stop'
    $context = Get-BakshiSetupContext $ProjectRoot $DataRoot $Hooks
    if (-not (Test-BakshiReportPath $context.Root) -or -not (Test-BakshiReportPath $context.Data)) { throw 'Report refuses linked paths.' }
    if (-not $OutputDirectory) { $OutputDirectory = Join-Path $context.Data 'reports' }
    $output = Resolve-BakshiLocalPath $OutputDirectory $context.Root
    if (-not (Test-BakshiReportPath $output)) { throw 'Report refuses linked output paths.' }
    $sources = @([pscustomobject]@{name='.bakshi-release.json';path=(Join-Path $context.Root '.bakshi-release.json');tail=$false})
    foreach ($name in @('voice-status.json','voice-benchmark.json','activation-control.json','activation.out.log','activation.err.log','server.out.log','server.err.log','voice-timings.log')) {
        $sources += [pscustomobject]@{name=('runtime/' + $name);path=(Join-Path $context.Data ('runtime\' + $name));tail=$name.EndsWith('.log')}
    }
    $sources += [pscustomobject]@{name='state/quiet-mode.json';path=(Join-Path $context.Data 'state\quiet-mode.json');tail=$false}
    $inventory = @('doctor.json: generated on export (read-only, no audio)','metadata.json: generated on export (versions and git identity)','README.txt: generated on export')
    $available = @()
    foreach ($source in $sources) {
        $status = 'not present (omitted)'
        if (Test-Path -LiteralPath $source.path -PathType Leaf) {
            if (Test-BakshiReportPath $source.path) {
                $status = 'present'
                if ($source.tail) { $status += '; last 400 lines, bounded to 2 MB' }
                $available += $source
            } else { $status = 'linked path (omitted)' }
        }
        $inventory += $source.name + ': ' + $status
    }
    if ($Preview) {
        Write-Output 'Preview only: no files written, no diagnostic processes started.'
        Write-Output $inventory
        Write-Output 'Excluded: environment files, conversations, journal, permissions, reminders, Vault, models, audio, processes.json and all files outside the fixed list.'
        return
    }
    $secrets = @(Get-BakshiReportSecrets $context)
    $doctor = Get-BakshiReportDoctor $context $Hooks
    $contents = [ordered]@{
        'doctor.json'=($doctor | ConvertTo-Json -Depth 32)
        'metadata.json'=((Get-BakshiReportMetadata $context $doctor $Hooks) | ConvertTo-Json -Depth 12)
    }
    foreach ($source in $available) {
        try { $contents[$source.name] = Read-BakshiReportFile $source.path -Tail:$source.tail }
        catch { $inventory += $source.name + ': unreadable or exceeds size limit (omitted)' }
    }
    foreach ($name in @($contents.Keys)) {
        $text = Protect-BakshiReportText ([string]$contents[$name]) $secrets
        if ($name.EndsWith('.json')) {
            try { $null = ConvertFrom-Json -InputObject $text -ErrorAction Stop }
            catch { $text = '{"reportNote":"Malformed JSON or redaction affected its structure; original content omitted."}'; $inventory += $name + ': malformed JSON content omitted' }
        }
        $contents[$name] = $text
    }
    $readme = @(
        'Bakshi local problem report. Nothing was uploaded or sent.',
        'Included sections and source availability:',
        ($inventory -join "`r`n"),
        'Redacted: known KEY/TOKEN/SECRET/PASSWORD/SPEAKER_NAME values, Bearer tokens, profile paths, Windows user/computer names and email addresses.',
        'Deliberately excluded: .env files, conversations, journals, permissions, reminders, Vault, models, audio, processes.json and every non-allowlisted file.',
        'Redaction is not a guarantee of anonymity. Diagnostics/logs may still contain test phrases, application paths or error details. Review every file before sharing. Delete the ZIP when no longer needed.'
    ) -join "`r`n"
    $contents['README.txt'] = Protect-BakshiReportText $readme $secrets
    Add-Type -AssemblyName System.IO.Compression
    [void][IO.Directory]::CreateDirectory($output)
    $target = Join-Path $output ('bakshi-report-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.zip')
    if (Test-Path -LiteralPath $target) { $target = Join-Path $output ('bakshi-report-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0,8) + '.zip') }
    $temporary = Join-Path $output ('.bakshi-report-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    $file = $null; $zip = $null; $created = $false
    try {
        $file = [IO.File]::Open($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        $created = $true
        $zip = [IO.Compression.ZipArchive]::new($file,[IO.Compression.ZipArchiveMode]::Create,$true)
        foreach ($name in $contents.Keys) {
            $entry = $zip.CreateEntry($name)
            $writer = [IO.StreamWriter]::new($entry.Open(),[Text.UTF8Encoding]::new($false))
            try { $writer.Write($contents[$name]) } finally { $writer.Dispose() }
        }
        $zip.Dispose(); $zip = $null
        $file.Dispose(); $file = $null
        [IO.File]::Move($temporary,$target) # Same-directory atomic publication; never overwrite.
        $created = $false
        return [pscustomobject]@{Path=$target;Size=(Get-Item -LiteralPath $target).Length}
    } finally {
        if ($zip) { $zip.Dispose() }
        if ($file) { $file.Dispose() }
        if ($created) { [IO.File]::Delete($temporary) }
    }
}

if ($MyInvocation.InvocationName -ne '.') {
    try {
        $result = Invoke-BakshiReport -ProjectRoot $ProjectRoot -DataRoot $DataRoot -OutputDirectory $OutputDirectory -Preview:$Preview
        if ($Preview) { $result; exit 0 }
        # Do not let a configured output path disclose an embedded credential in console output.
        $context = Get-BakshiSetupContext $ProjectRoot $DataRoot
        Write-Output ('Report created: ' + (Protect-BakshiReportText $result.Path @(Get-BakshiReportSecrets $context)) + ' (' + $result.Size + ' bytes). Review it before sharing; nothing was sent.')
        exit 0
    } catch {
        Write-Output 'Report could not be created safely. Check local folder permissions, ordinary non-linked paths and free space. No report was uploaded; sensitive native errors were withheld.'
        exit 1
    }
}
