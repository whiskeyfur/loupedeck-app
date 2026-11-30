const { contextBridge, ipcRenderer } = require('electron')

// The on-screen virtual device: frames come in, input goes out
// The decks are described by mods, which are loaded in the main process, so
// this window has to be told what its model is before it draws itself. Read
// here and now, because the page has no chance to wait for it.
const decks = ipcRenderer.sendSync('decks:sync')

contextBridge.exposeInMainWorld('vdev', {
    decks,
    onFrame: fn => ipcRenderer.on('vdev:frame', (_e, frame) => fn(frame)),
    input: ev => ipcRenderer.send('vdev:input', ev),
})
