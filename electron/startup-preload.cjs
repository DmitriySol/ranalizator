const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('startup', {
  install: () => ipcRenderer.send('startup-install'),
  skip: () => ipcRenderer.send('startup-skip'),
  onStatus: listener => ipcRenderer.on('startup-status', (_event, state) => listener(state))
});
