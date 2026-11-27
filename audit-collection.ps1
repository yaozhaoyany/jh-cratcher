$ErrorActionPreference='Stop'
& node (Join-Path $PSScriptRoot 'scripts\audit-collection.mjs')
exit $LASTEXITCODE
