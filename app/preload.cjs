const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
    init: () => ipcRenderer.invoke('init'),
    updateControl: (id, data) => ipcRenderer.invoke('control:update', id, data),
    setCurrent: (id, index) => ipcRenderer.invoke('control:current', id, index),
    test: (id, trigger) => ipcRenderer.invoke('control:test', id, trigger),
    setBrightness: v => ipcRenderer.invoke('brightness', v),
    eliteBindings: () => ipcRenderer.invoke('elite:bindings'),
    pickImage: () => ipcRenderer.invoke('image:pick'),
    on: (channel, fn) => ipcRenderer.on(channel, (_e, data) => fn(data)),
})
