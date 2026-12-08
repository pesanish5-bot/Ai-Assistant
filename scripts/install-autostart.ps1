# Opt-in Windows sign-in launch. Sourcing this file does not change anything.
param([switch]$Remove)

function Get-BakshiAutostartSpec {
    param([string]$ProjectRoot, [hashtable]$Hooks)
    $root = [IO.Path]::GetFullPath($ProjectRoot).TrimEnd('\','/')
    if ((Split-Path $root -Leaf) -ne 'Bakshi-Release') {
        $root = Join-Path (Split-Path $root -Parent) 'Bakshi-Release'
    }
    if ($Hooks.ContainsKey('Identity')) { $user = & $Hooks.Identity }
    else {
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
        try { $user = [pscustomobject]@{ Sid = $identity.User.Value; Name = $identity.Name } }
        finally { $identity.Dispose() }
    }
    if (-not $user.Sid -or -not $user.Name -or $user.Sid -eq 'S-1-5-18' -or $user.Sid -eq 'S-1-5-19' -or $user.Sid -eq 'S-1-5-20') {
        throw 'Bakshi sign-in launch needs a Windows user account, not a service account.'
    }
    $open = Join-Path $root 'scripts\open-bakshi.ps1'
    [pscustomobject]@{
        Name = 'Bakshi (per-user)'
        Path = '\'
        User = $user
        Root = $root
        Open = $open
        Executable = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $open + '"'
    }
}

function Find-BakshiAutostartTask {
    param($Spec, [hashtable]$Hooks)
    if ($Hooks.ContainsKey('Find')) { return & $Hooks.Find $Spec }
    Get-ScheduledTask -ErrorAction Stop |
        Where-Object { $_.TaskName -ceq $Spec.Name -and $_.TaskPath -ceq $Spec.Path }
}

function Test-BakshiAutostartTask {
    param($Task, $Spec)
    if ($Task.TaskName -cne $Spec.Name -or $Task.TaskPath -cne $Spec.Path -or
        @($Task.Actions).Count -ne 1 -or @($Task.Triggers).Count -ne 1) { return $false }
    $action = $Task.Actions[0]
    $trigger = $Task.Triggers[0]
    $triggerKind = if ($trigger.CimClass) { $trigger.CimClass.CimClassName } else { $trigger.Kind }
    $users = @($Spec.User.Sid, $Spec.User.Name)
    return ($action.Execute -eq $Spec.Executable -and $action.Arguments -ceq $Spec.Arguments -and
        $action.WorkingDirectory -eq $Spec.Root -and $Task.Principal.UserId -in $users -and
        $Task.Principal.RunLevel -eq 'Limited' -and $Task.Principal.LogonType -eq 'Interactive' -and
        $triggerKind -eq 'MSFT_TaskLogonTrigger' -and $trigger.UserId -in $users)
}

function Get-BakshiAutostartStatus {
    param([string]$ProjectRoot, [hashtable]$Hooks = @{})
    try {
        $spec = Get-BakshiAutostartSpec $ProjectRoot $Hooks
        $task = Find-BakshiAutostartTask $spec $Hooks
        if (-not $task) { return 'Off' }
        if (-not (Test-BakshiAutostartTask $task $spec)) { return 'Unverified' }
        if ($task.State -eq 'Disabled' -or -not $task.Triggers[0].Enabled) { return 'Off' }
        if (-not (Test-Path -LiteralPath $spec.Open -PathType Leaf)) { return 'ReleaseMissing' }
        return 'On'
    } catch { return 'Unavailable' }
}

function Set-BakshiAutostart {
    param(
        [string]$ProjectRoot = (Split-Path $PSScriptRoot -Parent),
        [hashtable]$Hooks = @{},
        [switch]$Remove
    )
    $ErrorActionPreference = 'Stop'
    $spec = Get-BakshiAutostartSpec $ProjectRoot $Hooks
    if (-not $Remove -and -not (Test-Path -LiteralPath $spec.Open -PathType Leaf)) {
        throw 'The Bakshi release copy is missing. Install the release before enabling sign-in launch.'
    }
    $task = Find-BakshiAutostartTask $spec $Hooks
    if ($task -and -not (Test-BakshiAutostartTask $task $spec)) {
        $message = 'An existing Bakshi (per-user) task does not match this release and account; left unchanged.'
        if ($Remove) { return $message }
        throw $message
    }
    if ($Remove) {
        if (-not $task) { return 'No Bakshi sign-in task to remove.' }
        if ($Hooks.ContainsKey('Unregister')) { & $Hooks.Unregister $spec }
        else { Unregister-ScheduledTask -TaskName $spec.Name -TaskPath $spec.Path -Confirm:$false -ErrorAction Stop }
        return 'Removed the Bakshi sign-in task.'
    }
    if ($task) {
        if ($task.State -eq 'Disabled' -or -not $task.Triggers[0].Enabled) {
            return 'The Bakshi sign-in task is disabled. To opt in again, remove it and run this command again.'
        }
        return 'Bakshi already starts when you sign in.'
    }
    if ($Hooks.ContainsKey('Register')) { & $Hooks.Register $spec }
    else {
        $action = New-ScheduledTaskAction -Execute $spec.Executable -Argument $spec.Arguments -WorkingDirectory $spec.Root
        $trigger = New-ScheduledTaskTrigger -AtLogOn -User $spec.User.Name
        $principal = New-ScheduledTaskPrincipal -UserId $spec.User.Sid -LogonType Interactive -RunLevel Limited
        $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
        # No -Force: a name collision must not overwrite a task, even after our lookup.
        Register-ScheduledTask -TaskName $spec.Name -TaskPath $spec.Path -Action $action -Trigger $trigger -Principal $principal -Settings $settings -ErrorAction Stop | Out-Null
    }
    return 'Bakshi will start when you next sign in. To turn this off, use npm run bakshi:autostart -- -Remove.'
}

if ($MyInvocation.InvocationName -ne '.') { Set-BakshiAutostart -Remove:$Remove }
