# 桌宠对话增强 · dsh-pet-chat-plus

> 给 [DSH](https://github.com/deepseek-ai) 的桌面宠物换一个**真正能聊天**的窗口：常驻不关、有历史、能语音、能中断、能重试、能看你的屏幕，还能看出她的心情。

![status](https://img.shields.io/badge/status-stable-3f79e0)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-4a86ee)
![license](https://img.shields.io/badge/license-MIT-22a86a)
![deps](https://img.shields.io/badge/dependencies-0-f29915)
[![ci](https://github.com/Eiko-707/dsh-pet-chat-plus/actions/workflows/ci.yml/badge.svg)](https://github.com/Eiko-707/dsh-pet-chat-plus/actions/workflows/ci.yml)

原版宠物按 L 弹出的输入框，发完一句话窗口就关了，回复只在气泡里停留十几秒，聊两轮就找不到上文。
这个补丁把那一个输入框换成一个**常驻的对话窗**——换掉头像、名字可改、有主题、有记忆，还能让她看你的屏幕——并且加了一批原版没有的东西。

> 建立在 **[dsh-pet](https://github.com/PC2005-cloud/dsh-pet)**（作者 [PC2005-cloud](https://github.com/PC2005-cloud)，MIT）之上：
> 那只蓝毛小女仆、她的立绘与走路素材、`/chat` `/voice/hear` `/position` 接口，全部来自她的原作者。
> 本补丁只重写了「对话窗」这一层。素材版权与逐项致谢见 [CREDITS.md](CREDITS.md)。
>
> **下载**：[Releases](https://github.com/Eiko-707/dsh-pet-chat-plus/releases) — 最新 `v2.7.2` 打包（zip，解压后跑 `install.ps1`）

![界面一览：浅蓝 / 快捷词 / 位置九宫格 / 取景 / 提示条 / 夜色 / 樱粉](docs/screenshot-demo.gif)

<sub>上面是 15 秒轮播（7 帧）：浅蓝主题 → `/` 快捷词 → 位置九宫格 → 取景条 → 提示条 → 夜色 → 樱粉。
截图由 `harness/shots.js` 在 Electron 里渲染本仓库的 `chat-panel.js` 生成，喂的是测试对话，不含任何真实内容。</sub>

---

## 功能总览

一个补丁，**八组能力**，全部在同一个 328×436 的窗口里：

| 组 | 能力 |
|---|---|
| 💬 **对话** | 常驻窗口不关；自动载入最近 **40 轮**历史；滚动回看；点一条复制；一键导出 Markdown |
| ⏹ **控制** | 发送键在生成时变**停止**（真正 abort 请求）；失败一键**重试**，原话不丢；`Esc` 关闭 |
| 🎤 **语音** | 按住 **🎤 / `M`** 说话（16 kHz 录音 → 识别）；识别结果**先落进输入框**可改；`🔊` 朗读回复 |
| 👁 **看屏幕** | **看一眼**（整屏）/ **放大**（五块取景，原像素不缩放）/ **盯屏**（6 秒一次比对，画面变了主动开口） |
| 🚶 **走动** | **九宫格**点哪去哪（打 `/` 选 `📍 位置`）；也能说「去角落 / 去中间 / 回来」；真的播走路素材，按素材设计速度走、脚步不打滑 |
| 🧠 **记忆** | 亲密度 **Lv.1–10**；聊过的话题、她给你起的称呼写进 `%APPDATA%/dsh-pet-electron-helper/dsh-maid-memory.json`，下次开窗先「想起」你 |
| 🎨 **外观** | **大肥鱼（蓝鲸）SVG** 头像，随主题与情绪换色；**双击标题改名**；三套主题（浅蓝 / 夜色 / 樱粉）；情绪光晕（开心/害羞/困/生气/得意） |
| 🛠 **工程** | 单文件、零依赖、无构建；**离线 harness** 假麦克风 + 假接口跑全流程断言；幂等安装脚本 + 自动备份 + 一键卸载 |

更细的逐项对照见下面这张表。

---

## 和原版比

| | 原版 | 本补丁 |
|---|---|---|
| 对话形态 | 一次性弹框，回车即关 | **常驻窗口**，可拖动、可缩放内容区 |
| 历史 | 回复 10 秒后消失 | **自动载入最近 40 轮**，可滚动回看 |
| 语音输入 | 按住 `M` 说话，识别后直接发 | 按住 `🎤`（或 `M`），**文字先落进输入框**，能改再发 |
| 中断生成 | 不支持 | **发送键变「停止」**，随时打断 |
| 失败处理 | 要自己重打一遍 | **「重试这条」**一键重发，原话保留 |
| 复制消息 | 要自己划选 | **点一下整条复制** |
| 贴图 | 拖拽 / 截图键 | 再加 **`Ctrl+V` 直接粘贴** |
| 头像 | 女仆头像 | **内置大肥鱼（蓝鲸）SVG**：矢量、零素材文件、随主题换色 |
| 名字 | 写死 | **双击标题就能改名**，改名同步进记忆文件，换机器也记得 |
| 主题 | — | **浅蓝 / 夜色 / 樱粉**，记住你的选择 |
| 情绪 | — | 从头像**光晕颜色**看出她的心情（开心/害羞/困/生气/得意） |
| 亲密度 | — | **Lv.1–10**，每聊 5 句升一级，本地累计 |
| 快捷词 | — | 输入 **`/`** 挑一句就发（摸头、投喂、晚安…） |
| 导出 | — | 一键把整段对话**复制成 Markdown** |
| 看屏幕 | 只能整屏发一张，小字看不清 | **`👁` 看一眼** / **`放大` 五块取景（原像素）** / **`盯屏`** 自动发现变化并开口 |
| 走动 | 只能说，不能动 | **九宫格点哪去哪**，也能说「去角落 / 去中间」——真的播走路素材走过去，脚步不打滑 |
| 可测试 | — | 自带**离线 harness**（假麦克风、假接口、全流程断言） |

其他两套主题：

| 夜色 | 樱粉 |
|---|---|
| ![夜色](docs/screenshot-night.png) | ![樱粉](docs/screenshot-sakura.png) |

---

## 安装

### 一键（推荐）

```powershell
git clone https://github.com/<你的账号>/dsh-pet-chat-plus.git
cd dsh-pet-chat-plus
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

脚本会：备份 `index.html` → 放入 `chat-panel.js` → 在 `index.html` 里挂一行 `<script>` → 重启桌宠渲染进程。
**幂等**，重复跑不会重复插入。DSH_HOME 不在 `D:\dsh` 时用 `-DshHome "你的路径"`。

### 手动

1. 打开 `<DSH_HOME>\profiles\<profile>\node_modules\dsh-pet\runtime\electron-helper\`
2. 把 `chat-panel.js` 拷进去
3. 在 `index.html` 里 `sprite/menu.js` 那行后面加：
   ```html
   <script src="./chat-panel.js"></script>
   ```
4. 重启桌宠：关掉 DSH，或直接结束 `electron-helper\main.js` 那个进程（宿住会自动拉起）

### 卸载

```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

---

## 使用

三种打开方式：**`Ctrl + Shift + L`**（全局，鼠标在哪都行）、悬停宠物按 **`L`**、右键 → **对话**。

### 换个名字

**双击标题**（默认「大肥鱼」）直接改，`Enter` 确认、`Esc` 取消。
名字同时写进 `dsh-maid-memory.json` 的 `petName`，也会跟着导出、清空对话、输入框提示一起变；
想改默认值（给 fork 用）就改 `chat-panel.js` 顶部的 `DEFAULT_NAME`，长度上限 `NAME_LIMIT = 16`。

| 操作 | 作用 |
|---|---|
| `Ctrl + Shift + L` | 全局打开/收起对话窗，不用先找到宠物 |
| `Enter` | 发送 |
| `Shift + Enter` | 换行 |
| `Esc` | 关闭窗口 |
| 按住 `🎤` / 按住 `M` | 说话，松手出文字（可改再发） |
| `S` | 截图送图（宠物原有的能力，仍可用） |
| 点任意一条消息 | 复制这条 |
| `Ctrl + V` | 直接粘贴剪贴板里的图 |
| 输入 `/` | 弹出快捷词，`↑↓` 选，`Enter` 直接发 |
| 生成中点「停止」 | 立刻中断 |
| `🎨` | 换主题 |
| 双击标题 | 给她改名 |
| `💾` | 导出 Markdown 到剪贴板 |
| `🔊` | 朗读她的回复（开/关） |
| `🧹` | 清空对话（3 秒内点第二下确认） |
| `👁` | 让她看一眼你的屏幕（抓一帧、附上去、直接问） |
| `放大` | 弹出取景条：**中间一块 / 左上 / 右上 / 左下 / 右下**，只发那一块（原像素，不走整屏压缩，小字能看清） |
| `盯屏` | 每 6 秒比对一次画面，**变了就主动开口**问她看到了什么（最多 20 次） |
| 打 `/` 选 `📍 位置` | 弹出**九宫格**：左上 / 上中 / 右上 / 左中 / 正中 / 右中 / 左下 / 下中 / 右下 + 回家，点哪她去哪（按钮默认收在快捷词里，工具行只留 `盯屏` `放大`） |
| 说「去角落待着」 | 她**真的走过去**——走到离你最远的那个角，并停掉漫游；对话窗跟着她一起挪 |
| 说「去屏幕中间」 | 认「中间 / 正中 / 上面 / 下面 / 左边 / 右边 / 任务栏」这些方位词，走到对应格子 |
| 说「回来」 | 回到配置里的初始角落（等价于右键菜单「回到初始位置」） |

走动是**真的走路**，不是整体平移：窗口位移由本插件自己插值（起步和收尾各缓一小段，中间匀速），
同时播放 dsh-pet 自带的走位素材（本机是「螃蟹走路」「原地左转奔跑」这类 webm），
朝向按行进方向翻转，到位后收掉走路段回到待机，对话窗全程跟着她。

**脚步不打滑的算法**：这些素材本身是 10.042 秒的 webm，前后各留 `lead`/`tail` 秒起步收势，
中间才真正走出去 `minDist~maxDist` 像素 —— 于是每种动作都有一个"设计速度"
（螃蟹走路约 24.8 px/s、原地左转奔跑约 63 px/s）。本插件按设计速度算窗口用时，
距离远了用 `playbackRate` 同比例加速（上限 3.2×），脚步频率和窗口速度始终一致；
而且只循环 `lead → duration-tail` 那一小段，避免把"站定收势"的帧也拿来走。

> 为什么不用它内置的漫游驱动：`startMoveDrive` 只沿 X 轴插值、落点还是随机的，
> 去不了指定位置。所以位置自己算、动画仍旧用它的素材。
> 到位之后才把位置同步给宿主 `/position`（让宿主也记住），避免两套驱动同时拉窗口导致抖动。

位置九宫格、取景条、`/` 快捷词长这样：

![位置](docs/screenshot-position.png)

![取景](docs/screenshot-zoom.png)

![快捷词](docs/screenshot-slash.png)

出错时不再是刺眼的红字，而是一条浮在输入框上方的柔和提示——**它绝对定位，不占布局**，
提示再长也撑不大窗口，点一下就能关掉：

![提示条](docs/screenshot-toast.png)

---

## 她会记得你

亲密度、聊过的话题、你对她的称呼、第一次见面和最后一次说话的时间，全部落在
`%APPDATA%\dsh-pet-electron-helper\dsh-maid-memory.json`（macOS / Linux 是对应的 userData 目录）。
**不依赖网页 localStorage**，所以：

- 换个窗口、重启 DSH、甚至重装插件，她都还记得你；
- 文件是纯 JSON，可以随手备份、改、删（删掉就是「初次见面」）。

开窗时她会先把记忆带进上下文，例如：

> （之前聊过：党的二十届三中全会精神；你平时叫我「小林」；我们已经聊了 12 句。

头部副标题也会变成 **`Lv.8 · 聊过 18 句 · 记得 2 个话题`**，点它展开完整记忆。

想让她改口，直接在聊天里说「以后叫我老王」就行——她会回一句
`记住啦，以后叫你「老王」`，并写进记忆文件。

```jsonc
{
  "version": 1,
  "firstMet": "2026-12-01T08:00:00.000Z",
  "lastSeen": "2026-12-23T02:05:16.140Z",
  "callsign": "老王",
  "affinity": 36,
  "rounds": 19,
  "topics": [{ "text": "党的二十届三中全会精神", "at": "2026-12-20T08:00:00.000Z" }]
}
```

---

## 它是怎么工作的

**零依赖、无构建**，一共两个文件：

| 文件 | 位置 | 干什么 |
|---|---|---|
| `chat-panel.js` | 渲染端，`index.html` 里多一行 `<script>` | 整个聊天窗 |
| `maid-main.js` | 主进程，`main.js` 末尾多一行 `require` | 全局热键、记忆文件读写 |

渲染端：dsh-pet 里所有「打开对话」的入口最终都会走到同一个函数：

```js
// runtime/electron-helper/sprite/menu.js
const m = S.mountChatDialog({ petId, baseUrl, surface: 'desktop', ... });
```

`chat-panel.js` 在加载时把它接管掉：

```js
PetShared.mountChatDialog = mountChatPanel;
```

因此**一个覆盖同时接管了「右键菜单」和「L 键」两条打开路径**，也不需要改 dsh-pet 的任何逻辑。

主进程侧只做两件渲染端做不到的事：

- `globalShortcut.register('CommandOrControl+Shift+L', …)` —— 把 `toolbar:toggle` 发给宠物窗，
  渲染端收到后立刻弹窗（所以热键和"悬停按 L"进的是同一个抽屉）；
- 记忆文件 —— 走 `ipcMain.handle('dsh-maid:read-memory' / 'write-memory')`，
  路径 `app.getPath('userData')/dsh-maid-memory.json`。

`preload.js` 只补了两个方法（`readMemory` / `writeMemory`），其余桥接保持 dsh-pet 原样。

聊天后端完全沿用 dsh-pet 自己的接口：

- `GET/POST/DELETE <prefix>/chat` —— 读历史、发消息、清空
- `POST <prefix>/voice/hear` —— 语音识别
- `petBridge.captureScreen()` —— 由 dsh-pet 的 `main/ipc.js` 抓一帧屏幕（物理像素、JPEG），
  随后**和普通上传图片走同一条附件通道**，不引入新接口、不落盘

所以**不需要另配 API Key**，模型跟随 DSH 当前的默认模型（和宠物碎碎念用的是同一个）。

---

## 兼容性

- dsh-pet `>= 0.4.0`（开发时针对 `0.4.14`）
- DSH `0.3.x`
- Windows / macOS / Linux —— 纯 HTML/CSS/JS，跟随 dsh-pet 的 Electron 渲染端

> ⚠️ 升级或重装 dsh-pet 会覆盖 `node_modules` 里的文件，补丁随之失效。**重跑一次 `install.ps1` 即可**。

### 想自己改这个文件的话，这两个接口别漏

dsh-pet 会把对话窗句柄存成 `sprite.chatMount`，然后回调它：

- `chatMount.el` —— 根节点（判定「焦点是否在窗里」用，决定宠物身上按 `M` 能不能说话）
- `chatMount.refreshLayout()` —— **宠物窗口每挪一次都会调用**（见 `sprite.js:183` 的
  `sendBounds`）。缺了它会抛 `TypeError`，后果非常迷惑：宠物内部坐标变了，但窗口一步都不动，
  **表现为「对话窗开着时她完全不能移动」**（拖动、抛掷、宿主 `/position` 全废）。
  这个 bug 真实存在过，2.5.2 修的就是它。

另外根节点要带 `.dsh-pet-chat` 类名——`sprite/input.js` 按这个选择器登记可点区域，
少了它窗口会「看得见、点不动」。

---

## 开发与测试

```bash
npm run check      # 语法检查
npm test           # 用 Electron 跑离线 harness
```

先把两份文件拷进 `harness/`（`shared-core.js` 是 dsh-pet 的，不随本仓库分发）：

```powershell
Copy-Item "$env:DSH_HOME\profiles\desktop\node_modules\dsh-pet\runtime\electron-helper\shared-core.js" .\harness\
Copy-Item .\chat-panel.js .\harness\
```

`harness/` 里用假的 `getUserMedia` / `AudioContext` / `fetch` / `petBridge.captureScreen`，
把整个交互跑一遍并输出断言 JSON：
加载历史、发消息、按住说话→识别落字、换主题、导出、`/` 快捷词、失败后重试、
看一眼屏幕、放大取景、盯屏自动开口、全局热键 `__DMC.toggle()`、记忆读写与称呼、关闭清理。

当前结果（节选）：

```json
{ "hearWorked": true, "themeAfter1": "night", "themeAfter2": "sakura",
  "slashCount": 9, "quickSent": true, "rowsGrew": true,
  "lookSent": true, "zoomSent": true, "watchSpoke": true,
  "watchHint": "盯屏中 · 已提醒 1 次", "pickCount": 5,
  "memorText": "Lv.8 · 聊过 18 句 · 记得 2 个话题",
  "callsignWritten": "老王", "hotkeyOpened": 1, "rootGone": true }
```

---

## 已知限制

- 全局热键固定为 `Ctrl+Shift+L`，**没做自定义设置项**（要改直接改 `maid-main.js` 里的 `HOTKEY`）。
- 热键是**全局独占**：若与别的软件冲突，`globalShortcut.register` 会返回 false，日志里会打出
  `[dsh-maid-chat] 全局热键注册失败`，此时悬停按 `L` 依旧可用。
- 语音只做「输入」；朗读走 `🔊` + dsh-pet 的语音合成，两者是不同通道。
- 主题、亲密度、记忆文件都存在本地，换机器不跟随（记忆文件可以直接拷走）。
- 情绪判定是本地关键词，不额外调模型——所以它会偶尔判错，但**零延迟零费用**。
- **看屏幕不等于会动手**：她只能「看到」画面并把内容讲给你听，没有点鼠标/敲键盘/跑命令的权限。
  要她真的「办事」（改文件、点按钮），得接入 DSH 的 Agent / 工具通道，那是另一件事。
- 盯屏是**整屏指纹比对**（缩到 64×36 灰度算平均差），对那种缓慢渐变的动画不敏感；
  每 6 秒一次、最多 20 次，是为省 token 定的。

## Roadmap

- [ ] 框选一块再让她看（现在只能取屏幕正中间）
- [ ] 接 DSH Agent，让她真的能动手（不止看图）
- [ ] 多宠物切换
- [ ] 记忆文件加加密/多宠物分文件
- [ ] 导出成 `.md` 文件而不是只进剪贴板
- [ ] 英 / 日文本地化
- [ ] 把补丁做成 dsh-pet 的正式扩展点，而不是覆盖函数（需要上游配合）

## 许可证

[MIT](LICENSE)

本项目**不是** dsh-pet 的官方项目。补丁只改本机安装目录里的两个文件，不改上游 npm 包，也不向你收集任何数据。

## 出处与致谢

没有 **[dsh-pet](https://github.com/PC2005-cloud/dsh-pet)**（作者 **PC2005-cloud**，MIT）就没有这个项目：
桌面宠物的窗口、渲染、动画、`/chat` 与语音接口全是它的，本项目只是把它那个「按 L 弹出的一次性输入框」
（`PetShared.mountChatDialog`）整体换成常驻窗口。宠物立绘与走路素材同样来自 dsh-pet，版权归原作者。
头像里的蓝鲸 SVG 是本项目手绘的，没有复用它的图片文件。

另外感谢 **DeepSeek Harness**（宿主，MIT）与 **Cordis**（插件框架）——
模型调用、窗口容器、槽位体系都由它们提供。

完整的逐项出处、接口参考与致谢名单见 **[CREDITS.md](CREDITS.md)**。
若某处归属写错或漏了，欢迎开 issue 指正。
