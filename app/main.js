import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { VirtualKeyboard } from './keyboard.js'
import { Controller } from './controller.js'
import { normalizeImage } from './render.js'
import { getEliteBindings } from './elite.js'
import { CONTEXTS, EliteStatus } from './elite-status.js'
import { triggerCatalogue } from './elite-events.js'

app.setName('loupedeck-app')
// Only one copy may own the device and profile; a second launch just
// brings the existing window forward
if (!app.requestSingleInstanceLock()) {
    app.exit(0)
}
app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus() }
})

const here = path.dirname(fileURLToPath(import.meta.url))
const userData = app.getPath('userData')

// One controller per supported device, sharing the virtual keyboard and the
// Elite status watcher. A device that isn't plugged in just shows as
// "not connected" and is picked up when it appears.
const keyboard = new VirtualKeyboard()
const elite = new EliteStatus()
const devices = {
    ct: new Controller({ model: 'ct', profilePath: path.join(userData, 'profile.json'), keyboard, elite }),
    rsc: new Controller({ model: 'rsc', profilePath: path.join(userData, 'profile-rsc.json'), keyboard, elite }),
}
let win
// Let "Switch page" actions reach the other devices
for (const c of Object.values(devices)) c.peers = devices

function send(channel, data) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, data)
}
for (const [id, controller] of Object.entries(devices)) {
    for (const ch of ['status', 'log', 'input', 'current', 'preview', 'pages', 'elite', 'gameevent', 'reload']) controller.on(ch, d => send(ch, { ...d, device: id }))
}
keyboard.on('status', s => { if (s !== 'ready') send('log', { device: '*', message: `Virtual keyboard ${s}` }) })

const deviceList = () => Object.entries(devices).map(([id, c]) => ({ id, name: c.name, status: c.deviceStatus }))

// Handlers for one device take its id first
const handle = (channel, fn) => ipcMain.handle(channel, (_e, dev, ...args) => fn(devices[dev] ?? devices.ct, ...args))

handle('init', async controller => ({
    device: controller.model,
    devices: deviceList(),
    controls: controller.controls,
    profile: controller.profile,
    previews: await controller.allPreviews(),
    status: controller.status(),
    eliteContexts: CONTEXTS.map(({ id, label }) => ({ id, label })),
    currentContexts: elite.contexts,
    triggers: triggerCatalogue(),
}))
handle('control:update', (c, id, data, page) => c.updateControl(id, data, page))
handle('page:set', (c, i) => c.setPage(i))
handle('page:add', (c, mode) => c.addPage(mode))
handle('page:parent', (c, i, parentId) => c.setPageParent(i, parentId))
handle('key:override', (c, page, id) => c.overrideKey(page, id))
handle('key:inherit', (c, page, id) => c.inheritKey(page, id))
handle('page:rename', (c, i, name) => c.renamePage(i, name))
handle('page:delete', (c, i) => c.deletePage(i))
handle('page:auto', (c, i, contexts) => c.setPageAuto(i, contexts))
handle('autopages', (c, on) => c.setAutoPages(on))
handle('rules:update', (c, rules) => c.updateRules(rules))
handle('rules:test', (c, trigger) => c.runRules({ ids: [trigger], initial: false, data: {}, test: true }))
handle('control:current', (c, id, index) => c.setCurrent(id, index))
handle('control:test', (c, id, trigger) => c.trigger(id, trigger))
handle('brightness', (c, v) => c.setBrightness(v))
// Profiles from a file: the file's own "model" decides which device it's for,
// falling back to the device showing in the editor. Returns that device's id.
handle('profile:load', async (c, text) => {
    const data = JSON.parse(text)
    const target = devices[data.model] ?? c
    await target.replaceProfile(data)
    return target.model
})
handle('profile:pick', async () => {
    const res = await dialog.showOpenDialog(win, { title: 'Load profile', properties: ['openFile'], filters: [{ name: 'Profiles', extensions: ['json'] }] })
    if (res.canceled || !res.filePaths[0]) return null
    return readFile(res.filePaths[0], 'utf8')
})
handle('profile:export', async c => {
    const res = await dialog.showSaveDialog(win, { title: `Save ${c.name} profile`, defaultPath: `${c.model}-profile.json`, filters: [{ name: 'Profiles', extensions: ['json'] }] })
    if (res.canceled || !res.filePath) return null
    await writeFile(res.filePath, JSON.stringify({ ...c.profile, model: c.model }, null, 2))
    return res.filePath
})
// Page names of every device, for "Switch page … on <device>"
ipcMain.handle('pages:all', () => Object.fromEntries(Object.entries(devices).map(([id, c]) => [id, { name: c.name, pages: (c.profile?.pages ?? []).map(p => ({ id: p.id, name: p.name })) }])))
ipcMain.handle('devices', () => deviceList())
ipcMain.handle('elite:bindings', () => getEliteBindings())
ipcMain.handle('image:pick', async () => {
    const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'] }] })
    if (res.canceled || !res.filePaths[0]) return null
    return normalizeImage(await readFile(res.filePaths[0]))
})

app.whenReady().then(async () => {
    keyboard.start()
    elite.start()
    await Promise.all(Object.values(devices).map(c => c.start()))
    win = new BrowserWindow({
        width: 1280, height: 860, minWidth: 1000, minHeight: 700,
        title: 'Loupedeck', backgroundColor: '#0d1014', autoHideMenuBar: true,
        webPreferences: { preload: path.join(here, 'preload.cjs') },
    })
    await win.loadFile(path.join(here, 'ui', 'index.html'))
    // Dev aids: LOUPEDECK_DEVSCRIPT=/path.js runs a script in the window,
    // LOUPEDECK_SCREENSHOT=/path.png saves a capture of the window
    if (process.env.LOUPEDECK_DEVSCRIPT) {
        win.webContents.on('console-message', e => console.log('[renderer]', e.message))
        setTimeout(async () => win.webContents.executeJavaScript(await readFile(process.env.LOUPEDECK_DEVSCRIPT, 'utf8')), 1500)
    }
    if (process.env.LOUPEDECK_SCREENSHOT) {
        setTimeout(async () => writeFile(process.env.LOUPEDECK_SCREENSHOT, (await win.capturePage()).toPNG()), Number(process.env.LOUPEDECK_SCREENSHOT_DELAY) || 4000)
    }
})

let quitting = false
app.on('before-quit', async e => {
    if (quitting) return
    e.preventDefault()
    quitting = true
    // Close the serial session cleanly so the device accepts the next connect
    keyboard.stop()
    elite.stop()
    await Promise.race([Promise.all(Object.values(devices).map(c => c.stop())), new Promise(r => setTimeout(r, 2000))])
    app.exit(0)
})
app.on('window-all-closed', () => app.quit())
