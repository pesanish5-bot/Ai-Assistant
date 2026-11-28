$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$uninstaller = Join-Path $repo 'scripts\uninstall-ultron.ps1'
if (-not (Test-Path -LiteralPath $uninstaller -PathType Leaf)) { throw 'Uninstaller script is missing.' }
$parseErrors = @()
[Management.Automation.Language.Parser]::ParseFile($uninstaller, [ref]$null, [ref]$parseErrors) | Out-Null
if ($parseErrors.Count) { throw 'Uninstaller contains a syntax error.' }
. $uninstaller

$fixture = Join-Path ([IO.Path]::GetTempPath()) ('ultron-uninstall-test-' + [Guid]::NewGuid().ToString('N'))
$fixture = (New-Item -ItemType Directory -Path $fixture).FullName
try {
    $root = Join-Path $fixture 'project'
    $desktop = Join-Path $fixture 'desktop'
    $scripts = Join-Path $root 'scripts'
    $data = Join-Path $fixture 'data'
    $release = Join-Path $fixture 'Ultron-Release'
    $models = Join-Path $fixture 'models'
    New-Item -ItemType Directory -Path $scripts,$desktop,$data,$models,$release | Out-Null
    $stopScript = Join-Path $scripts 'stop-ultron.ps1'
    [IO.File]::WriteAllText($stopScript, "throw 'Tests must not invoke the real stop command.'")
    $shortcut = Join-Path $desktop 'Ultron.lnk'
    $other = Join-Path $desktop 'Other.lnk'
    $preserved = @($other, (Join-Path $root '.env.local'), (Join-Path $data 'private.txt'),
        (Join-Path $models 'model.bin'), (Join-Path $release 'release.txt'))
    foreach ($file in $preserved) { [IO.File]::WriteAllText($file, 'fixture') }

    $expected = @{
        TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $scripts 'open-ultron.ps1') + '"'
        WorkingDirectory = $root
        Description = 'Start Ultron and open its window'
    }
    $calls = [Collections.Generic.List[string]]::new()
    $hooks = @{
        Stop = { param($file) $calls.Add($file) }.GetNewClosure()
        Autostart = @{ Find = { $null } }
        Shortcut = { param($file) if ($file -ne $shortcut) { throw 'Unexpected shortcut path' }; $expected }.GetNewClosure()
    }

    $empty = Invoke-UltronUninstall -ProjectRoot $root -Desktop $desktop -Hooks $hooks
    if (($empty -join ' ') -notmatch 'No Ultron shortcut') { throw 'Expected an idempotent missing shortcut result.' }
    if (($empty -join ' ') -notmatch 'No Ultron sign-in task') { throw 'Expected verified sign-in task handling without a shortcut.' }
    [IO.File]::WriteAllText($shortcut, 'fixture')

    $foreign = $hooks.Clone()
    $foreign.Shortcut = { @{ TargetPath = 'unrelated.exe'; Description = 'Start Ultron and open its window' } }
    $skipped = Invoke-UltronUninstall -ProjectRoot $root -Desktop $desktop -Hooks $foreign
    if (-not (Test-Path -LiteralPath $shortcut) -or ($skipped -join ' ') -notmatch 'left unchanged') { throw 'Foreign shortcut was not safely preserved.' }

    $errorHooks = $hooks.Clone()
    $errorHooks.Stop = { throw 'Stop refused.' }
    $refused = $false
    try { Invoke-UltronUninstall -ProjectRoot $root -Desktop $desktop -Hooks $errorHooks | Out-Null } catch { $refused = $true }
    if (-not $refused -or -not (Test-Path -LiteralPath $shortcut)) { throw 'Stop failure must leave the shortcut unchanged.' }

    $removed = Invoke-UltronUninstall -ProjectRoot $root -Desktop $desktop -Hooks $hooks
    if (Test-Path -LiteralPath $shortcut) { throw 'Verified Ultron shortcut was not removed.' }
    if (($removed -join ' ') -notmatch 'Removed') { throw 'Removal was not reported.' }
    if ($calls.Count -ne 3 -or @($calls | Where-Object { $_ -ne $stopScript }).Count) { throw 'Wrong stop command was used.' }
    foreach ($file in $preserved) {
        if (([IO.File]::ReadAllText($file)) -ne 'fixture') { throw 'Uninstall changed an unrelated file.' }
    }
    Write-Output 'Uninstall tests passed: owned shortcut only, idempotent, fail closed, data preserved.'
} finally {
    # Exact owned fixture, created above; never remove the parent temp directory.
    $resolved = (Get-Item -LiteralPath $fixture).FullName
    if ($resolved -eq $fixture -and (Split-Path -Leaf $resolved) -match '^ultron-uninstall-test-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
