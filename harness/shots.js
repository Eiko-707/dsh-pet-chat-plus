/* 用真实渲染引擎把对话窗画出来，截成 PNG。
 * 一次进程只截一张：electron shots.js <输出目录> <文件名> <kind> <theme>
 * 跑之前先 Remove-Item Env:ELECTRON_RUN_AS_NODE
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || path.join(__dirname, '..', 'docs');
const FILE = process.argv[3] || 'screenshot-light.png';
const KIND = process.argv[4] || 'chat';
const THEME = process.argv[5] || 'light';
const LOG = path.join(OUT, 'shots.log');

function log(line) {
  try { fs.appendFileSync(LOG, '[' + FILE + '] ' + line + '\n', 'utf8'); } catch (e) {}
  try { process.stdout.write(line + '\n'); } catch (e) {}
}

let done = false;
let painted = false;
let lastImage = null;
function finish(code, text) {
  if (done) return;
  done = true;
  log(text);
  app.exit(code);
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 392,
    height: 480,
    useContentSize: true,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setSkipTaskbar(true);
  try {
    await win.loadFile(path.join(__dirname, 'preview.html'));
  } catch (e) {
    finish(3, '[load-error] ' + String((e && e.stack) || e));
    return;
  }
  try {
    const script =
      'Promise.race([window.__prep(' +
      JSON.stringify(KIND) + ',' + JSON.stringify(THEME) +
      '), new Promise(function(r){setTimeout(function(){r("timeout")},9000)})])';
    const res = await win.webContents.executeJavaScript(script);
    log('prep=' + JSON.stringify(res));
    /* 隐藏窗口不会合成新帧，capturePage 会拿到旧画面；短暂出一下窗再截 */
    win.showInactive();
    await new Promise((r) => setTimeout(r, 650));
    const img = await win.webContents.capturePage();
    win.hide();
    const p = path.join(OUT, FILE);
    fs.writeFileSync(p, img.toPNG());
    finish(0, 'ok painted=' + painted + ' ' + JSON.stringify(img.getSize()) + ' ' + fs.statSync(p).size);
  } catch (e) {
    finish(4, '[err] ' + String((e && e.message) || e));
  }
});

setTimeout(() => finish(5, '[timeout] shot did not finish'), 25000);
