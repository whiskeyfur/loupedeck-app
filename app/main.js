import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONTROLS } from './controls.js'
import { Controller } from './controller.js'
import { normalizeImage } from './render.js'
import { getEliteBindings } from './elite.js'
import { CONTEXTS } from './elite-status.js'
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
const controller = new Controller({ profilePath: path.join(app.getPath('userData'), 'profile.json') })
let win

function send(channel, data) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, data)
}
for (const ch of ['status', 'log', 'input', 'current', 'preview', 'pages', 'elite', 'gameevent']) controller.on(ch, d => send(ch, d))

ipcMain.handle('init', async () => ({
    controls: CONTROLS,
    profile: controller.profile,
    previews: await controller.allPreviews(),
    status: controller.status(),
    eliteContexts: CONTEXTS.map(({ id, label }) => ({ id, label })),
    currentContexts: controller.elite.contexts,
    triggers: triggerCatalogue(),
}))
ipcMain.handle('control:update', (_e, id, data, page) => controller.updateControl(id, data, page))
ipcMain.handle('page:set', (_e, i) => controller.setPage(i))
ipcMain.handle('page:add', (_e, mode) => controller.addPage(mode))
ipcMain.handle('page:parent', (_e, i, parentId) => controller.setPageParent(i, parentId))
ipcMain.handle('key:override', (_e, page, id) => controller.overrideKey(page, id))
ipcMain.handle('key:inherit', (_e, page, id) => controller.inheritKey(page, id))
ipcMain.handle('page:rename', (_e, i, name) => controller.renamePage(i, name))
ipcMain.handle('page:delete', (_e, i) => controller.deletePage(i))
ipcMain.handle('page:auto', (_e, i, contexts) => controller.setPageAuto(i, contexts))
ipcMain.handle('autopages', (_e, on) => controller.setAutoPages(on))
ipcMain.handle('rules:update', (_e, rules) => controller.updateRules(rules))
ipcMain.handle('rules:test', (_e, trigger) => controller.runRules({ ids: [trigger], initial: false, data: {}, test: true }))
ipcMain.handle('control:current', (_e, id, index) => controller.setCurrent(id, index))
ipcMain.handle('control:test', (_e, id, trigger) => controller.trigger(id, trigger))
ipcMain.handle('elite:bindings', () => getEliteBindings())
ipcMain.handle('brightness', (_e, v) => controller.setBrightness(v))
ipcMain.handle('image:pick', async () => {
    const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'] }] })
    if (res.canceled || !res.filePaths[0]) return null
    return normalizeImage(await readFile(res.filePaths[0]))
})

app.whenReady().then(async () => {
    await controller.start()
    win = new BrowserWindow({
        width: 1280, height: 860, minWidth: 1000, minHeight: 700,
        title: 'Loupedeck CT', backgroundColor: '#0d1014', autoHideMenuBar: true,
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
    await Promise.race([controller.stop(), new Promise(r => setTimeout(r, 2000))])
    app.exit(0)
})
app.on('window-all-closed', () => app.quit())
