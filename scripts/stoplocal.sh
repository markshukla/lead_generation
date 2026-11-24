#!/usr/bin/env bash
# Stops this repo's local backend and frontend dev servers, however they were started.
# Run from Git Bash: bash scripts/stoplocal.sh

cd "$(dirname "$0")/.." || exit 1
REPO_ROOT="$(pwd -W)" || exit 1 # Windows-style path (Git Bash only)
export REPO_ROOT

# Match on repo path + command line, not port, so unrelated apps are never killed.
# Encoded so PowerShell gets the multi-line script without quoting problems.
script=$(iconv -t UTF-16LE <<'PS' | base64 -w0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = $env:REPO_ROOT.ToLower() + '/'
$servers = [ordered]@{
  Backend  = 'manage\.py\W+runserver'
  Frontend = 'node_modules\W+(bin\W+)?next\W'
}
$all = @(Get-CimInstance Win32_Process -Filter "Name='python.exe' OR Name='node.exe'")
$failed = $false

foreach ($name in $servers.Keys) {
  $candidates = @($all | Where-Object { $_.CommandLine -match $servers[$name] })
  $ours = @($candidates | Where-Object {
    "$($_.ExecutablePath) $($_.CommandLine)".Replace([char]92, [char]47).ToLower().Contains($root)
  })
  # Include the launcher parent, whose own command line may use relative paths.
  $parentIds = @($ours | ForEach-Object { $_.ParentProcessId })
  $parents = @($candidates | Where-Object { $parentIds -contains $_.ProcessId })
  $ids = @($ours + $parents | ForEach-Object { $_.ProcessId } | Sort-Object -Unique)

  if ($ids.Count -eq 0) { "${name}: not running"; continue }
  foreach ($id in $ids) { cmd /c "taskkill /PID $id /T /F >nul 2>&1" }
  Start-Sleep -Milliseconds 500
  if (Get-Process -Id $ids -ErrorAction SilentlyContinue) {
    "${name}: failed to stop"
    $failed = $true
  } else {
    "${name}: stopped"
  }
}
exit [int]$failed
PS
)
powershell.exe -NoProfile -EncodedCommand "$script"
