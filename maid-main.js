/**
 * 桌宠对话窗补丁：主进程侧两件事
 *
 * 1. **全局热键** `Ctrl+Shift+L` —— 不管光标在哪、宠物被谁挡住，都能一键把对话窗叫出来。
 *    原版只能「鼠标悬停在宠物身上按 L」，宠物躲在窗口后面时基本按不到。
 * 2. **记忆文件** —— 亲密度 / 称呼 / 聊过的话题落成一个小 JSON，装在 Electron 的 userData 里，
 *    渲染端通过 preload 桥读写。关掉 DSH、重启电脑都还在。
 *
 * 这个文件不改 dsh-pet 的任何逻辑，只被 main.js 末尾 require 一次；出错不影响桌宠本身。
 *
 * @module dsh-pet-desktop-chat/maid-main
 */
const { app, globalShortcut, ipcMain, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

/** 默认热键；真要改就改这里（Electron accelerator 语法） */
const HOTKEY = 'CommandOrControl+Shift+L';
const MEMORY_FILE = 'dsh-maid-memory.json';
/** 主进程推给渲染端的事件名，chat-panel.js 里监听同名 */
const HOTKEY_EVENT = 'dsh-maid-hotkey';

function memoryPath() {
  try {
    return path.join(app.getPath('userData'), MEMORY_FILE);
  } catch (e) {
    return null;
  }
}

function pickRendererWin() {
  const wins = BrowserWindow.getAllWindows().filter((w) => w && !w.isDestroyed() && w.webContents);
  const petWin = wins.find((w) => {
    try {
      const url = w.webContents.getURL() || '';
      return url.indexOf('electron-helper') >= 0 || url.indexOf('index.html') >= 0;
    } catch (e) {
      return false;
    }
  });
  return petWin || wins[0] || null;
}

ipcMain.handle('dsh-maid:read-memory', () => {
  const file = memoryPath();
  if (!file) return null;
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    return null; // 第一次跑还没有文件，正常
  }
});

ipcMain.handle('dsh-maid:write-memory', (event, payload) => {
  const file = memoryPath();
  if (!file) return false;
  try {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
    fs.writeFileSync(file, text, 'utf8');
    return true;
  } catch (e) {
    console.error('[dsh-maid-chat] 记忆写盘失败:', String(e && e.message ? e.message : e));
    return false;
  }
});

app.whenReady().then(() => {
  let ok = false;
  try {
    ok = globalShortcut.register(HOTKEY, () => {
      const win = pickRendererWin();
      if (!win) return;
      win.webContents
        .executeJavaScript("window.dispatchEvent(new CustomEvent('" + HOTKEY_EVENT + "'))", true)
        .catch(() => {});
    });
  } catch (e) {
    console.error('[dsh-maid-chat] 热键注册异常:', String(e && e.message ? e.message : e));
  }
  if (ok) console.error('[dsh-maid-chat] 全局热键已注册: ' + HOTKEY);
  else console.error('[dsh-maid-chat] 全局热键注册失败（可能被别的程序占用）: ' + HOTKEY);
});

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch (e) {
    /* ignore */
  }
});
