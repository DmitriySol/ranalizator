const { app, BrowserWindow, ipcMain } = require('electron');
const { spawn } = require('child_process');
const { mkdtemp, rm, readFile } = require('fs/promises');
const { tmpdir } = require('os');
const path = require('path');
const { check, assetStream, saveVerified } = require('./update-service.cjs');

async function launchInstaller(file, directory) {
  const script = await readFile(path.join(__dirname, 'finish-update.ps1'), 'utf8');
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true, detached: true, stdio: 'ignore',
    env: { ...process.env, RAN_INSTALLER: file, RAN_WORK: directory,
      RAN_APP: process.execPath, RAN_PID: String(process.pid) }
  });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('spawn', resolve);
  });
  child.unref();
}

async function startWithUpdate(openApp) {
  const win = new BrowserWindow({
    width: 510, height: 370, resizable: false, title: 'Ранализатор',
    backgroundColor: '#102135', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'startup-preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  const controller = new AbortController();
  let asset;
  let busy = false;
  function show(state) {
    if (!win.isDestroyed()) win.webContents.send('startup-status', state);
  }
  function proceed() {
    if (win.isDestroyed()) return;
    openApp();
    win.close();
  }
  function skip(event) {
    if (event.sender === win.webContents && asset && !busy) proceed();
  }
  async function install(event) {
    if (event.sender !== win.webContents || !asset || busy) return;
    busy = true;
    let directory;
    try {
      show({ text: 'Загрузка версии ' + asset.version, percent: 0 });
      directory = await mkdtemp(path.join(tmpdir(), 'ranalizator-update-'));
      const file = path.join(directory, 'Setup.exe');
      const stream = await assetStream(asset.url, controller.signal);
      await saveVerified(stream, file, asset, percent =>
        show({ text: 'Загрузка версии ' + asset.version + ' · ' + percent + '%', percent }), controller.signal);
      if (win.isDestroyed()) throw new Error('Окно закрыто');
      show({ text: 'Устанавливаем обновление…' });
      await launchInstaller(file, directory);
      app.quit();
    } catch (error) {
      console.warn('Update download:', error.message);
      if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
      busy = false;
      show({ text: 'Обновление не установлено. Повторите загрузку или пропустите.', offer: true });
    }
  }
  ipcMain.on('startup-install', install);
  ipcMain.on('startup-skip', skip);
  win.once('closed', () => {
    controller.abort();
    ipcMain.removeListener('startup-install', install);
    ipcMain.removeListener('startup-skip', skip);
  });
  try {
    await win.loadFile(path.join(__dirname, 'startup.html'));
    const timeout = setTimeout(() => controller.abort(), 6500);
    try { asset = await check(app.getVersion(), controller.signal); }
    finally { clearTimeout(timeout); }
  } catch (error) {
    console.warn('Startup check:', error.message);
  }
  if (asset) show({ text: 'Доступна версия ' + asset.version, offer: true });
  else proceed();
}

module.exports = { startWithUpdate };
