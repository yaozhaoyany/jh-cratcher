# Product startup helper: close only a uniquely identified Jihuanshe main
# window, never kill a WeChat/WMPF process. URI activation alone can reuse a
# cached window without calling the injected OnLoadStart hook.
$ErrorActionPreference = 'Stop'
$targets = @(Get-Process -Name WeChatAppEx -ErrorAction SilentlyContinue | Where-Object {
    $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -match '^集换社(?:$|[丨|\s\-—])'
})
if ($targets.Count -gt 1) { throw 'Multiple Jihuanshe windows found; no window was closed.' }
if ($targets.Count -eq 0) {
    Write-Output '{"existingWindowClosed":false,"reason":"no-matching-window"}'
    exit 0
}
$target = $targets[0]
# Check the executable too; never close a similarly titled terminal/browser.
if ([IO.Path]::GetFileName($target.Path) -ine 'WeChatAppEx.exe') {
    throw 'Cannot verify the miniapp window executable; no window was closed.'
}
$windowHandle = $target.MainWindowHandle
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class JhWindowState {
    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hWnd);
}
'@
if (-not $target.CloseMainWindow()) { throw 'Jihuanshe window did not accept normal close; no process was killed.' }
$deadline = [DateTime]::UtcNow.AddSeconds(5)
while ([JhWindowState]::IsWindow($windowHandle)) {
    if ([DateTime]::UtcNow -ge $deadline) { throw 'Jihuanshe window did not close in time; automatic launch stopped.' }
    Start-Sleep -Milliseconds 100
}
Start-Sleep -Milliseconds 300
Write-Output '{"existingWindowClosed":true,"reason":"normal-window-close"}'
