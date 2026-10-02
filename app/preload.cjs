const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
    init: () => ipcRenderer.invoke('init'),
    updateControl: (id, data, page) => ipcRenderer.invoke('control:update', id, data, page),
    setPage: i => ipcRenderer.invoke('page:set', i),
    addPage: mode => ipcRenderer.invoke('page:add', mode),
    setPageParent: (i, parentId) => ipcRenderer.invoke('page:parent', i, parentId),
    overrideKey: (page, id) => ipcRenderer.invoke('key:override', page, id),
    inheritKey: (page, id) => ipcRenderer.invoke('key:inherit', page, id),
    renamePage: (i, name) => ipcRenderer.invoke('page:rename', i, name),
    deletePage: i => ipcRenderer.invoke('page:delete', i),
    setPageAuto: (i, contexts) => ipcRenderer.invoke('page:auto', i, contexts),
    setAutoPages: on => ipcRenderer.invoke('autopages', on),
    updateRules: rules => ipcRenderer.invoke('rules:update', rules),
    testRule: trigger => ipcRenderer.invoke('rules:test', trigger),
    setCurrent: (id, index) => ipcRenderer.invoke('control:current', id, index),
    test: (id, trigger) => ipcRenderer.invoke('control:test', id, trigger),
    setBrightness: v => ipcRenderer.invoke('brightness', v),
    eliteBindings: () => ipcRenderer.invoke('elite:bindings'),
    pickImage: () => ipcRenderer.invoke('image:pick'),
    on: (channel, fn) => ipcRenderer.on(channel, (_e, data) => fn(data)),
})
