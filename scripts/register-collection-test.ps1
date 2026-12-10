param(
    [datetimeoffset]$RunAt = '2026-12-09T19:46:00+08:00',
    [string]$GameKey = 'all',
    [string]$PackNumber = 'all'
)
$ErrorActionPreference = 'Stop'
if ($RunAt -le [datetimeoffset]::Now) { throw 'Requested test time has already passed.' }
if ($GameKey -notmatch '^[a-z0-9_]+$' -or $PackNumber -notmatch '^[a-zA-Z0-9_()-]+$') { throw 'Invalid collection selection.' }
$root = Split-Path -Parent $PSScriptRoot
$runner = Join-Path $PSScriptRoot 'run-scheduled-collection.ps1'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$node = (Get-Command node -ErrorAction Stop).Source
$name = 'jh-cratcher-lock-test-' + $RunAt.ToString('yyyyMMdd-HHmmss')
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -GameKey {1} -PackNumber {2} -NodeExe "{3}"' -f $runner,$GameKey,$PackNumber,$node
$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Once -At $RunAt.LocalDateTime
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 6)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'One-time JH collection test at Beijing 2026-12-09 19:46; logged-in user, lock screen allowed.' | Out-Null
Get-ScheduledTask -TaskName $name | Select-Object TaskName,State,@{n='LogonType';e={$_.Principal.LogonType}}
Get-ScheduledTaskInfo -TaskName $name | Select-Object NextRunTime,LastTaskResult
