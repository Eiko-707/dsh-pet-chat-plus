<#
  卸载：还原 index.html、删掉 chat-panel.js、重启桌宠渲染进程。
#>
[CmdletBinding()]
param(
  [string]$DshHome = "",
  [string]$Profile = "desktop",
  [switch]$NoRestart
)

$ErrorActionPreference = 'Stop'

function Find-HelperDir {
  param([string]$home, [string]$profile)
  $roots = @()
  if ($home) { $roots += $home }
  if ($env:DSH_HOME) { $roots += $env:DSH_HOME }
  $roots += @('D:\dsh', (Join-Path $env:USERPROFILE '.dsh'))
  foreach ($root in $roots) {
    if (-not $root) { continue }
    $candidate = Join-Path $root "profiles\$profile\node_modules\dsh-pet\runtime\electron-helper"
    if (Test-Path (Join-Path $candidate 'index.html')) { return (Resolve-Path $candidate).Path }
  }
  return $null
}

$dir = Find-HelperDir -home $DshHome -profile $Profile
if (-not $dir) { throw "没找到 dsh-pet 的 electron-helper 目录" }
Write-Host "目标目录：$dir"

$indexPath = Join-Path $dir 'index.html'
$backup = Join-Path $dir 'index.html.original'

if (Test-Path $backup) {
  Copy-Item $backup $indexPath -Force
  Write-Host "已从 index.html.original 还原 index.html"
} else {
  $html = [System.IO.File]::ReadAllText($indexPath)
  $html = $html -replace '\r?\n\s*<script src="\./chat-panel\.js"></script>', ''
  [System.IO.File]::WriteAllText($indexPath, $html, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "没有备份，已直接从 index.html 摘掉脚本标签"
}

$panel = Join-Path $dir 'chat-panel.js'
if (Test-Path $panel) { Remove-Item $panel -Force; Write-Host "已删除 chat-panel.js" }

if (-not $NoRestart) {
  $procs = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" |
    Where-Object { $_.CommandLine -like '*electron-helper*main.js*' }
  foreach ($p in $procs) {
    Write-Host "重启桌宠渲染进程 PID $($p.ProcessId)"
    Stop-Process -Id $p.ProcessId -Force
  }
}

Write-Host "已卸载。"
