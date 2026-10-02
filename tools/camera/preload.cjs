const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('camera', { capture: dataUrl => ipcRenderer.invoke('capture', dataUrl), v4l2: (name, value) => ipcRenderer.invoke('v4l2', name, value) })
