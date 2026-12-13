$ErrorActionPreference = 'Stop'
$name = 'jh-cratcher-daily'
$root = Split-Path -Parent $PSScriptRoot
$runner = (Get-Item -LiteralPath (Join-Path $PSScriptRoot 'run-scheduled-collection.ps1')).FullName
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -GameKey all -PackNumber all -NodeExe "{1}"' -f $runner,$node
$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $root
$now = [DateTimeOffset]::Now.ToOffset([TimeSpan]::FromHours(8))
$next = [DateTimeOffset]::new($now.Year,$now.Month,$now.Day,21,0,0,$now.Offset)
if ($next -le $now) { $next = $next.AddDays(1) }
$trigger = New-ScheduledTaskTrigger -Daily -At $next.LocalDateTime
$trigger.StartBoundary = $next.ToString('yyyy-MM-ddTHH:mm:sszzz')
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 6)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Jihuanshe daily collection at 21:00 Beijing time, all enabled packs.' -Force | Out-Null
$task = Get-ScheduledTask -TaskName $name -TaskPath '\'
$info = Get-ScheduledTaskInfo -InputObject $task
[pscustomobject]@{
    Name = $task.TaskName
    State = [string]$task.State
    NextRun = $info.NextRunTime
    DaysInterval = $task.Triggers[0].DaysInterval
    StartBoundary = $task.Triggers[0].StartBoundary
    Logon = [string]$task.Principal.LogonType
    Program = $task.Actions[0].Execute
    Arguments = $task.Actions[0].Arguments
    WakeToRun = $task.Settings.WakeToRun
    CatchUp = $task.Settings.StartWhenAvailable
} | ConvertTo-Json
