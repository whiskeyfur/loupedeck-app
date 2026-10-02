const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('camera', { capture: (dataUrl, view) => ipcRenderer.invoke('capture', dataUrl, view), v4l2: (name, value) => ipcRenderer.invoke('v4l2', name, value) })
