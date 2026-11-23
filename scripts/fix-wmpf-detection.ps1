param([string]$DebuggerRoot = (Join-Path $env:USERPROFILE 'WMPFDebugger'))
$ErrorActionPreference='Stop'
$source=Join-Path $PSScriptRoot '..\vendor\wmpfdebugger\src\platform\win32.ts'
$target=Join-Path $DebuggerRoot 'src\platform\win32.ts'
if (!(Test-Path -LiteralPath $target)) { throw "Debugger source not found: $target" }
$backup="$target.backup-$(Get-Date -Format yyyyMMdd-HHmmss-fff)"
Copy-Item -LiteralPath $target -Destination $backup
Copy-Item -LiteralPath $source -Destination $target -Force
Write-Host "Installed detection fix. Backup: $backup"
$offsetSource=Join-Path $PSScriptRoot '..\vendor\wmpfdebugger\frida\autodetect\modern-win32.js'
$offsetTarget=Join-Path $DebuggerRoot 'frida\autodetect\win32.js'
if (!(Test-Path -LiteralPath $offsetTarget)) { throw "Offset detector not found: $offsetTarget" }
$offsetBackup="$offsetTarget.backup-$(Get-Date -Format yyyyMMdd-HHmmss-fff)"
Copy-Item -LiteralPath $offsetTarget -Destination $offsetBackup
Copy-Item -LiteralPath $offsetSource -Destination $offsetTarget -Force
Write-Host "Installed shared-call-target detection fix. Backup: $offsetBackup"
$hookSource=Join-Path $PSScriptRoot '..\vendor\wmpfdebugger\frida\modern-hook.js'
$hookTarget=Join-Path $DebuggerRoot 'frida\hook.js'
if (!(Test-Path -LiteralPath $hookTarget)) { throw "Runtime hook not found: $hookTarget" }
Copy-Item -LiteralPath $hookTarget -Destination "$hookTarget.backup-$(Get-Date -Format yyyyMMdd-HHmmss-fff)"
Copy-Item -LiteralPath $hookSource -Destination $hookTarget -Force
Write-Host "Installed variable-length scene pointer-chain hook."
Write-Host "Run from $DebuggerRoot : npx tsx src/index.ts --auto-detect"
