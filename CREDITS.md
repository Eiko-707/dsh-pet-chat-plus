# 出处与致谢

这个项目不是一个从零写起的插件，它是**站在 dsh-pet 肩膀上的一层补丁**。
下面把「用了谁的什么」一条条写清楚，也同样把「谢谁」写清楚。

---

## 一、基础代码与项目

### dsh-pet —— 本项目的宿主插件（MIT）

- 仓库：<https://github.com/PC2005-cloud/dsh-pet>
- 作者：**PC2005-cloud**
- 许可：MIT
- 本项目用到它的部分：
  - `runtime/electron-helper/`：桌面宠物窗口、精灵渲染、`PetShared` 运行时对象，全部是它写的；
  - `PetShared.mountChatDialog()`：原版的「按 L 弹出的输入框」，本项目**就是把这个函数换掉**；
  - `PetShared.CHAT_CSS` / `CHAT_HOTKEY_HINT` 等运行时导出与约定；
  - 宿主路由 `POST /chat`、`GET /chat?rounds=`、`DELETE /chat`、`POST /voice/hear`、`POST /position`；
  - 语音识别的录音参数与上传格式（16 kHz 单声道 PCM16 → base64），本项目按它的实现复刻了一份，因为该能力没有对外导出；
  - `chatMount` 的契约（`el`、`close`、`flash`、`setImageFile`、`setEncoded`、`startHear`、`stopHear`、`refreshLayout`）与 `.dsh-pet-chat` 这个可点区域类名。
- 本项目的做法：**不改上游 npm 包**，只在本机安装目录里覆盖一个脚本、在 `main.js` / `preload.js` 各挂一处三行补丁。

### 宠物形象与美术素材

- 「蓝毛小女仆」立绘、走路/待机动画素材（`螃蟹走路`、`原地漂浮踏步`、`原地左转奔跑` 等 `.webm`）、
  以及「吃白饭的大肥鱼」这一形象，均来自 **dsh-pet 自带素材**，版权归原作者 **PC2005-cloud**。
- 本项目头像里的**蓝鲸 SVG 是手绘原创**（圆身、白肚、闭眼笑、喷水、腮红），
  灵感来自上面那个「吃白饭的大肥鱼」，但**没有复用它的任何像素或文件**——这样仓库里不含第三方图片资源。

### DeepSeek Harness（DSH）—— 运行宿主（MIT）

- 仓库：<https://github.com/deepseek-ai>
- 本项目跑在 DSH 桌面端里：窗口容器、模型调用（`llm.stream`）、设置项、插件加载全由它提供。
- 感谢 **DeepSeek 团队**把插件机制开放到「可以覆盖渲染函数」这种程度，才有了这类改法的空间。

### Cordis —— 插件与服务框架

- 仓库：<https://github.com/cordiverse/cordis>
- DSH 的插件/服务/依赖注入都建立在 Cordis 之上（`ctx.slots`、`ctx.effect`、`ctx.inject`）。
  本项目虽然是纯补丁、没直接 `import` 它，但调用的每一个 `ctx` API 都来自它。

---

## 二、接口与思路上的参考

| 参考对象 | 参考了什么 |
|---|---|
| dsh-pet `src/client/chat/*` 的类型声明 | `ChatDialogOptions` / `ChatDialogMount` 的字段与返回接口，本项目的 `mountChatPanel()` 保持同签名 |
| dsh-pet `sprite/motion.js` `moveToCenter()` | 走路时的坐标语义（归一化 + `line` 模式需要 `duration`） |
| dsh-pet `sprite/playback.js` 的 `leadSec` / `tailSec` | 「素材首尾是过渡帧」这件事；本项目据此只循环中间那段，避免走两步就停一下 |
| DSH 官方插件文档（`dsh-doc` 技能） | UI 插件的 `dsh.client` 声明、`ctx.slots.inject` 的用法、主题 token `--dsw-alias-*` 的用法 |

> 除此之外，`chat-panel.js` / `maid-main.js` / `install.ps1` 三个文件里的代码是本项目自己写的；
> 仓库里没有拷贝其它项目的源码。`harness/shared-core.js` 只在**本地跑离线测试**时当作测试替身使用，
> 已写进 `.gitignore`，**不随仓库分发**。

---

## 三、特别感谢

- **PC2005-cloud**：写了 dsh-pet，还留了 `mountChatDialog` 这种可以整体替换的接缝。
  没有这个接缝，这个项目只能靠改源码 fork，根本不可能以「一个补丁 + 三个挂载点」的形式存在。
- **DeepSeek 与 DSH 团队**：桌面端插件体系、模型接口、还有能让人一眼看懂的插件文档。
- **DSH 插件社区的作者们**（dsh-market 上那些插件）：这个生态里的各种玩法，
  直接影响了本项目「把宠物当成一个能聊天、能看屏幕、能走动的角色」这个方向。

如果上面有任何一处归属写错了或者漏了，欢迎开 issue 指出来，我会改。

---

## 四、许可

本项目自身以 **MIT** 发布（见 [LICENSE](LICENSE)）。
上游 dsh-pet 同样是 MIT；你若二次分发本项目，请一并保留上游的版权声明。
