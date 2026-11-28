$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
. (Join-Path $repo 'scripts\install-autostart.ps1')
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('ultron-autostart-' + [guid]::NewGuid().ToString('N'))
$source = Join-Path $fixture 'Source'
$release = Join-Path $fixture 'Ultron-Release'
$state = @{ task = $null; adds = 0; removes = 0 }
$identity = [pscustomobject]@{ Sid = 'S-1-5-21-1-2-3-1001'; Name = 'LOCAL\TestUser' }
$hooks = @{
    Identity = { $identity }.GetNewClosure()
    Find = { $state.task }.GetNewClosure()
    Register = {
        param($spec)
        $state.adds++
        if ($spec.Name -cne 'Ultron (per-user)' -or $spec.Path -cne '\' -or $spec.User.Sid -ne $identity.Sid -or
            $spec.Arguments -notlike '*-WindowStyle Hidden -File *' -or $spec.Root -ne $release) { throw 'Wrong registration spec' }
        $state.task = [pscustomobject]@{
            TaskName = $spec.Name; TaskPath = $spec.Path; State = 'Ready'
            Actions = @([pscustomobject]@{ Execute = $spec.Executable; Arguments = $spec.Arguments; WorkingDirectory = $spec.Root })
            Principal = [pscustomobject]@{ UserId = $identity.Name; RunLevel = 'Limited'; LogonType = 'Interactive' }
            Triggers = @([pscustomobject]@{ UserId = $identity.Sid; Kind = 'MSFT_TaskLogonTrigger'; Enabled = $true })
        }
    }.GetNewClosure()
    Unregister = { param($spec) $state.removes++; $state.task = $null }.GetNewClosure()
}
try {
    if ((Get-UltronAutostartStatus $source $hooks) -ne 'Off') { throw 'Expected Off for no task' }
    $refused = $false
    try { Set-UltronAutostart -ProjectRoot $source -Hooks $hooks } catch { $refused = $_.Exception.Message -match 'release copy' }
    if (-not $refused -or $state.adds) { throw 'Must refuse missing release' }
    $scripts = New-Item -ItemType Directory -Path (Join-Path $release 'scripts')
    [IO.File]::WriteAllText((Join-Path $scripts.FullName 'open-ultron.ps1'), '# fixture')
    Set-UltronAutostart -ProjectRoot $source -Hooks $hooks | Out-Null
    Set-UltronAutostart -ProjectRoot $release -Hooks $hooks | Out-Null
    if ($state.adds -ne 1 -or (Get-UltronAutostartStatus $release $hooks) -ne 'On') { throw 'Registration not idempotent' }
    $state.task.State = 'Disabled'
    if ((Get-UltronAutostartStatus $release $hooks) -ne 'Off') { throw 'Disabled task must not be reported as On' }
    $state.task.State = 'Ready'
    $argsBefore = $state.task.Actions[0].Arguments
    $state.task.Actions[0].Arguments = '-File other.ps1'
    $refused = $false
    try { Set-UltronAutostart -ProjectRoot $source -Hooks $hooks } catch { $refused = $_.Exception.Message -match 'left unchanged' }
    Set-UltronAutostart -ProjectRoot $source -Hooks $hooks -Remove | Out-Null
    if (-not $refused -or $state.adds -ne 1 -or $state.removes -or (Get-UltronAutostartStatus $release $hooks) -ne 'Unverified') { throw 'Foreign action was not safely preserved' }
    $state.task.Actions[0].Arguments = $argsBefore
    $state.task.Principal.UserId = 'LOCAL\OtherUser'
    Set-UltronAutostart -ProjectRoot $source -Hooks $hooks -Remove | Out-Null
    if ($state.removes) { throw 'Foreign account was not safely preserved' }
    $state.task.Principal.UserId = $identity.Name
    $state.task.Triggers[0].UserId = ''
    Set-UltronAutostart -ProjectRoot $source -Hooks $hooks -Remove | Out-Null
    if ($state.removes) { throw 'All-users trigger was not safely preserved' }
    $state.task.Triggers[0].UserId = $identity.Sid
    Set-UltronAutostart -ProjectRoot $source -Hooks $hooks -Remove | Out-Null
    Set-UltronAutostart -ProjectRoot $source -Hooks $hooks -Remove | Out-Null
    if ($state.removes -ne 1 -or (Get-UltronAutostartStatus $source $hooks) -ne 'Off') { throw 'Owned task was not safely removed' }
    $unavailable = $hooks.Clone()
    $unavailable.Find = { throw 'Scheduler unavailable' }
    if ((Get-UltronAutostartStatus $source $unavailable) -ne 'Unavailable') { throw 'Scheduler error must not masquerade as Off' }
    Write-Output 'Autostart tests passed: opt-in only, current user, exact action, fail closed.'
} finally {
    if ((Split-Path $fixture -Parent) -eq ([IO.Path]::GetTempPath().TrimEnd('\')) -and
        (Split-Path $fixture -Leaf) -match '^ultron-autostart-[a-f0-9]{32}$' -and (Test-Path -LiteralPath $fixture)) {
        Remove-Item -Recurse -LiteralPath $fixture
    }
}
