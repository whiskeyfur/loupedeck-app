const { contextBridge, ipcRenderer } = require('electron')

// The on-screen virtual device: frames come in, input goes out
contextBridge.exposeInMainWorld('vdev', {
    onFrame: fn => ipcRenderer.on('vdev:frame', (_e, frame) => fn(frame)),
    input: ev => ipcRenderer.send('vdev:input', ev),
})
