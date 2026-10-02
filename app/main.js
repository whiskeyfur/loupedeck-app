import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONTROLS } from './controls.js'
import { Controller } from './controller.js'
import { normalizeImage } from './render.js'
import { getEliteBindings } from './elite.js'

app.setName('loupedeck-app')
const here = path.dirname(fileURLToPath(import.meta.url))
const controller = new Controller({ profilePath: path.join(app.getPath('userData'), 'profile.json') })
let win

function send(channel, data) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, data)
}
for (const ch of ['status', 'log', 'input', 'current', 'preview']) controller.on(ch, d => send(ch, d))

ipcMain.handle('init', async () => ({
    controls: CONTROLS,
    profile: controller.profile,
    previews: await controller.allPreviews(),
    status: controller.status(),
}))
ipcMain.handle('control:update', (_e, id, data) => controller.updateControl(id, data))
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
        setTimeout(async () => win.webContents.executeJavaScript(await readFile(process.env.LOUPEDECK_DEVSCRIPT, 'utf8')), 1500)
    }
    if (process.env.LOUPEDECK_SCREENSHOT) {
        setTimeout(async () => writeFile(process.env.LOUPEDECK_SCREENSHOT, (await win.capturePage()).toPNG()), 4000)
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
