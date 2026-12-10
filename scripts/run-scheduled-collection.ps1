param(
    [string]$GameKey = 'all',
    [string]$PackNumber = 'all',
    [string]$NodeExe = 'C:\Program Files\nodejs\node.exe'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$logDirectory = Join-Path $root 'runs\scheduled'
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$log = Join-Path $logDirectory ($stamp + '.log')
$result = Join-Path $logDirectory ($stamp + '.result.json')
$started = Get-Date
$code = 1
Start-Transcript -Path $log | Out-Null
try {
    Write-Host "Started: $($started.ToString('o')); selection: $GameKey $PackNumber"
    if (-not (Test-Path -LiteralPath $NodeExe)) { throw "Node executable not found: $NodeExe" }
    # Child helpers resolve powershell.exe; keep both runtimes available under Task Scheduler.
    $env:Path = (Split-Path -Parent $NodeExe) + ';' + $PSHOME + ';' + $env:Path
    & $NodeExe (Join-Path $root 'scripts\collect-auto.mjs') $GameKey $PackNumber
    $code = $LASTEXITCODE
} catch {
    Write-Host ($_ | Out-String)
    $code = 1
} finally {
    [ordered]@{started_at=$started.ToString('o'); finished_at=(Get-Date).ToString('o'); game=$GameKey; pack=$PackNumber; exit_code=$code; log=$log} |
        ConvertTo-Json | Set-Content -LiteralPath $result -Encoding UTF8
    Write-Host "Finished with exit code $code; result: $result"
    Stop-Transcript | Out-Null
}
exit $code
