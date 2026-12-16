param(
    [Parameter(Mandatory=$true,Position=0)][string]$Path,
    [Parameter(Position=1)][long]$VersionId=0
)
$ErrorActionPreference='Stop'
# Windows PowerShell 5 defaults to ANSI for BOM-less files: always specify UTF-8.
$result=Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
if ($VersionId -gt 0) {
    $cards=@(@($result.cards) + @($result.boxes) + @($result.others) | Where-Object { $_.card_version_id -eq $VersionId })
    if (!$cards.Count) { throw "Card version not found: $VersionId" }
    $cards | ConvertTo-Json -Depth 10
} else {
    $result | ConvertTo-Json -Depth 100
}
