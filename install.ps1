<#
  dsh-pet-chat-plus 安装器（幂等，可重复跑）
  做三件事：备份 index.html → 放入 chat-panel.js → 在 index.html 里挂上 <script>
  最后重启桌宠渲染进程，让它立刻生效（不重启 DSH 本体）。
#>
[CmdletBinding()]
param(
  [string]$DshHome = "",
  [string]$Profile = "desktop",
  [switch]$NoRestart
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$source = Join-Path $here 'chat-panel.js'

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

if (-not (Test-Path $source)) { throw "找不到 chat-panel.js：$source" }
$dir = Find-HelperDir -home $DshHome -profile $Profile
if (-not $dir) {
  throw "没找到 dsh-pet 的 electron-helper 目录。请先用 -DshHome 指定 DSH_HOME，或确认已装 dsh-pet。"
}

Write-Host "目标目录：$dir"

$indexPath = Join-Path $dir 'index.html'
$html = [System.IO.File]::ReadAllText($indexPath)

if ($html -notmatch 'sprite/menu\.js') {
  throw "index.html 里没有 sprite/menu.js，可能不是预期版本，已中止（未改动任何文件）。"
}

$backup = Join-Path $dir 'index.html.original'
if (-not (Test-Path $backup)) {
  Copy-Item $indexPath $backup -Force
  Write-Host "已备份原始 index.html → index.html.original"
} else {
  Write-Host "备份已存在，保留不动（index.html.original）"
}

Copy-Item $source (Join-Path $dir 'chat-panel.js') -Force
Write-Host "已放入 chat-panel.js"

$tag = '<script src="./chat-panel.js"></script>'
if ($html -match [regex]::Escape($tag)) {
  Write-Host "index.html 已挂过脚本，跳过修改"
} else {
  $anchor = '<script src="./sprite/menu.js"></script>'
  if ($html -notmatch [regex]::Escape($anchor)) {
    throw "index.html 里找不到 $anchor，无法定位插入点（chat-panel.js 已复制，index.html 未改）。"
  }
  $html = $html.Replace($anchor, $anchor + "`r`n    " + $tag)
  [System.IO.File]::WriteAllText($indexPath, $html, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "已在 sprite/menu.js 之后插入 $tag"
}

if (-not $NoRestart) {
  $procs = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" |
    Where-Object { $_.CommandLine -like '*electron-helper*main.js*' }
  if ($procs) {
    foreach ($p in $procs) {
      Write-Host "重启桌宠渲染进程 PID $($p.ProcessId)（宿主会自动拉起）"
      Stop-Process -Id $p.ProcessId -Force
    }
    Start-Sleep -Seconds 3
  } else {
    Write-Host "当前没有正在运行的桌宠渲染进程，下次启动自动生效"
  }
}

Write-Host ""
Write-Host "完成。把鼠标移到宠物上按 L（或右键 → 对话）即可打开新聊天窗。"
