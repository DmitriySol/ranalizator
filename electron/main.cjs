const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';

if (process.platform === 'win32' && /^6[.][23]([.]|$)/.test(require('os').release())) {
  app.disableHardwareAcceleration();
}

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 980,
    minWidth: 800,
    minHeight: 600,
    title: 'Ранализатор',
    backgroundColor: '#0f172a',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);
  if (app.isPackaged) {
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  if (!app.isPackaged) {
    mainWindow.loadURL(DEV_URL);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

app.setAppUserModelId('com.ranalizator.app');

if (primary) app.whenReady().then(() => {
  if (app.isPackaged && process.platform === "win32") {
    require("./startup.cjs").startWithUpdate(createWindow);
  } else {
    createWindow();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});