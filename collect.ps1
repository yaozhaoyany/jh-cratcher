param(
    [Parameter(Mandatory=$true)][ValidateSet('probe','http','replay','catalog')][string]$Mode,
    [int]$PackId = 100027,
    [string]$GameKey = 'dgm',
    [string]$GameSubKey = 'sc',
    [int]$CategoryId,
    [string]$Url = 'https://api.jihuanshe.com/api/market/card-versions',
    [string]$Out,
    [switch]$PromptToken,
    [switch]$DebugToken,
    [string]$TokenEnv,
    [string]$PythonExe
)
$ErrorActionPreference = 'Stop'
if (-not $PythonExe) {
    $bundledPython = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
    if (Test-Path -LiteralPath $bundledPython) {
        $PythonExe = $bundledPython
    } else {
        $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
        if (-not $pythonCommand) { throw 'Python 3.10+ not found. Supply -PythonExe with the executable path.' }
        $PythonExe = $pythonCommand.Source
    }
}
if (-not $Out) {
    $Out = Join-Path $PSScriptRoot ('runs\' + $Mode + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.json')
}
$collectorArgs = @((Join-Path $PSScriptRoot 'jh_collect.py'), $Mode, '--pack-id', "$PackId", '--out', $Out,
    '--game-key', $GameKey, '--game-sub-key', $GameSubKey)
if ($PSBoundParameters.ContainsKey('CategoryId')) { $collectorArgs += @('--category-id', "$CategoryId") }
if ($Mode -eq 'replay') {
    $collectorArgs += @('--archive', (Join-Path $PSScriptRoot 'data\poc\BT26\BT26-card-versions.json'), '--interval', '0')
} elseif ($Mode -ne 'catalog') {
    $collectorArgs += @('--url', $Url)
    if ($PromptToken -or $DebugToken) { $collectorArgs += '--prompt-token' }
    if ($DebugToken) { $collectorArgs += '--debug-token' }
    if ($TokenEnv) { $collectorArgs += @('--token-env', $TokenEnv) }
} elseif ($PromptToken -or $DebugToken -or $TokenEnv) {
    throw 'catalog does not use a Token; omit Token options.'
}
& $PythonExe @collectorArgs
$resultCode = $LASTEXITCODE
if (Test-Path -LiteralPath $Out) {
    Write-Host "Output: $Out"
} else {
    Write-Host 'No diagnostic file was created (the command stopped before a request).'
}
exit $resultCode
