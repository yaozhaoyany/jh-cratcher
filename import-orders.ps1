$ErrorActionPreference='Stop'
$python=Join-Path $PSScriptRoot '..\gjp-updater\outputs\price-python\python.exe'
if(!(Test-Path -LiteralPath $python)){ $python=(Get-Command python -ErrorAction Stop).Source }
& $python -B -X utf8 (Join-Path $PSScriptRoot 'scripts\gjp_orders.py') @args
exit $LASTEXITCODE
