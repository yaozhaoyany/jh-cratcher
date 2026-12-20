param([string]$NodeExe)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$env:Path=(Split-Path -Parent $NodeExe)+';'+$PSHOME+';'+$env:Path
New-Item -ItemType Directory -Path (Join-Path $root 'runs/order-scheduled') -Force | Out-Null
$log=Join-Path $root ('runs/order-scheduled/'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.log')
& $NodeExe (Join-Path $PSScriptRoot 'run-order-export.mjs') *> $log
exit $LASTEXITCODE
