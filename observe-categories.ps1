$ErrorActionPreference='Stop'
& node (Join-Path $PSScriptRoot 'scripts\collect-auto.mjs') dgm --observe
exit $LASTEXITCODE
