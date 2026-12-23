const { app, BrowserWindow } = require('electron');
const path = require('path');

app.disableHardwareAcceleration();
let done = false;

function finish(code, text) {
  if (done) return;
  done = true;
  process.stdout.write(text + '\n');
  app.exit(code);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 780,
    webPreferences: { contextIsolation: false, nodeIntegration: false, backgroundThrottling: false },
  });
  const logs = [];
  win.webContents.on('console-message', (event) => {
    logs.push('[console] ' + (event && event.message ? event.message : JSON.stringify(event)));
  });
  win.webContents.on('render-process-gone', (event, details) => {
    finish(2, logs.join('\n') + '\n[render-gone] ' + JSON.stringify(details));
  });
  try {
    await win.loadFile(path.join(__dirname, 'index.html'));
  } catch (e) {
    finish(3, logs.join('\n') + '\n[load-error] ' + String((e && e.stack) || e));
    return;
  }
  await new Promise((r) => setTimeout(r, 21500));
  let report = null;
  try {
    report = await win.webContents.executeJavaScript('JSON.stringify(window.__report)');
  } catch (e) {
    finish(4, logs.join('\n') + '\n[eval-error] ' + String((e && e.message) || e));
    return;
  }
  finish(0, logs.join('\n') + '\n[report] ' + report);
});

setTimeout(() => finish(5, '[timeout] harness did not finish'), 45000);



