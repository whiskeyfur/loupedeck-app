import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import { readFile, writeFile, rename, readdir } from 'node:fs/promises'
import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { VirtualKeyboard } from './keyboard.js'
import { Controller } from './controller.js'
import { VirtualDevice } from './virtual-device.js'
import { listDevices, MODELS } from '../src/device.js'
import { layoutFor } from './ui/layout.js'
import { spawn } from 'node:child_process'
import { modelInfo, gridModel, SD_MODEL_IDS, pageAllButtons, MODEL_INFO, deckKnown, deckUsable, webDeckOn } from './controls.js'
import { normalizeImage } from './render.js'
import { Settings } from './settings.js'
import { Modules } from './modules/index.js'
import { GalleonBacklight } from '../src/galleon-backlight.js'
import { FocusWatcher } from './focus.js'
import { WebServer, WEB_PORT, hashKey } from './web/server.js'
import { WebDevice } from './web/web-device.js'
import { AppTray } from './tray.js'
import crypto from 'node:crypto'
import { appList } from './microapps.js'
import { Mods } from './mods/index.js'
import { registerTheme, themeFromColor } from './themes.js'
import { FEATURES } from './features.js'

// Shutdown/startup trace for when it runs as a service: the main process's
// console output doesn't reach the journal, so LOUPEDECK_TRACE=/path/to/log
// is the way to see what it did on the way out.
const TRACE = process.env.LOUPEDECK_TRACE
const trace = msg => { if (TRACE) try { appendFileSync(TRACE, `${new Date().toISOString()} ${msg}\n`) } catch {} }

app.setName('loupedeck-app')
// Running as a service (see tools/install-service.sh): start with the window
// closed, leaving only the panel icon. Clicking the icon, or launching the app
// again from the menu, brings the window up.
const START_HIDDEN = process.argv.includes('--hidden')
// Dev aid: LOUPEDECK_SANDBOX=/dir runs a separate copy with its own settings
// and profiles that only uses virtual devices (no discovery, no keyboard), so
// it can run next to the real app
const SANDBOX = process.env.LOUPEDECK_SANDBOX
if (SANDBOX) app.setPath('userData', SANDBOX)
// Only one copy may own the device and profile; a second launch just
// brings the existing window forward
if (!app.requestSingleInstanceLock()) {
    app.exit(0)
}
// Launching it again (from the menu, say) brings the running copy's window up.
// Launching it with --quit instead asks the running copy to shut down properly:
// that's how the service stops it (ExecStop in tools/loupedeck-app.service.in),
// because a SIGTERM never reaches our own shutdown — Chromium takes the signal
// and tears itself down, trapping on the way out with the devices still open.
app.on('second-instance', (_event, argv) => {
    if (argv.includes('--quit')) return app.quit()
    showWindow()
})

const here = path.dirname(fileURLToPath(import.meta.url))
const userData = app.getPath('userData')

// ---- devices ----
//
// devices.json lists every unit the app knows: real ones by serial number,
// virtual ones by an id of their own. Each has its own controller and profile
// file; all share the virtual keyboard and the game modules. Units
// that aren't plugged in stay listed (editable, "not connected"); newly
// plugged-in units are added automatically as "<Model> #N".
const keyboard = new VirtualKeyboard()
const settings = new Settings(path.join(app.getPath('userData'), 'settings.json'))
const mods = new Mods(settings)
const modules = new Modules({
    settings,
    log: message => send('log', { device: '*', message }),
    // What a module can't do for itself from inside: open a browser, and tell
    // the editor something has happened
    openExternal: url => shell.openExternal(url),
    notify: (module, event, data) => send('mod:event', { module, event, data }),
})
modules.setMaxListeners(0) // every device controller listens
// Features that can be switched on or off in Settings (settings.features):
//   webDevices        phones and tablets (the web server on port 7483, pairing)
//   tiltSelect        "upside down means tilted to switch" for phones/tablets
//                     (iPadOS was unreliable about it)
//   keyboardBacklight the Galleon keyboard's backlight in the Brightness action
//                     (it worked, but response times suffered while in use)
// A feature's switch is its mod's switch (mods/features/<id>): one answer to
// "is this on", not two. A feature whose mod isn't installed is simply off,
// and one that needs something else -- the Galleon's backlight needs the
// Galleon's deck -- goes off with it.
const feature = name => {
    const f = FEATURES[name]
    return Boolean(f) && mods.enabled(f.mod) && !mods.blockedByKey(f.mod)
}
const backlight = new GalleonBacklight()
const focus = new FocusWatcher() // the app window in focus, for pages that follow it
focus.setMaxListeners(0)
const registryPath = path.join(userData, 'devices.json')
let registry = []
const devices = {}
const vdevs = {} // id -> { device, win }
let win
let tray

function send(channel, data) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, data)
}

// Bring the editor window up (it may be hidden in the panel icon, or minimized)
function showWindow() {
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    tray?.refresh()
}

// Start the phone/tablet server. Right after a restart the old copy can still
// hold the port for a few seconds, so a busy port is tried again for a while
let webStarting = null
function startWebServer() {
    webStarting ??= (async () => {
        for (let tries = 0; webDeckOn() && !webServer.server?.listening; tries++) {
            try {
                await webServer.start()
            } catch (err) {
                webServer.stop()
                if (err.code !== 'EADDRINUSE' || tries >= 30) {
                    send('log', { device: '*', message: `Phone/tablet server not started: ${err.message}` })
                    break
                }
                await new Promise(r => setTimeout(r, 1000))
            }
        }
    })().finally(() => { webStarting = null })
    return webStarting
}

// Phones and tablets (web/server.js) are only shown, and the web server only
// runs, with the webDevices feature on
// A device is shown -- and connected to -- only while its deck mod is there.
// The registry entry and its profile are left alone, so switching the deck
// back on brings the tab, the pages and the layout back as they were.
const shown = e => (!e.web || webDeckOn()) && deckUsable(e.model)
const deviceList = () => registry.filter(shown).map(e => ({ id: e.id, name: e.name, model: e.model, virtual: Boolean(e.virtual), web: Boolean(e.web), status: devices[e.id]?.deviceStatus ?? 'starting', standIn: Boolean(devices[e.id]?.device?.standIn), standInWhenUnplugged: Boolean(e.standInWhenUnplugged) }))
const broadcastDevices = () => { send('devices', deviceList()); tray?.refresh() }

async function saveRegistry() {
    await writeFile(registryPath, JSON.stringify(registry, null, 2))
}

async function loadRegistry() {
    try {
        registry = JSON.parse(await readFile(registryPath, 'utf8'))
        return
    } catch {}
    // First run with the registry: adopt the CT and Razer profiles from before
    const attached = await listDevices().catch(() => [])
    const serialOf = model => attached.find(d => d.model === model)?.serial ?? null
    registry = [
        { id: 'ct', model: 'ct', name: 'Loupedeck CT #1', serial: serialOf('ct'), profile: 'profile.json' },
        { id: 'rsc', model: 'rsc', name: 'Razer Stream Controller #1', serial: serialOf('rsc'), profile: 'profile-rsc.json' },
    ]
    await saveRegistry()
}

function nextName(model, virtual) {
    const base = `${virtual ? 'Virtual ' : ''}${modelInfo(model).name} #`
    let n = 1
    while (registry.some(e => e.name === `${base}${n}`)) n++
    return `${base}${n}`
}

async function addController(entry) {
    const controller = new Controller({
        model: entry.model, entry, keyboard, openVirtual, modules, settings, backlight, focus, feature,
        profilePath: path.join(userData, entry.profile),
    })
    controller.peers = devices // lets "Switch page" reach other devices
    devices[entry.id] = controller
    for (const ch of ['status', 'log', 'input', 'current', 'preview', 'pages', 'game', 'gameevent', 'reload', 'calibration', 'appframe', 'brightness', 'bootframe']) controller.on(ch, d => send(ch, { ...d, device: entry.id }))
    controller.on('status', broadcastDevices)
    controller.on('entry', saveRegistry) // learned its serial number
    await controller.start()
    return controller
}

// Add any newly plugged-in unit that no entry has claimed
async function discover() {
    if (SANDBOX) return
    const attached = await listDevices().catch(() => [])
    for (const d of attached) {
        // A deck whose mod isn't loaded is a deck this app doesn't support:
        // don't adopt it, don't name it, don't write it into the registry.
        if (!deckKnown(d.model)) continue
        if (registry.some(e => e.serial === d.serial)) continue
        // An entry that hasn't learned its serial yet will pick this one up
        if (registry.some(e => !e.virtual && e.model === d.model && !e.serial)) continue
        const id = `${d.model}-${(d.serial ?? Date.now().toString(36)).slice(-8).toLowerCase()}`
        const entry = { id, model: d.model, name: nextName(d.model, false), serial: d.serial, profile: `profile-${id}.json` }
        registry.push(entry)
        await saveRegistry()
        await addController(entry)
        broadcastDevices()
    }
}

// Open the on-screen window for a virtual unit and return its device
async function openVirtual(controller) {
    const { entry } = controller
    const w = new BrowserWindow({
        width: (layoutFor(entry.model).width ?? 640) + 60, height: layoutFor(entry.model).height + 90, title: entry.name, backgroundColor: '#0d1014', autoHideMenuBar: true,
        webPreferences: { preload: path.join(here, 'preload-virtual.cjs') },
    })
    const device = new VirtualDevice({ model: entry.model, name: entry.name, send: (ch, d) => { if (!w.isDestroyed()) w.webContents.send(ch, d) } })
    vdevs[entry.id] = { device, win: w }
    w.on('closed', () => { delete vdevs[entry.id]; device.close() })
    // Closed from this side (a stand-in whose real unit was plugged in)
    device.on('disconnect', () => { if (!w.isDestroyed()) w.close() })
    await w.loadFile(path.join(here, 'ui', 'virtual.html'), { query: { model: entry.model, name: entry.name } })
    // Dev aids, as for the main window: a script to run, and a capture
    if (process.env.LOUPEDECK_VDEVSCRIPT) {
        w.webContents.on('console-message', e => console.log(`[${entry.name}]`, e.message))
        setTimeout(async () => !w.isDestroyed() && w.webContents.executeJavaScript(await readFile(process.env.LOUPEDECK_VDEVSCRIPT, 'utf8')), 1500)
    }
    if (process.env.LOUPEDECK_SCREENSHOT) {
        setTimeout(async () => !w.isDestroyed() && writeFile(process.env.LOUPEDECK_SCREENSHOT.replace(/\.png$/, `-${entry.id}.png`), (await w.capturePage()).toPNG()), Number(process.env.LOUPEDECK_SCREENSHOT_DELAY) || 4000)
    }
    return device
}
ipcMain.on('vdev:input', (e, ev) => {
    const v = Object.values(vdevs).find(v => !v.win.isDestroyed() && v.win.webContents === e.sender)
    v?.device.input(ev)
})

keyboard.on('status', s => { if (s !== 'ready') send('log', { device: '*', message: `Virtual keyboard ${s}` }) })

ipcMain.handle('device:rename', async (_e, id, name) => {
    const entry = registry.find(e => e.id === id)
    if (!entry || !String(name).trim()) return
    entry.name = String(name).trim()
    vdevs[id]?.win.setTitle(entry.name)
    await saveRegistry()
    broadcastDevices()
})
// model: a hardware model id, or { grid: [cols, rows] } for a button grid
ipcMain.handle('device:addVirtual', async (_e, model) => {
    if (model?.grid) model = gridModel(...model.grid)
    else if (!MODELS[model] && !SD_MODEL_IDS.includes(model)) return null
    const id = `v${model.replace(/\W/g, '')}-${Date.now().toString(36)}`
    const entry = { id, model, name: nextName(model, true), serial: null, virtual: true, profile: `profile-${id}.json` }
    registry.push(entry)
    await saveRegistry()
    await addController(entry)
    broadcastDevices()
    return id
})
// Show a unit on screen by itself whenever it's unplugged
ipcMain.handle('device:standInWhenUnplugged', async (_e, id, on) => {
    const entry = registry.find(e => e.id === id)
    if (!entry || entry.virtual || entry.web) return
    if (on) entry.standInWhenUnplugged = true
    else delete entry.standInWhenUnplugged
    await saveRegistry()
    broadcastDevices()
    const c = devices[id]
    if (on && c && !c.device) { c.standInClosed = false; await c.openStandIn() }
})
ipcMain.handle('device:standIn', async (_e, id) => {
    if (vdevs[id]) return vdevs[id].win.focus()
    await devices[id]?.openStandIn()
})
ipcMain.handle('device:openWindow', async (_e, id) => {
    if (vdevs[id]) return vdevs[id].win.focus()
    await devices[id]?.connectVirtual()
})
// Duplicate any unit into a new virtual one of the same model, with a copy
// of its profile
ipcMain.handle('device:duplicate', async (_e, id) => {
    const src = registry.find(e => e.id === id), c = devices[id]
    if (!src || !c?.profile) return null
    const newId = `v${src.model.replace(/\W/g, '')}-${Date.now().toString(36)}`
    const entry = { id: newId, model: src.model, name: `${src.name} (virtual copy)`, serial: null, virtual: true, profile: `profile-${newId}.json` }
    await writeFile(path.join(userData, entry.profile), JSON.stringify({ ...structuredClone(c.profile), model: src.model }, null, 2))
    registry.push(entry)
    await saveRegistry()
    await addController(entry)
    broadcastDevices()
    return newId
})
// ---- phones and tablets (web/server.js) ----

// A grid for a reported screen: columns by width, rows to fill the height,
// keys sized in real pixels so they're sharp
function webModel(screen, cols = null, rows = null) {
    const w = Math.max(200, Number(screen?.w) || 390), h = Math.max(200, Number(screen?.h) || 844), dpr = Math.min(4, Math.max(1, Number(screen?.dpr) || 2))
    cols ??= w < 500 ? 4 : w < 900 ? 6 : 8
    rows ??= Math.max(1, Math.round(h / (w / cols)))
    const key = Math.round(Math.max(72, Math.min(240, Math.min(w / cols, h / rows) * dpr)))
    return `web:${cols}x${rows}:${key}`
}
const webServer = new WebServer({
    port: SANDBOX ? WEB_PORT + 1 : WEB_PORT,
    log: message => send('log', { device: '*', message }),
    findClient: hash => registry.find(e => e.web && e.keyHash === hash)?.id ?? null,
    pair: async ({ screen, name }) => {
        const key = crypto.randomBytes(24).toString('base64url')
        const id = `web-${Date.now().toString(36)}`
        let n = 1
        while (registry.some(e => e.name === `${name} #${n}`)) n++
        const entry = { id, model: webModel(screen), name: `${name} #${n}`, serial: null, virtual: true, web: true, keyHash: hashKey(key), screen, profile: `profile-${id}.json` }
        registry.push(entry)
        await saveRegistry()
        await addController(entry)
        broadcastDevices()
        send('web:paired', { id })
        return { id, key }
    },
    connect: (id, socket, hello) => {
        const entry = registry.find(e => e.id === id), c = devices[id]
        if (!entry || !c) return socket.close()
        if (hello.screen) { entry.screen = hello.screen; saveRegistry() }
        const orientation = Controller.orientationOf(entry.screen)
        const device = new WebDevice({ model: entry.model, name: entry.name, socket, dead: entry.dead ?? {}, buttons: entry.buttons ?? {}, screenRect: entry.screenRect ?? null, flipMode: flipModeOf(entry) })
        socket.on('input', m => {
            // Turned, or the browser bars came or went: the editor's picture follows
            if (m.t === 'screen') {
                if ((m.screen?.angle ?? 0) !== (entry.screen?.angle ?? 0)) send('log', { device: id, message: `${entry.name} turned to ${m.screen.angle}°` })
                entry.screen = m.screen
                saveRegistry()
                c.setOrientation(Controller.orientationOf(m.screen)).then(() => { send('web:layout', { device: id }); c.runApps() })
            }
            // Which cells are buttons, for a screen size (set up on the device)
            if (m.t === 'buttons' && /^\d+x\d+(@\d+)?$/.test(m.size)) {
                entry.buttons = { ...entry.buttons }
                if (m.clear) delete entry.buttons[m.size]
                else entry.buttons[m.size] = { cols: m.cols | 0, rows: m.rows | 0, cells: (m.cells ?? []).filter(Number.isInteger).slice(0, 2000) }
                saveRegistry()
                device.buttons = entry.buttons
                // More cells than keys (a bigger grid, or landscape): grow the device's
                // keys to fit; its controller restarts and the page reconnects
                const need = Math.max(0, ...Object.values(entry.buttons).map(b => b.cols * b.rows))
                const m0 = /^web:(\d+)x(\d+):(\d+)(?::(\d+))?$/.exec(entry.model)
                if (m0 && modelInfo(entry.model).keys < need) {
                    entry.model = `web:${m0[1]}x${m0[2]}:${m0[3]}:${need}`
                    saveRegistry()
                    send('log', { device: id, message: `${entry.name} now has room for ${need} buttons` })
                    ;(async () => { await devices[id]?.stop(); delete devices[id]; await addController(entry); broadcastDevices(); send('reload', { device: id }) })()
                    return
                }
                device.send({ t: 'buttons', buttons: entry.buttons })
                send('web:layout', { device: id })
            }
            // The screen space's size: redraw its app to fit
            if (m.t === 'screenrect') {
                const w = Math.max(0, Math.min(2000, m.w | 0)), h = Math.max(0, Math.min(2000, m.h | 0))
                if (w !== entry.screenRect?.w || h !== entry.screenRect?.h) {
                    entry.screenRect = { w, h }
                    device.screenRect = entry.screenRect
                    saveRegistry()
                    c.drawApp('lcd')
                }
            }
            if (m.t === 'screentap') c.tapApp('lcd')
            if (m.t === 'dead-clear') {
                entry.dead = {}
                saveRegistry()
                device.dead = entry.dead
                device.send({ t: 'dead', dead: {} })
            }
            // Calibration result: the cells nobody could touch, for that screen size
            if (m.t === 'dead' && /^\d+x\d+$/.test(m.size) && Array.isArray(m.cells)) {
                entry.dead = { ...entry.dead, [m.size]: { cols: m.cols | 0, rows: m.rows | 0, cells: m.cells.filter(Number.isInteger).slice(0, 5000) } }
                saveRegistry()
                device.dead = entry.dead
                device.send({ t: 'dead', dead: entry.dead })
                send('web:calibrated', { id, size: m.size, dead: m.cells.length })
            }
        })
        device.hello()
        c.setOrientation(orientation).then(() => c.connectWeb(device))
    },
})
ipcMain.handle('web:pair', async () => {
    if (!webDeckOn()) return { error: 'Phones and tablets are switched off (Settings → Mods)' }
    if (!webServer.server?.listening) return { error: `The phone/tablet server isn't running (port ${webServer.port} may be in use)` }
    return webServer.newPairing()
})
// Room for n more keys placed on a phone or tablet's own cells (a button app
// dropped on its screen space): keys past the most set-up buttons and past the
// keys apps on cells already use. If the model has to grow, its controller
// restarts; returns true then, so the editor reloads it
ipcMain.handle('web:roomFor', async (_e, id, n) => {
    const entry = registry.find(e => e.id === id && e.web)
    const c = devices[id]
    if (!entry || !c) return false
    // Keys already buttons: the biggest set-up, or the whole grid on "All buttons" pages
    const grid = /^web:(\d+)x(\d+)/.exec(entry.model)
    const chosen = Math.max(0, ...Object.values(entry.buttons ?? {}).map(b => b?.cells?.length ?? 0),
        c.profile.pages.some(p => p.layout === 'buttons') && grid ? grid[1] * grid[2] : 0)
    const onCells = Math.max(0, ...c.profile.pages.map(p => (p.buttonApps ?? []).filter(r => r.cells).reduce((t, r) => t + r.keys.length, 0)))
    const need = chosen + onCells + (n | 0)
    const m0 = /^web:(\d+)x(\d+):(\d+)/.exec(entry.model)
    if (!m0 || modelInfo(entry.model).keys >= need) return false
    entry.model = `web:${m0[1]}x${m0[2]}:${m0[3]}:${need}`
    await saveRegistry()
    await c.stop()
    delete devices[id]
    await addController(entry)
    broadcastDevices()
    send('reload', { device: id })
    return true
})
// A phone or tablet's grid changed size (Grid size, Button size): on pages
// laid out on the plain grid (All buttons pages, or every page of a way up with
// no buttons set-up), button apps move to the same row and column on the new
// grid, pulled back in if they'd run off it; one that no longer fits, or would
// land on another, is taken off (its keys stay). Pages on a set-up keep their
// own cells, so nothing moves there.
async function regridApps(entry, before, after) {
    const dir = app.getPath('userData'), base = entry.profile.replace(/\.json$/, '')
    const files = (await readdir(dir).catch(() => [])).filter(f => f === entry.profile || (f.startsWith(`${base}-`) && /-(portrait|landscape)(-flipped)?\.json$/.test(f)))
    const angles = Object.keys(entry.buttons ?? {}).map(k => Number(/@(\d+)$/.exec(k)?.[1] ?? -1))
    for (const f of files) {
        const landscape = f.includes('-landscape')
        const shape = m => { const c = landscape ? Math.max(m.cols, m.rows) : Math.min(m.cols, m.rows); return { c, r: (m.cols * m.rows) / c } }
        const g0 = shape(before), g1 = shape(after)
        if (g0.c === g1.c && g0.r === g1.r) continue
        // A set-up for this way up (or turned round) means its pages use their own cells
        const setUp = angles.some(a => landscape ? a === 90 || a === 270 : a === 0 || a === 180) || (angles.includes(-1))
        let profile
        try { profile = JSON.parse(await readFile(path.join(dir, f), 'utf8')) } catch { continue }
        let changed = false
        profile.pages.forEach((pg, i) => {
            if (!pg.buttonApps?.length || (setUp && !pageAllButtons(profile, i))) return
            const taken = new Set()
            pg.buttonApps = pg.buttonApps.filter(r => {
                const first = r.cells ? r.cells[0] : Number(r.keys[0].slice(3))
                const x = Math.min(first % g0.c, g1.c - r.cols), y = Math.min(Math.floor(first / g0.c), g1.r - r.rows)
                if (x < 0 || y < 0) { changed = true; return false }
                const at = []
                for (let j = 0; j < r.rows; j++) for (let k = 0; k < r.cols; k++) at.push((y + j) * g1.c + x + k)
                if (at.some(n => taken.has(n))) { changed = true; return false }
                at.forEach(n => taken.add(n))
                if (r.cells) r.cells = at
                else r.keys = at.map(n => `key${n}`)
                changed = true
                return true
            })
            if (!pg.buttonApps.length) delete pg.buttonApps
        })
        if (changed) await writeFile(path.join(dir, f), JSON.stringify(profile, null, 2))
    }
}

// Change a phone or tablet's grid: its controller restarts with the new
// model, and the page reconnects by itself
ipcMain.handle('web:grid', async (_e, id, cols, rows) => {
    const entry = registry.find(e => e.id === id && e.web)
    if (!entry) return false
    const cap = /:(\d+):(\d+)$/.exec(entry.model)?.[2]
    const before = modelInfo(entry.model)
    entry.model = webModel(entry.screen, Math.max(1, Math.min(20, cols | 0)), Math.max(1, Math.min(20, rows | 0))) + (cap ? `:${cap}` : '')
    const after = modelInfo(entry.model)
    await saveRegistry()
    const c = devices[id]
    if (c) { clearTimeout(c.saveTimer); await c.writeProfile().catch(() => {}) }
    await c?.stop()
    delete devices[id]
    // Button apps on the plain grid keep their place and shape on the new one
    await regridApps(entry, before, after)
    await addController(entry)
    broadcastDevices()
    send('reload', { device: id })
    return true
})
// Dead-area calibration on the device's own screen: start, done, cancel, or clear all
ipcMain.handle('web:calibrate', async (_e, id, cmd) => {
    const entry = registry.find(e => e.id === id && e.web), device = devices[id]?.device
    if (!entry) return false
    if (cmd === 'clear') {
        entry.dead = {}
        await saveRegistry()
        device?.send({ t: 'dead', dead: {} })
        return true
    }
    if (!device) return false
    device.send({ t: 'calibrate', cmd })
    return true
})
// What upside down means for a device: 'turn' (turned round) or 'tilt' (tilted
// to switch pages; the picture is turned back to read right). With the
// tiltSelect feature off, every device is treated as turned round.
const flipModeOf = entry => feature('tiltSelect') && entry.flipMode === 'tilt' ? 'tilt' : 'turn'
ipcMain.handle('web:flip', async (_e, id, mode) => {
    if (!feature('tiltSelect')) return
    const entry = registry.find(e => e.id === id && e.web)
    if (!entry) return
    entry.flipMode = mode === 'tilt' ? 'tilt' : 'turn'
    await saveRegistry()
    const device = devices[id]?.device
    if (device) { device.flipMode = entry.flipMode; device.hello() }
    send('web:layout', { device: id })
})
ipcMain.handle('web:info', (_e, id) => {
    const entry = registry.find(e => e.id === id && e.web)
    return entry ? { screen: entry.screen ?? null, buttons: entry.buttons ?? {}, flipMode: flipModeOf(entry), tiltSelect: feature('tiltSelect'), dead: Object.keys(entry.dead ?? {}), ...(({ cols, rows, keySize }) => ({ cols, rows, keySize }))(modelInfo(entry.model)) } : null
})

// Delete a virtual unit: like forgetting it, and its profile file is set
// aside as profile-….json.deleted-<time> (not erased)
ipcMain.handle('device:delete', async (_e, id) => {
    const entry = registry.find(e => e.id === id)
    if (!entry?.virtual || registry.length < 2) return false
    vdevs[id]?.win.close()
    await devices[id]?.stop()
    delete devices[id]
    registry = registry.filter(e => e !== entry)
    await saveRegistry()
    const file = path.join(userData, entry.profile)
    await rename(file, `${file}.deleted-${new Date().toISOString().replace(/[:.]/g, '-')}`).catch(() => {})
    broadcastDevices()
    return true
})
// Forget a unit: it disappears from the app (its profile file is kept). A
// plugged-in real unit would just be re-added, so those can't be forgotten.
ipcMain.handle('device:forget', async (_e, id) => {
    const entry = registry.find(e => e.id === id)
    const controller = devices[id]
    if (!entry || registry.length < 2) return false
    if (!entry.virtual && controller?.device) return false
    vdevs[id]?.win.close()
    await controller?.stop()
    delete devices[id]
    registry = registry.filter(e => e !== entry)
    await saveRegistry()
    broadcastDevices()
    return true
})

// Handlers for one device take its id first
// Every one of these is about a device. With no deck mods loaded there are no
// devices at all, so answer null rather than calling through to undefined --
// the editor is still there and still has to be usable.
const handle = (channel, fn) => ipcMain.handle(channel, (_e, dev, ...args) => {
    const controller = devices[dev] ?? Object.values(devices)[0]
    return controller ? fn(controller, ...args) : null
})

// The editor's first call. It has to answer even when there's no device: an
// empty one, so the editor opens and Settings can be reached to switch a deck
// back on.
ipcMain.handle('init', async (_e, dev) => {
    const controller = devices[dev] ?? Object.values(devices)[0]
    if (!controller) {
        return { device: null, model: '', devices: deviceList(), controls: [], previews: {}, status: {},
            profile: { page: 0, pages: [], controls: {} }, modules: modulesInfo() }
    }
    return initPayload(controller)
})

const initPayload = async controller => ({
    device: controller.id,
    model: controller.model,
    devices: deviceList(),
    controls: controller.controls,
    profile: controller.profile,
    previews: await controller.allPreviews(),
    status: controller.status(),
    modules: modulesInfo(),
})
// What the editor needs from the game modules, with where each game says the player is
const modulesInfo = () => ({ ...modules.info(), current: Object.fromEntries(modules.enabledModules().map(m => [m.id, m.contexts])) })
ipcMain.handle('modules:info', () => modulesInfo())
ipcMain.handle('modules:set', (_e, id, on) => modules.setEnabled(id, on))
// Desktop's colour scheme (themes.js): saved, then everything redrawn in it
ipcMain.handle('theme:desktop', async (_e, color) => {
    await settings.set('desktopColor', /^#[0-9a-f]{6}$/i.test(color) ? color : null)
    for (const c of Object.values(devices)) await c.themeChanged()
})
ipcMain.handle('game:set', (_e, choice) => modules.setChoice(choice))
// A mod's editor panel talks to its module through here, so nothing in the
// base app is named after a game. The module says which of its methods may be
// called; anything else is refused.
ipcMain.handle('mod:call', async (_e, moduleId, method, ...args) => {
    try { return await modules.call(moduleId, method, args) } catch (err) { return { error: err.message } }
})
ipcMain.handle('mod:settings', () => modules.settingsPanels())
handle('control:update', (c, id, data, page) => c.updateControl(id, data, page))
handle('page:set', (c, i) => c.setPage(i))
handle('page:add', (c, mode) => c.addPage(mode))
handle('page:addFor', (c, game, focus) => c.addPageForGame(game, focus))
handle('page:parent', (c, i, parentId) => c.setPageParent(i, parentId))
handle('key:override', (c, page, id) => c.overrideKey(page, id))
handle('key:inherit', (c, page, id) => c.inheritKey(page, id))
handle('page:rename', (c, i, name) => c.renamePage(i, name))
handle('page:delete', (c, i) => c.deletePage(i))
handle('page:auto', (c, i, contexts) => c.setPageAuto(i, contexts))
handle('page:focus', (c, i, rules) => c.setPageFocus(i, rules))
handle('page:duplicate', (c, i) => c.duplicatePage(i))
handle('bapp:add', (c, page, type, cols, rows, keys) => c.addButtonApp(page, type, cols, rows, keys))
handle('bapp:remove', (c, page, appId) => c.removeButtonApp(page, appId))
handle('bapp:actions', (c, page, appId, actions) => c.setButtonAppActions(page, appId, actions))
handle('bapp:config', (c, page, appId, config) => c.setButtonAppConfig(page, appId, config))
// The dial's round screen: which app it shows for this game, and its settings
handle('dial:info', c => ({ apps: c.dialChoices(), current: c.dialRecord() }))
handle('dial:set', (c, type, config) => c.setDialApp(type, config))
handle('widget:add', (c, page, type, cols, rows, cells) => c.addWidget(page, type, cols, rows, cells))
handle('bapp:list', async c => (await import('./button-apps.js')).buttonAppList([c.game]))
ipcMain.handle('focus:last', () => focus.lastOther)
ipcMain.handle('focus:status', () => focus.status())
handle('autopages', (c, on) => c.setAutoPages(on))
handle('rules:update', (c, rules) => c.updateRules(rules))
handle('rules:test', (c, trigger) => c.runRules({ ids: [trigger], initial: false, data: {}, test: true }))
handle('control:current', (c, id, index) => c.setCurrent(id, index))
handle('control:test', (c, id, trigger) => c.trigger(id, trigger))
handle('brightness', (c, v) => c.setBrightness(v))
handle('boot:play', async (c, mode) => { await c.playBoot(mode); await c.syncAll() })
ipcMain.handle('device:boot', async (_e, id) => { const c = devices[id]; if (!c?.device) return false; await c.playBoot(); await c.syncAll(); return true })
handle('boot:set', (c, on) => c.setBootAnimation(on))
handle('calibrate:start', c => c.startCalibration().then(() => null, err => err.message))
handle('calibrate:finish', (c, save) => c.finishCalibration(save))
handle('calibrate:reset', c => c.resetCalibration())
handle('apps:info', c => ({ game: c.game, surfaces: c.surfaces(), apps: c.appChoices(), assigned: c.gameApps(), alerts: c.profile.alerts ?? null,
    bars: Object.fromEntries(c.surfaces().map(s => [s.id, c.barsFor(s.id)])) }))
handle('apps:setBars', (c, surface, bars) => c.setBars(surface, bars))
handle('apps:set', (c, surface, appId) => c.setApp(surface, appId))
handle('apps:setPage', (c, page, surface, appId) => c.setPageApp(page, surface, appId))
handle('apps:refresh', c => c.runApps())
handle('alerts:set', (c, surface) => c.setAlerts(surface))
ipcMain.handle('settings:get', () => ({ ...settings.data }))
ipcMain.handle('settings:set', (_e, key, value) => settings.set(key, value))
// Profiles from a file: the file's own "model" decides which device it's for,
// falling back to the device showing in the editor. Returns that device's id.
handle('profile:load', async (c, text) => {
    const data = JSON.parse(text)
    // Same model as the device on screen: load there; otherwise the first unit of that model
    const target = !data.model || data.model === c.model ? c : (Object.values(devices).find(d => d.model === data.model) ?? c)
    await target.replaceProfile(data)
    return target.id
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
ipcMain.handle('pages:all', () => Object.fromEntries(Object.entries(devices).map(([id, c]) => [id, { name: c.name, pages: (c.profile?.pages ?? []).map(p => ({ id: p.id, name: p.name })), surfaces: c.surfaces(), apps: c.appChoices() }])))
ipcMain.handle('devices', () => deviceList())
ipcMain.handle('backlight:available', () => feature('keyboardBacklight') ? backlight.available() : false)
// Licenses & notices (app/notices.json, from tools/gen-notices.mjs), and
// their links, opened in the browser
ipcMain.handle('notices', async () => JSON.parse(await readFile(path.join(here, 'notices.json'), 'utf8')))
ipcMain.handle('open:external', (_e, url) => { if (/^https?:\/\//.test(String(url))) shell.openExternal(String(url)) })
// Settings → Features: what each is, and whether it's on
// Kept for the editor, which still asks what's on: answered from the mods now
ipcMain.handle('features:get', () => Object.fromEntries(Object.entries(FEATURES).map(([id, f]) => [id, { ...f, on: feature(id) }])))

// Switching a feature's mod on or off takes effect where it can without a
// restart: the web server starts or stops, and phones pick the change up.
async function featureChanged(key) {
    const webKey = 'decks/phone-tablet'
    const tiltKey = FEATURES.tiltSelect?.mod
    if (key === webKey) {
        if (webDeckOn()) {
            await startWebServer()
            for (const entry of registry.filter(e => e.web && !devices[e.id])) await addController(entry)
        } else {
            webServer.stop()
            for (const entry of registry.filter(e => e.web && devices[e.id])) { await devices[entry.id].stop(); delete devices[entry.id] }
        }
        broadcastDevices()
    }
    if (key === webKey || key === tiltKey) {
        for (const entry of registry.filter(e => e.web)) {
            const d = devices[entry.id]?.device
            if (d) { d.flipMode = flipModeOf(entry); d.hello() }
        }
    }
    send('features', null)
}
ipcMain.handle('image:pick', async () => {
    const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'] }] })
    if (res.canceled || !res.filePaths[0]) return null
    return normalizeImage(await readFile(res.filePaths[0]))
})

// Restart, for the Settings page: mods are read once at start-up, so turning
// one on or off needs a new run.
//
// Under the systemd user service, ask systemd rather than relaunching
// ourselves: its ExecStop runs the app again with --quit, which is what closes
// the decks properly (a signal doesn't -- see the README), and a copy we
// spawned would land outside the unit. Started by hand, relaunch instead.
ipcMain.handle('app:restart', () => {
    if (process.env.INVOCATION_ID) {
        // --no-block: the job is queued with systemd and systemctl returns, so
        // it isn't still waiting around while the unit it asked about stops
        spawn('systemctl', ['--user', '--no-block', 'restart', 'loupedeck-app.service'], { detached: true, stdio: 'ignore' }).unref()
        return { via: 'systemd' }
    }
    app.relaunch()
    app.quit() // before-quit closes the decks first
    return { via: 'relaunch' }
})

ipcMain.handle('decks:list', () => ({ info: MODEL_INFO, sd: SD_MODEL_IDS, web: webDeckOn() }))
// Anything the editor throws, where it can actually be seen
ipcMain.on('ui:error', (_e, message) => {
    console.error(`Editor error: ${message}`)
    send('log', { device: '*', message: `Editor error: ${String(message).split('\n')[0]}` })
})

// ---- app groups ----
//
// A heading in the page list for an ordinary application, with no mod behind
// it: a name, the window it matches, and a colour. Pages under it are shown
// when that window is in focus, through the focus rules a page already has.
// It's for "my pages for Godot" -- a mod is for getting state out of a game.
const appGroups = () => settings.get('appGroups') ?? []
const groupId = group => `app:${group.id}`

// Their colours, so a group's pages are drawn in them like a game's
function registerGroupThemes() {
    for (const g of appGroups()) registerTheme(groupId(g), themeFromColor(g.color))
}

ipcMain.handle('groups:get', () => appGroups())
ipcMain.handle('groups:set', async (_e, groups) => {
    const clean = (Array.isArray(groups) ? groups : []).map(g => ({
        id: String(g.id || Date.now().toString(36)),
        name: String(g.name || 'App').slice(0, 40),
        match: { field: g.match?.field === 'title' ? 'title' : 'class', value: String(g.match?.value ?? '').trim() },
        color: /^#[0-9a-f]{6}$/i.test(g.color ?? '') ? g.color : null,
    }))
    await settings.set('appGroups', clean)
    registerGroupThemes()
    // A group that's gone takes no pages with it, but it can't leave them
    // filed under something that no longer exists either
    for (const c of Object.values(devices)) {
        if (c.dropMissingGroups()) c.emit('reload', {})
        await c.themeChanged()
    }
    send('groups', clean)
    return clean
})

ipcMain.handle('mods:list', () => mods.list())
// Switching a mod off takes everything that needs it with it; switching one
// on brings only itself, so a game coming back doesn't drag in apps that were
// deliberately left off.
ipcMain.handle('mods:setTree', async (_e, key, on) => {
    const map = { [key]: on }
    if (!on) for (const dep of mods.dependents(key)) map[dep] = false
    await mods.setMany(map)
    // A feature's switch takes effect now where it can
    for (const changed of Object.keys(map)) await featureChanged(changed)
    send('mods', mods.list())
    return mods.list()
})
ipcMain.handle('mods:set', async (_e, key, on) => {
    await mods.setEnabled(key, on)
    // Loading happens once at start-up, so this takes effect on the next run
    send('mods', mods.list())
    return mods.list()
})

app.whenReady().then(async () => {
    if (!SANDBOX) keyboard.start()
    await settings.load()
    // Mods before anything reads a registry: an app that isn't loaded should
    // never have appeared in a list in the first place
    await mods.loadAll(msg => console.log(msg))
    registerGroupThemes()
    await modules.start()
    focus.start()
    for (const ev of ['active', 'changed']) modules.on(ev, () => { send('modules', modulesInfo()); tray?.refresh() })
    // Running state shows in the Modules view; only send when it changes
    let running = ''
    modules.on('detected', () => { const now = [...modules.running].join(); if (now !== running) { running = now; send('modules', modulesInfo()) } })
    await loadRegistry()
    for (const entry of registry.filter(shown)) await addController(entry)
    setInterval(() => discover(), 3000)
    if (webDeckOn()) startWebServer()
    win = new BrowserWindow({
        width: 1280, height: 860, minWidth: 1000, minHeight: 700,
        title: 'Loupedeck', backgroundColor: '#0d1014', autoHideMenuBar: true,
        icon: path.join(here, 'icons', 'app-256.png'),
        show: false, // shown once the page is loaded (or left hidden, as a service)
        webPreferences: { preload: path.join(here, 'preload.cjs') },
    })
    // Closing the window only puts the app back in the panel: the devices keep
    // working without it. Quit from the panel icon (or Ctrl+Q there).
    win.on('close', e => {
        if (quitting) return
        e.preventDefault()
        win.hide()
        tray?.refresh()
    })
    await win.loadFile(path.join(here, 'ui', 'index.html'))
    if (!START_HIDDEN) win.show()
    tray = new AppTray({
        icon: path.join(here, 'icons', 'tray.png'),
        devices: deviceList,
        game: () => modules.get(modules.active)?.name ?? null,
        show: showWindow,
        hide: () => { win?.hide(); tray?.refresh() },
        visible: () => Boolean(win && !win.isDestroyed() && win.isVisible()),
        select: id => { showWindow(); send('select-device', { device: id }) },
        quit: () => app.quit(),
    })
    // Dev aids: LOUPEDECK_DEVSCRIPT=/path.js runs a script in the window,
    // LOUPEDECK_SCREENSHOT=/path.png saves a capture of the window
    if (process.env.LOUPEDECK_DEVSCRIPT) {
        win.webContents.on('console-message', e => console.log('[renderer]', e.message))
        setTimeout(async () => win.webContents.executeJavaScript(await readFile(process.env.LOUPEDECK_DEVSCRIPT, 'utf8')), 1500)
    }
    if (process.env.LOUPEDECK_SCREENSHOT) {
        setTimeout(async () => writeFile(process.env.LOUPEDECK_SCREENSHOT, (await win.capturePage()).toPNG()), Number(process.env.LOUPEDECK_SCREENSHOT_DELAY) || 4000)
    }
    trace('started')
})

let quitting = false
// A best-effort catch for Ctrl+C and the like when it's run from a terminal.
// It is NOT how the service stops: under Electron, Chromium takes these signals
// first and these handlers never run. Chromium's own handling does fire
// before-quit below, but it ignores the preventDefault there and destroys the
// process about a second later, part-way through closing the decks — SIGTRAP
// and a core dump. So the service asks for a real quit instead, by launching a
// second copy with --quit (see tools/loupedeck-app.service.in).
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => { trace(`got ${signal}`); app.quit() })
app.on('before-quit', async e => {
    trace('before-quit')
    if (quitting) return
    e.preventDefault()
    quitting = true
    // Whatever goes wrong in here, the process still has to go: an error on the
    // way out used to leave it hanging until systemd gave up and killed it
    try {
        // Close the serial session cleanly so the device accepts the next connect
        keyboard.stop()
        modules.stop()
        focus.stop()
        webServer.stop()
        // Nulled as well as destroyed: a late status change would otherwise
        // refresh a tray that's already gone, and that throws
        tray?.destroy()
        tray = null
        // One device failing to close mustn't take the others, or this handler,
        // with it (Promise.all would reject straight past the timeout below)
        await Promise.race([
            Promise.all(Object.values(devices).map(c => c.stop().catch(err => trace(`${c.name}: ${err.message}`)))),
            new Promise(r => setTimeout(r, 2000)),
        ])
        trace('devices closed')
        // Nothing may be awaited past this point. Once the devices are shut the
        // event loop can stall for good on the native teardown underneath, and
        // a timer waiting out there never comes back — which left the process
        // hanging until systemd killed it.
    } catch (err) {
        trace(`shutdown error: ${err.message}`)
    }
    // Everything of ours is now shut down, so leave immediately. Both of
    // Electron's own ways out (app.quit() and app.exit()) tear down Chromium
    // and the native modules under it, and that trapped on the way out —
    // SIGTRAP and a core dump on every stop and every logout. systemd's
    // cgroup takes the helper processes with us.
    trace('cleanup done, exiting')
    process.exit(0)
})
// Virtual device windows coming and going never quit the app; with the panel
// icon there, neither does closing the editor (it hides instead)
app.on('window-all-closed', () => { if (!tray) app.quit() })
