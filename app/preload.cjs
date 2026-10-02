const { contextBridge, ipcRenderer } = require('electron')

// The editor works on one device at a time; device-specific calls go to it
let device = 'ct'
const call = (channel, ...args) => ipcRenderer.invoke(channel, device, ...args)

contextBridge.exposeInMainWorld('api', {
    setDevice: d => { device = d },
    devices: () => ipcRenderer.invoke('devices'),
    renameDevice: (id, name) => ipcRenderer.invoke('device:rename', id, name),
    addVirtual: model => ipcRenderer.invoke('device:addVirtual', model),
    openWindow: id => ipcRenderer.invoke('device:openWindow', id),
    forgetDevice: id => ipcRenderer.invoke('device:forget', id),
    init: () => call('init'),
    updateControl: (id, data, page) => call('control:update', id, data, page),
    setPage: i => call('page:set', i),
    addPage: mode => call('page:add', mode),
    setPageParent: (i, parentId) => call('page:parent', i, parentId),
    overrideKey: (page, id) => call('key:override', page, id),
    inheritKey: (page, id) => call('key:inherit', page, id),
    renamePage: (i, name) => call('page:rename', i, name),
    deletePage: i => call('page:delete', i),
    setPageAuto: (i, contexts) => call('page:auto', i, contexts),
    setAutoPages: on => call('autopages', on),
    updateRules: rules => call('rules:update', rules),
    testRule: trigger => call('rules:test', trigger),
    setCurrent: (id, index) => call('control:current', id, index),
    test: (id, trigger) => call('control:test', id, trigger),
    setBrightness: v => call('brightness', v),
    playBoot: mode => call('boot:play', mode),
    setBootAnimation: on => call('boot:set', on),
    startCalibration: () => call('calibrate:start'),
    finishCalibration: save => call('calibrate:finish', save),
    resetCalibration: () => call('calibrate:reset'),
    loadProfile: text => call('profile:load', text),
    pickProfile: () => call('profile:pick'),
    exportProfile: () => call('profile:export'),
    allPages: () => ipcRenderer.invoke('pages:all'),
    eliteBindings: () => ipcRenderer.invoke('elite:bindings'),
    pickImage: () => ipcRenderer.invoke('image:pick'),
    on: (channel, fn) => ipcRenderer.on(channel, (_e, data) => fn(data)),
})
