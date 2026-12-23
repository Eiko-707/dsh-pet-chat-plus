v2.7.3 —— 截图换成测试数据 + 一个小修复。

## 这一版改了什么

**修复**
- 打 `/` 选「📍 位置」之后，输入框里那个 `/` 不再残留在里面。

**文档（重点）**
- README 里的**所有截图和那张轮播 GIF 全部重拍**。之前是从真机裁的，画面里带着真实聊天内容；
  现在改成在 Electron 里渲染本仓库的 `chat-panel.js`、喂一组测试对话再截，
  界面一模一样但不含任何真实信息。
- 新增两张：`/` 快捷词列表、取景条（放大五块）。
- GIF 从 6 帧变 7 帧：浅蓝 → 快捷词 → 位置九宫格 → 取景 → 提示条 → 夜色 → 樱粉。

## 下载

`dsh-pet-chat-plus-2.7.3.zip` — 解压后：

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

## 说明

- 这是**补丁**，装在 dsh-pet 的 `node_modules` 里；dsh-pet 升级/重装会覆盖，重跑一次 `install.ps1` 即可。
- 立绘与走路素材版权归 dsh-pet 作者 PC2005-cloud，详见 `CREDITS.md`。
- CI：语法检查 + 断言补丁点存在。
