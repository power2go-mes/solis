param(
    [ValidateSet("current", "history", "both", "continuous")]
    [string]$Mode = "both"
)

$ErrorActionPreference = "Stop"
$collector = Join-Path $PSScriptRoot "collect_all_plants.js"
$repair = Join-Path $PSScriptRoot "repair_battery_history.js"

if ($Mode -eq "continuous") {
    node $collector
    exit $LASTEXITCODE
}

$result = 0
if ($Mode -in @("current", "both")) {
    node $collector --once
    $result = $LASTEXITCODE
}
if ($Mode -in @("history", "both")) {
    node $repair
    if ($LASTEXITCODE -ne 0) { $result = $LASTEXITCODE }
}
exit $result
