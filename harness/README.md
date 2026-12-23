# 离线测试 harness

用一个真的 Electron 渲染进程跑 `chat-panel.js`，把交互全流程走一遍并输出断言 JSON。

## 为什么 `shared-core.js` 不在仓库里

`shared-core.js` 是 **dsh-pet 自己的文件**（`PetShared` 的实现，含 `CHAT_CSS`、语音、气泡等）。
它是上游项目的一部分，不随本项目分发。跑测试前请从你自己的安装里拷过来：

```powershell
$helper = "$env:DSH_HOME\profiles\desktop\node_modules\dsh-pet\runtime\electron-helper"
Copy-Item "$helper\shared-core.js" .\harness\shared-core.js
Copy-Item ".\chat-panel.js" .\harness\chat-panel.js
```

## 跑

```powershell
# ELECTRON_RUN_AS_NODE 会让 electron 以纯 Node 方式启动，必须先删掉
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
& "<你的 DSH 安装目录>\electron\electron.exe" .\harness\main.js
```

`electron.exe` 是 dsh-pet 自己下载的 Electron 运行时（通常在 `$env:DSH_HOME\electron\electron.exe`），
也可以用 `npm i -D electron` 装一个。

## 断言覆盖

| 用例 | 断言键 |
|---|---|
| 挂载与 API 形状 | `stage`、`apiKeys` |
| 历史载入 | `afterHistory.rows` |
| 发消息 | `afterSend.rows`、`sentCallback` |
| 按住说话 → 识别落字 | `hearWorked` |
| 换主题 | `themeAfter1/2/3` |
| 导出 Markdown | `exportFlash` |
| `/` 快捷词浮层与选择 | `slashCount`、`slashMoved.slashSel` |
| 快捷词直接发送 | `quickSent` |
| 亲密度升级 | `afterQuick.sub` |
| 失败 → 重试 | `retryOn`、`rowsGrew` |
| 关闭清理 | `rootGone`、`closedCallback` |

假件全是本地 stub：`getUserMedia` / `AudioContext`（每 60ms 喂 4096 个样本）/ `fetch`。
