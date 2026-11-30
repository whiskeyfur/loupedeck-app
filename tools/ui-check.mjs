// Loads the editor, and each virtual device window, the way the app does, and
// reports anything the renderer throws.
//
// Worth having because a renderer is its own process: what it throws dies with
// it and reaches neither the app's log nor the journal, so a dead editor looks
// from outside like an app that started perfectly. `node --check` only parses,
// so it can't see an undefined name either. Both of those have shipped.
//
//   npm run ui-check
//
// It doesn't start the app, so calls into the main process fail: those are
// reported separately and expected. What matters is that the page builds.
import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const APP = path.join(here, '..', 'app')
const problems = []
const expected = /No handler registered|Error invoking remote method/

ipcMain.on('ui:error', (_e, m) => problems.push(['editor', String(m)]))
// Each window is closed before the next is opened, which would otherwise end
// the run: with no windows left, Electron quits of its own accord
app.on('window-all-closed', () => {})

async function check(label, file, query, preload, probe) {
    const win = new BrowserWindow({ width: 1400, height: 900, show: false, webPreferences: { preload } })
    win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) problems.push([label, message]) })
    win.webContents.on('preload-error', (_e, _p, err) => problems.push([label, `preload: ${err.message}`]))
    let built
    try {
        await win.loadFile(file, query ? { query } : undefined)
        await new Promise(r => setTimeout(r, 1200))
        built = await win.webContents.executeJavaScript(probe)
    } catch (err) {
        // One window failing shouldn't stop the rest being checked
        built = { error: err.message }
        problems.push([label, err.message])
    }
    console.log(`  ${label.padEnd(26)} ${JSON.stringify(built)}`)
    win.destroy()
    // The next window fails to load if it's made while this one is still
    // being torn down, which looks exactly like the page being broken
    await new Promise(r => setTimeout(r, 200))
}

app.whenReady().then(async () => {
    // The decks come from the mods, as they do in the running app
    const { Mods } = await import(`${APP}/mods/index.js`)
    const settings = { data: {}, get(k) { return this.data[k] }, async set(k, v) { this.data[k] = v } }
    await new Mods(settings).loadAll()
    const { MODEL_INFO, SD_MODEL_IDS } = await import(`${APP}/controls.js`)
    ipcMain.on('decks:sync', e => { e.returnValue = { info: MODEL_INFO, sd: SD_MODEL_IDS, web: false } })

    const only = process.argv.find(a => a.startsWith('--only='))?.slice(7)
    if (!only || only === 'editor') {
    console.log('editor:')
    await check('editor', path.join(APP, 'ui/index.html'), null, path.join(APP, 'preload.cjs'),
        `({ sidebar: document.getElementById('sidebar')?.children.length ?? -1,
            devices: document.getElementById('devices')?.children.length ?? -1,
            menus: document.querySelectorAll('#menubar .mbar').length })`)
    }

    if (!only || only === 'virtual') {
    console.log('virtual devices:')
    for (const model of ['ct', 'plus', 'sd:galleon-k100', 'sd:studio', 'grid:4x3']) {
        await check(model, path.join(APP, 'ui/virtual.html'), { model, name: 'Check' },
            path.join(APP, 'preload-virtual.cjs'),
            `({ parts: document.getElementById('ct')?.children.length ?? -1,
                size: document.getElementById('ct')?.style.width + 'x' + document.getElementById('ct')?.style.height })`)
    }

    }

    const real = problems.filter(([, m]) => !expected.test(m))
    console.log(`\n${real.length} problem${real.length === 1 ? '' : 's'}${problems.length > real.length ? ` (${problems.length - real.length} from the main process not running, expected)` : ''}`)
    for (const [where, m] of real.slice(0, 10)) console.log(`  ${where}: ${m.slice(0, 200)}`)
    app.exit(real.length ? 1 : 0)
})
