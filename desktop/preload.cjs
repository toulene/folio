const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('folioDesktop', { openData: () => ipcRenderer.invoke('open-data') });
