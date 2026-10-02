const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('camera', { capture: dataUrl => ipcRenderer.invoke('capture', dataUrl) })
