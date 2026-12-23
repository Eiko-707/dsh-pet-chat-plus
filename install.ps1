<#
  dsh-pet-chat-plus 安装器（幂等，可重复跑）
  渲染端：备份 index.html → 放入 chat-panel.js → 在 index.html 里挂上 <script>
  主进程：放入 maid-main.js → 在 main.js 末尾接一行 require → preload.js 补三个桥方法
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
$mainPatch = Join-Path $here 'maid-main.js'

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

if (-not (Test-Path $source)) { throw "找不到 chat-panel.js：$source" }
if (-not (Test-Path $mainPatch)) { throw "找不到 maid-main.js：$mainPatch" }
$dir = Find-HelperDir -homeDir $DshHome -profile $Profile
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

$mainPath = Join-Path $dir 'main.js'
$preloadPath = Join-Path $dir 'preload.js'
foreach ($f in @($mainPath, $preloadPath)) {
  $bak = Join-Path $dir ((Split-Path -Leaf $f) + '.original')
  if ((Test-Path $f) -and -not (Test-Path $bak)) {
    Copy-Item $f $bak -Force
    Write-Host "已备份 $([System.IO.Path]::GetFileName($f)) → $([System.IO.Path]::GetFileName($bak))"
  }
}

Copy-Item $source (Join-Path $dir 'chat-panel.js') -Force
Write-Host "已放入 chat-panel.js"
Copy-Item $mainPatch (Join-Path $dir 'maid-main.js') -Force
Write-Host "已放入 maid-main.js（主进程补丁）"

# --- 主进程：末尾接一行 require（幂等，靠标记行判断） ---
$mainText = [System.IO.File]::ReadAllText($mainPath)
$mainTag = 'require(''./maid-main.js'');'
if ($mainText -match [regex]::Escape($mainTag)) {
  Write-Host "main.js 已挂过补丁，跳过"
} else {
  $block = "`r`n/* dsh-pet-chat-plus: 全局热键 + 记忆文件（补丁入口，删掉本行即卸载） */`r`ntry { $mainTag } catch (e) { console.error('[dsh-maid-chat] main patch failed', e); }`r`n"
  [System.IO.File]::WriteAllText($mainPath, $mainText.TrimEnd() + "`r`n" + $block, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "已在 main.js 末尾接入 maid-main.js"
}

# --- preload：补记忆读写两个桥方法（幂等，靠标记判断） ---
$preText = [System.IO.File]::ReadAllText($preloadPath)
$preTag = 'dsh-maid:read-memory'
if ($preText -match [regex]::Escape($preTag)) {
  Write-Host "preload.js 已有记忆桥，跳过"
} else {
  $anchor = '  // 截一帧桌面（宠物所在那块屏）：一次性读取，不建流、不留存。'
  if ($preText -notmatch [regex]::Escape($anchor)) {
    Write-Warning "preload.js 结构与预期不同，跳过记忆桥（其余功能不受影响）"
  } else {
    $bridge = @'
  // 记忆文件读写：主进程把 JSON 落在 userData\dsh-maid-memory.json，渲染端只管字节。
  readMemory() {
    return ipcRenderer.invoke('dsh-maid:read-memory');
  },
  writeMemory(text) {
    return ipcRenderer.invoke('dsh-maid:write-memory', text);
  },
'@
    $bridge = $bridge -replace "`r?`n", "`r`n"
    $preText = $preText.Replace($anchor, $bridge + "`r`n" + $anchor)
    [System.IO.File]::WriteAllText($preloadPath, $preText, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "已在 preload.js 加入 readMemory / writeMemory"
  }
}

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
Write-Host ""
Write-Host "完成。三种打开方式：Ctrl+Shift+L（全局）/ 悬停按 L / 右键 → 对话。"
