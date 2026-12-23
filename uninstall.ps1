<#
  卸载：还原 index.html / main.js / preload.js，删掉 chat-panel.js 与 maid-main.js，
        重启桌宠渲染进程。记忆文件（userData\dsh-maid-memory.json）保留，需要清就手动删。
#>
[CmdletBinding()]
param(
  [string]$DshHome = "",
  [string]$Profile = "desktop",
  [switch]$NoRestart
)

$ErrorActionPreference = 'Stop'

function Find-HelperDir {
  param([string]$homeDir, [string]$profile)
  $roots = @()
  if ($homeDir) { $roots += $homeDir }
  if ($env:DSH_HOME) { $roots += $env:DSH_HOME }
  $roots += @('D:\dsh', (Join-Path $env:USERPROFILE '.dsh'))
  foreach ($root in $roots) {
    if (-not $root) { continue }
    $candidate = Join-Path $root "profiles\$profile\node_modules\dsh-pet\runtime\electron-helper"
    if (Test-Path (Join-Path $candidate 'index.html')) { return (Resolve-Path $candidate).Path }
  }
  return $null
}

$dir = Find-HelperDir -homeDir $DshHome -profile $Profile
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

$maidMain = Join-Path $dir 'maid-main.js'
if (Test-Path $maidMain) { Remove-Item $maidMain -Force; Write-Host "已删除 maid-main.js" }

# main.js：优先用备份还原，否则摘掉那一行 require
$mainPath = Join-Path $dir 'main.js'
$mainBak = Join-Path $dir 'main.js.original'
if (Test-Path $mainBak) {
  Copy-Item $mainBak $mainPath -Force
  Write-Host "已从 main.js.original 还原 main.js"
} elseif (Test-Path $mainPath) {
  $t = [System.IO.File]::ReadAllText($mainPath)
  $t = $t -replace "(?m)^\s*try \{ require\('\./maid-main\.js'\); \} catch.*\r?\n", ''
  $t = $t -replace "(?m)^/\* dsh-pet-chat-plus:.*\r?\n", ''
  [System.IO.File]::WriteAllText($mainPath, $t, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "已从 main.js 摘掉补丁入口"
}

# preload.js：优先还原备份
$prePath = Join-Path $dir 'preload.js'
$preBak = Join-Path $dir 'preload.js.original'
if (Test-Path $preBak) {
  Copy-Item $preBak $prePath -Force
  Write-Host "已从 preload.js.original 还原 preload.js"
} elseif (Test-Path $prePath) {
  $t = [System.IO.File]::ReadAllText($prePath)
  $t = $t -replace "(?s)\s*// 记忆文件读写：.*?\r?\n  \},\r?\n", ''
  [System.IO.File]::WriteAllText($prePath, $t, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "已从 preload.js 摘掉记忆桥"
}

if (-not $NoRestart) {
  $procs = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" |
    Where-Object { $_.CommandLine -like '*electron-helper*main.js*' }
  foreach ($p in $procs) {
    Write-Host "重启桌宠渲染进程 PID $($p.ProcessId)"
    Stop-Process -Id $p.ProcessId -Force
  }
}

Write-Host "已卸载。"
