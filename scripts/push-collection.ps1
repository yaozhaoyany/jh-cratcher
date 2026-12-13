param(
    [Parameter(Mandatory=$true)][string]$Stamp,
    [switch]$WaitForResult
)
$ErrorActionPreference = 'Stop'
if ($Stamp -notmatch '^\d{8}-\d{6}-\d{3}$') { throw 'Invalid collection timestamp' }
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$base = Join-Path $root "runs\scheduled\$Stamp"
$status = [ordered]@{ started_at=(Get-Date).ToString('o'); stage='waiting'; commit=$null; error=$null }
function Save-PushStatus {
    $status | ConvertTo-Json | Set-Content -LiteralPath "$base.push.json" -Encoding UTF8
}
try {
    Save-PushStatus
    if ($WaitForResult) {
        # A collector already running when this step was installed writes its own result.
        $deadline = (Get-Date).AddHours(6)
        while (-not (Test-Path -LiteralPath "$base.result.json")) {
            if ((Get-Date) -ge $deadline) { throw 'Timed out waiting for collection result' }
            Start-Sleep -Seconds 10
        }
        $result = Get-Content -LiteralPath "$base.result.json" -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($result.exit_code -ne 0) { throw 'Collection did not succeed. Push skipped.' }
    }
    $status.stage = 'checking'
    Save-PushStatus
    $env:GIT_TERMINAL_PROMPT = '0'
    $env:GCM_INTERACTIVE = 'Never'
    $git = (Get-Command git.exe -CommandType Application | Select-Object -First 1).Source
    $branch = & $git symbolic-ref --short HEAD
    if ($LASTEXITCODE -ne 0 -or $branch -ne 'main') { throw 'Expected the main branch' }
    $remote = & $git remote get-url --push --all origin
    if ($LASTEXITCODE -ne 0 -or @($remote).Count -ne 1 -or $remote -ne 'https://github.com/yaozhaoyany/jh-cratcher.git') {
        throw 'Unexpected origin push URL'
    }
    foreach ($marker in 'MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-apply','rebase-merge') {
        $path = & $git rev-parse --git-path $marker
        if ($LASTEXITCODE -ne 0 -or (Test-Path -LiteralPath $path)) { throw "Git operation in progress: $marker" }
    }
    $status.stage = 'staging'
    Save-PushStatus
    & $git add -A -- .
    if ($LASTEXITCODE -ne 0) { throw 'git add failed' }
    & $git diff --cached --quiet --exit-code
    $diffCode = $LASTEXITCODE
    if ($diffCode -eq 1) {
        $status.stage = 'committing'
        Save-PushStatus
        & $git commit -m "Update Jihuanshe collection $Stamp"
        if ($LASTEXITCODE -ne 0) { throw 'git commit failed' }
    } elseif ($diffCode -ne 0) { throw 'git diff failed' }
    $status.commit = & $git rev-parse HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read commit ID' }
    $status.stage = 'pushing'
    Save-PushStatus
    # Retry any previously unpushed commits even if this run had no new changes.
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $status.attempt = $attempt
        Save-PushStatus
        $options = @()
        if ($attempt -gt 1) {
            $settings = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
            if ($settings.ProxyEnable -eq 1 -and $settings.ProxyServer -match '^127\.0\.0\.1:\d+$') {
                $options = @('-c', "http.proxy=http://$($settings.ProxyServer)")
            }
        }
        & $git @options push origin "$($status.commit):refs/heads/main"
        if ($LASTEXITCODE -eq 0) { break }
        if ($attempt -eq 3) { throw 'git push failed. Local commit retained.' }
        Start-Sleep -Seconds (5 * $attempt)
    }
    $status.stage = 'pushed'
} catch {
    $status.error = $_.Exception.Message
    throw
} finally {
    $status.finished_at = (Get-Date).ToString('o')
    Save-PushStatus
}
