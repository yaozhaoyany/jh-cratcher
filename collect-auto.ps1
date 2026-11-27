param(
    [Parameter(Mandatory=$true,Position=0)][ValidatePattern('^[a-z0-9_]+$')][string]$GameKey,
    [Parameter(Position=1)][ValidatePattern('^[a-zA-Z0-9_()-]+$')][string]$PackNumber='all',
    [switch]$KeepAlive
)
$ErrorActionPreference='Stop'
$collectorArgs = @((Join-Path $PSScriptRoot 'scripts\collect-auto.mjs'), $GameKey, $PackNumber)
if ($KeepAlive) { $collectorArgs += '--keep-alive' }
& node @collectorArgs
exit $LASTEXITCODE
