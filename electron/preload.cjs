const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('woundscan', {
  platform: process.platform,
  electron: process.versions.electron,
});