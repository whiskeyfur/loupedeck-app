// Owns the device, the profile and the virtual keyboard. Turns device input
// into actions, and keeps the device's screens and LEDs in sync with the
// current state of every control.
import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import path from 'node:path'
import { openDevice, listDevices, MODELS } from '../src/device.js'
import { HAPTIC } from 'loupedeck'
import { ALL_BUTTONS, pageAllButtons, CONTROL_BY_ID, controlById, modelInfo, controlsFor, STRIP_SLOTS, PAGED_IDS, defaultProfile, defaultState, controlData, isPaged, newPage, fullPage, pageModule, upgradeProfile, resolveKey, parentChoices } from './controls.js'
import { renderState, drawHoldRing } from './render.js'
import { createApp, renderApp, renderToast, isLive, appList, appModule } from './microapps.js'
import { VirtualKeyboard } from './keyboard.js'
import { coreBoot } from './boot.js'
import { focusMatches } from './focus.js'
import { createButtonApp, buttonAppDef } from './button-apps.js'
import { MAX_BARS } from './mods/apps/bars/index.js' // the mod loader registers it; this is just the cap
import { createDialApp, dialAppDef, dialAppList } from './dial-apps.js'
import { processWatch } from './process-watch.js'
import { appIcons } from './app-icon.js'
import { systemStats } from './system-stats.js'
import { themeFor } from './themes.js'
import { createCanvas } from 'canvas'

const RETRY_MS = 3000
// How long a control must be held before its 'hold' actions run, unless the
// state sets its own (state.hold.ms)
const HOLD_MS = 600
// How often the hold ring redraws while a control is held
const RING_MS = 50

// "If value": numbers compare numerically, names case-insensitively
function compareValue(actual, op, expected) {
    if (actual == null) return false
    const n = Number(expected)
    if (typeof actual === 'number' && !Number.isNaN(n)) {
        return op === '<' ? actual < n : op === '>' ? actual > n : op === '<=' ? actual <= n : op === '>=' ? actual >= n : op === '!=' ? actual !== n : actual === n
    }
    const a = String(actual).toLowerCase(), b = String(expected ?? '').trim().toLowerCase()
    return op === '!=' ? a !== b : op === 'contains' ? a.includes(b) : a === b
}

// Thrown by a "Stop" action to end the rest of the sequence
const STOP = Symbol('stop')

// Optional rule filter: a journal/status field (dots for nesting) must equal a
// value, ignoring case, e.g. { field: 'StationType', value: 'FleetCarrier' }
function filterMatches(filter, data) {
    if (!filter?.field?.trim()) return true
    const actual = filter.field.trim().split('.').reduce((o, k) => o?.[k], data)
    const n = Number(actual)
    return compareValue(actual !== undefined && actual !== '' && !Number.isNaN(n) && typeof actual !== 'boolean' ? n : actual, filter.op ?? '=', filter.value)
}
const sleep = ms => new Promise(res => setTimeout(res, ms))

export class Controller extends EventEmitter {
    // One controller per device. The virtual keyboard and the game modules
    // (modules/index.js) are shared between devices; pass the keyboard in, or
    // the controller makes and runs its own.
    //
    // Pages belong to a game module ('none', or a game mod's id): the device shows
    // the pages of the active game, coming back to the page it last showed
    // for that game.
    //
    // entry: this unit's registry record { id, name, serial, virtual }; with no
    // serial yet it takes the first unclaimed device of its model and learns it.
    // openVirtual(controller) opens an on-screen device for virtual entries.
    constructor({ profilePath, model = 'ct', keyboard, entry, openVirtual, modules, settings, backlight = null, focus = null, feature = () => true }) {
        super()
        this.profilePath = profilePath
        this.model = model
        this.entry = entry ?? { id: model, name: modelInfo(model).name, serial: null }
        this.id = this.entry.id
        this.openVirtual = openVirtual
        this.controls = controlsFor(model)
        this.info = modelInfo(model)
        this.controlIds = new Set(this.controls.map(c => c.id))
        this.pagedIds = this.controls.filter(c => isPaged(c.id)).map(c => c.id)
        this.device = null
        this.deviceStatus = 'connecting'
        this.ownsShared = !keyboard
        this.keyboard = keyboard ?? new VirtualKeyboard()
        this.keyboard.on('status', () => this.emit('status', this.status()))
        this.touchKeys = new Map() // touch id -> key control id
        this.apps = {} // surface -> running microapp
        this.modules = modules
        this.backlight = backlight // the Galleon keyboard's backlight, for the Brightness action
        this.feature = feature // Settings → Features
        this.game = modules.active
        this.settings = settings
        this.toasts = []
        // Listen to every module; undone in stop()
        this.unlisten = []
        const on = (emitter, ev, fn) => { emitter.on(ev, fn); this.unlisten.push(() => emitter.off(ev, fn)) }
        for (const m of modules.list()) {
            on(m, 'triggers', t => { if (modules.enabled(m.id)) this.runRules(t) })
            on(m, 'state', () => { this.syncBindings(); this.refreshButtonApps(m.id); if (m.id === this.game) this.refreshDial() })
            on(m, 'apps', () => this.scheduleApps())
            on(m, 'toast', t => { if (m.id === this.game) this.toast(t) })
            on(m, 'contexts', contexts => {
                this.emit('game', { module: m.id, contexts })
                this.scheduleApps()
                if (m.id === this.game) this.autoPage(contexts)
            })
            on(m, 'boarding', vehicle => { if (m.id === this.game) this.boarded(vehicle) })
        }
        on(modules, 'active', id => this.setGame(id))
        if (focus) on(focus, 'focus', win => this.focusPage(win))
        // Desktop's stat button apps redraw as the computer's numbers change
        on(systemStats, 'update', () => this.refreshButtonApps('none'))
        // Program keys (mods/apps/program) follow whether their program is really running
        on(processWatch, 'update', () => this.refreshButtonApps('core'))
        // ...and redraw once the program's own icon has been found
        on(appIcons, 'update', () => this.refreshButtonApps('core'))
        // A game switched on appears in the page list at once, with no pages
        // of its own until one is asked for
        on(modules, 'changed', () => { this.emit('reload', {}); this.startApps(); this.syncAll() })
        this.drawQueue = Promise.resolve()
    }

    // Replace the whole profile (e.g. one loaded from a file), keeping a backup
    async replaceProfile(data) {
        if (!data || typeof data !== 'object' || !(data.pages || data.controls)) throw new Error("That file isn't a Loupedeck app profile")
        const backup = `${this.profilePath}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`
        await writeFile(backup, JSON.stringify({ ...this.profile, model: this.model }, null, 2))
        this.profile = upgradeProfile(structuredClone(data), this.model)
        this.saveProfile()
        this.log(`Loaded a new profile for ${this.name} (previous one saved as ${path.basename(backup)})`)
        this.emit('reload', {})
        await this.setGame(this.modules.active, true)
        this.startApps()
        if (this.device) await this.syncAll()
        this.syncBindings()
    }

    async start() {
        this.profile = await this.loadProfile()
        this.dropMissingGroups()
        await this.setGame(this.modules.active, true)
        // A tablet last seen the other way round starts on that orientation's profile
        if (this.entry.web && this.entry.screen) await this.setOrientation(Controller.orientationOf(this.entry.screen))
        this.startApps()
        // A clock or a ship's rings redraw on their own: every second when
        // something wants a second hand, every fifteen otherwise
        this.dialTimer = setInterval(() => {
            const app = this.dialApp()
            if (!app) return
            const def = dialAppDef(this.dialRecord()?.type)
            const fast = def?.seconds || app.wantsSeconds
            if (fast || Date.now() - (this.dialDrawn ?? 0) > 15000) { this.dialDrawn = Date.now(); this.refreshDial() }
        }, 1000)
        // Countdown apps (missions, carrier) redraw every few seconds
        this.liveTimer = setInterval(async () => {
            for (const [surface, app] of Object.entries(this.apps)) if (isLive(app)) { await app.update().catch(() => {}); this.drawApp(surface) }
        }, 5000)
        if (this.ownsShared) this.keyboard.start()
        this.connectLoop()
    }

    async stop() {
        this.stopping = true
        clearInterval(this.liveTimer)
        clearInterval(this.dialTimer)
        this.clearHolds()
        for (const off of this.unlisten) off()
        if (this.ownsShared) this.keyboard.stop()
        await this.drawQueue.catch(() => {})
        await this.device?.close()
    }

    // This device's definition of a control (sizes differ between models)
    control(id) {
        return this.controls.find(c => c.id === id) ?? controlById(id)
    }

    get name() {
        return this.entry.name
    }

    status() {
        return { connection: this.deviceStatus, keyboard: this.keyboard.status, standIn: Boolean(this.device?.standIn) }
    }

    log(message) {
        this.emit('log', { time: Date.now(), message })
    }

    // ---- profile ----

    async loadProfile() {
        try {
            return upgradeProfile(JSON.parse(await readFile(this.profilePath, 'utf8')), this.model)
        } catch (err) {
            if (err.code !== 'ENOENT') this.log(`Couldn't read profile (${err.message}); starting fresh`)
            return defaultProfile(this.model)
        }
    }

    saveProfile() {
        clearTimeout(this.saveTimer)
        // Bound to the profile and file of the moment (a tablet turning swaps both)
        const profile = this.profile, file = this.profilePath
        this.saveTimer = setTimeout(() => this.writeProfile(profile, file), 300)
    }

    async writeProfile(profile = this.profile, file = this.profilePath) {
        await mkdir(path.dirname(file), { recursive: true })
        const tmp = `${file}.tmp`
        await writeFile(tmp, JSON.stringify({ ...profile, model: this.model }, null, 2))
        await rename(tmp, file)
    }

    // Which of the four ways up a phone or tablet's screen report is:
    // 'portrait', 'portrait-flipped', 'landscape', 'landscape-flipped'
    static orientationOf(screen) {
        if (!screen) return 'portrait'
        const base = screen.w > screen.h ? 'landscape' : 'portrait'
        return screen.angle === 180 || screen.angle === 270 ? `${base}-flipped` : base
    }

    // Phones and tablets keep a profile per way up (all four): the buttons sit
    // in different places each way (and dead areas fall differently), so
    // turning the device switches to that way's own pages and keys. The first
    // time a way is used, it starts as a copy of the one before.
    async setOrientation(orientation) {
        if (!this.entry.web || !this.profile || orientation === this.orientation) return
        this.orientation = orientation
        const base = this.basePath ??= this.profilePath
        const file = orientation === 'portrait' ? base : base.replace(/\.json$/, `-${orientation}.json`)
        if (file === this.profilePath) return
        // Finish the old one's save, then load (or start) the new one
        clearTimeout(this.saveTimer)
        await this.writeProfile()
        const fresh = await readFile(file, 'utf8').then(() => false, () => true)
        const copy = fresh ? structuredClone(this.profile) : null
        // Button apps are blocks of neighbouring keys; turned, those keys aren't
        // neighbours any more, so a new way up starts without them
        if (copy) for (const p of copy.pages) delete p.buttonApps
        this.profilePath = file
        this.profile = fresh ? copy : await this.loadProfile()
        if (fresh) this.saveProfile()
        this.buttonApps = {}
        this.buttonAppLooks = {}
        this.log(`${this.name}: ${orientation} profile`)
        await this.setGame(this.modules.active, true)
        this.startApps()
        this.emit('reload', {})
        if (this.device) await this.syncAll()
    }

    data(id) {
        return controlData(this.profile, id)
    }

    // page: the page the editor was showing, so an edit never lands on another page
    updateControl(id, data, page = this.profile.page) {
        const c = controlData(this.profile, id, page)
        if (!c) return
        c.states = data.states.length ? data.states : [defaultState(this.control(id))]
        c.current = Math.min(Math.max(0, data.current ?? c.current), c.states.length - 1)
        if (data.binding) c.binding = data.binding
        else delete c.binding
        this.saveProfile()
        if (c.binding) this.syncBindings()
        if (isPaged(id) && page !== this.profile.page) return
        return this.refresh(id)
    }

    setCurrent(id, index) {
        const c = this.data(id)
        const n = c.states.length
        c.current = ((index % n) + n) % n
        this.saveProfile()
        this.emit('current', { id, current: c.current, page: this.profile.page })
        return this.refresh(id)
    }

    setBrightness(value) {
        this.profile.brightness = Math.min(1, Math.max(0, value))
        this.saveProfile()
        this.emit('brightness', { value: this.profile.brightness })
        return this.device?.setBrightness(this.profile.brightness)
    }

    // ---- pages ----

    pageInfo() {
        return { page: this.profile.page, pages: this.profile.pages, game: this.game }
    }

    async setPage(index) {
        const n = this.profile.pages.length
        const apps = this.appSig()
        this.profile.page = ((index % n) + n) % n
        const pg = this.profile.pages[this.profile.page]
        ;(this.profile.lastPage ??= {})[pageModule(pg)] = pg.id
        // Showing a page of another game puts this device on that game: its
        // strips, its colours. Pages have always belonged to a game, but only
        // the game picker moved between them, so nothing had to follow a page
        // across. Taken before anything is drawn, so the draw is in the right
        // colours and the strips are the right game's.
        const moved = pageModule(pg) !== this.game
        if (moved) {
            this.game = pageModule(pg)
            this.startApps()
            for (const srf of this.surfaces()) if (!this.apps[srf.id]) this.emit('appframe', { surface: srf.id, image: null })
            this.emit('game', { module: this.game, contexts: this.modules.get(this.game)?.contexts ?? [] })
        }
        this.saveProfile()
        this.sendWidgets()
        await this.pagesChanged()
        for (const id of this.pagedIds) this.pushToDevice(id)
        await this.appsMaybeChanged(apps)
        return this.drawQueue
    }

    // Next or previous page of the same game as the page showing
    stepPage(delta) {
        const game = pageModule(this.profile.pages[this.profile.page])
        const same = this.profile.pages.map((p, i) => pageModule(p) === game ? i : -1).filter(i => i >= 0)
        const at = same.indexOf(this.profile.page)
        return this.setPage(same[(((at + delta) % same.length) + same.length) % same.length])
    }

    // The active game changed: show that game's pages, at the page last shown
    // for it (a game with no pages yet gets a first page)
    async setGame(game, quiet = false) {
        if (!this.profile) return
        this.game = game
        const pages = this.profile.pages
        const showing = pages[this.profile.page]
        if (pageModule(showing) === game) return quiet ? undefined : this.pagesChanged()
        let index = pages.findIndex(p => p.id === this.profile.lastPage?.[game] && pageModule(p) === game)
        if (index < 0) index = pages.findIndex(p => pageModule(p) === game)
        if (index < 0) {
            pages.push({ ...fullPage('Page 1', this.model), module: game })
            index = pages.length - 1
        }
        this.log(`${this.name}: ${this.modules.get(game)?.name ?? 'Desktop'} pages`)
        if (quiet && !this.device) { this.profile.page = index; return this.saveProfile() }
        await this.setPage(index)
        // Each game has its own apps on the screens
        this.startApps()
        for (const s of this.surfaces()) if (!this.apps[s.id]) this.emit('appframe', { surface: s.id, image: null })
        // Switching games plays the new game's boot animation
        if (this.device && this.profile.bootAnimation !== false) { await this.playBoot(); await this.syncAll() }
        const contexts = this.modules.get(game)?.contexts
        if (contexts) await this.autoPage(contexts)
    }

    // mode: 'empty' (blank keys), 'copy' (same keys and parent), 'child' (inherits this page)
    // A first page for a game that has none. The page list shows every game
    // that's switched on, so one can be given a page without going through
    // the game picker first.
    // A page belonging to an app group that has gone -- deleted, or a profile
    // carried to a machine that never had it -- goes back to Desktop. Left as
    // it was, it shows under a heading named after the group's raw id and
    // there is no way to reach it.
    dropMissingGroups() {
        if (!this.profile) return false
        const live = new Set((this.settings?.get('appGroups') ?? []).map(g => `app:${g.id}`))
        let moved = 0
        for (const page of this.profile.pages) {
            const m = pageModule(page)
            if (!m.startsWith('app:') || live.has(m)) continue
            page.module = 'none'
            moved++
        }
        if (moved) {
            this.log(`${this.name}: ${moved} page${moved > 1 ? 's' : ''} of a deleted app group moved to Desktop`)
            this.saveProfile()
        }
        return moved > 0
    }

    async addPageForGame(game, focus = null) {
        if (!this.profile) return
        const had = this.profile.pages.findIndex(p => pageModule(p) === game)
        if (had >= 0) return this.setPage(had)
        const page = { ...fullPage('Page 1', this.model), module: game }
        // An app group's page comes up when that app does, without being told
        // again: the group already knows the window it means
        const rules = (focus ?? []).filter(r => String(r?.value ?? '').trim())
        if (rules.length) page.focus = rules.map(r => ({ field: r.field === 'title' ? 'title' : 'class', value: String(r.value).trim() }))
        this.profile.pages.push(page)
        this.saveProfile()
        this.emit('reload', {})
        return this.setPage(this.profile.pages.length - 1)
    }

    addPage(mode = 'empty') {
        const current = this.profile.pages[this.profile.page]
        let page
        if (mode === 'copy' || mode === true) {
            page = { ...structuredClone(current), id: newPage('').id }
            if (page.buttonApps) page.buttonApps = page.buttonApps.map(r => ({ ...r, id: newPage('').id }))
        }
        else if (mode === 'child') page = newPage('', current.id)
        else page = newPage('')
        page.module = pageModule(current)
        const n = this.profile.pages.filter(p => pageModule(p) === page.module).length + 1
        page.name = mode === 'child' ? `${current.name} › ${n}` : `Page ${n}`
        this.profile.pages.push(page)
        return this.setPage(this.profile.pages.length - 1)
    }

    async setPageParent(index, parentId) {
        const pg = this.profile.pages[index]
        if (!pg) return
        // "All buttons": no parent page, laid out as buttons everywhere
        if (parentId === ALL_BUTTONS) {
            pg.parent = null
            pg.layout = 'buttons'
        } else {
            const parentIndex = this.profile.pages.findIndex(p => p.id === parentId)
            if (parentId && !parentChoices(this.profile, index).includes(parentIndex)) return
            pg.parent = parentId || null
            delete pg.layout
        }
        this.saveProfile()
        await this.pagesChanged()
        this.sendWidgets()
        for (const id of this.pagedIds) this.pushToDevice(id)
        return this.drawQueue
    }

    // Give a page its own copy of a key it was inheriting
    async overrideKey(index, id) {
        const pg = this.profile.pages[index]
        if (!pg || !isPaged(id) || pg.keys[id]) return
        pg.keys[id] = structuredClone(resolveKey(this.profile, index, id).data)
        this.saveProfile()
        await this.pagesChanged()
    }

    // Drop a page's own key so it inherits again
    async inheritKey(index, id) {
        const pg = this.profile.pages[index]
        if (!pg?.keys[id]) return
        delete pg.keys[id]
        this.saveProfile()
        await this.pagesChanged()
        if (index === this.profile.page) await this.pushToDevice(id)
    }

    renamePage(index, name) {
        if (!this.profile.pages[index]) return
        this.profile.pages[index].name = String(name).trim() || `Page ${index + 1}`
        this.saveProfile()
        return this.pagesChanged()
    }

    deletePage(index) {
        const doomed = this.profile.pages[index]
        // Every game keeps at least one page
        if (!doomed || this.profile.pages.filter(p => pageModule(p) === pageModule(doomed)).length < 2) return
        const [gone] = this.profile.pages.splice(index, 1)
        // Its children now inherit from its parent instead
        for (const p of this.profile.pages) if (p.parent === gone.id) p.parent = gone.parent
        // Stay on the same page when an earlier one is removed
        let page = index < this.profile.page ? this.profile.page - 1 : Math.min(this.profile.page, this.profile.pages.length - 1)
        // Deleting the page showing: show another page of the same game
        if (pageModule(this.profile.pages[page]) !== pageModule(gone)) page = this.profile.pages.findIndex(p => pageModule(p) === pageModule(gone))
        return this.setPage(page)
    }

    // Show the page set for the most specific situation the game reports.
    // Only runs when the situation changes, so a page picked by hand stays
    // until the next change.
    autoPage(contexts) {
        if (this.profile.autoPages === false) return
        const m = this.modules.get(this.game)
        for (const ctx of contexts) {
            const index = this.profile.pages.findIndex(p => pageModule(p) === this.game && p.auto?.includes(ctx))
            if (index < 0) continue
            if (index !== this.profile.page) {
                const label = m?.contextList.find(c => c.id === ctx)?.label ?? ctx
                this.log(`${m?.name ?? 'Game'}: ${label} → ${this.profile.pages[index].name}`)
                return this.setPage(index)
            }
            return
        }
    }

    // A page can show while an app is in focus (page.focus: [{ field: 'class' |
    // 'title', value }]). When focus moves to a matching app, its page shows;
    // when it moves on to an app no page wants, the page from before comes back.
    focusPage(win) {
        if (!this.profile || this.profile.autoPages === false) return
        const index = this.profile.pages.findIndex(p => pageModule(p) === this.game && (p.focus ?? []).some(r => focusMatches(r, win)))
        const showing = this.profile.pages[this.profile.page]
        if (index >= 0) {
            if (index === this.profile.page) return
            if (!this.focusShown) this.focusReturn = showing?.id
            this.focusShown = this.profile.pages[index].id
            this.log(`${win.cls || win.title} in focus → ${this.profile.pages[index].name}`)
            return this.setPage(index)
        }
        // Back to where we were, unless the page was changed by hand meanwhile
        if (this.focusShown && showing?.id === this.focusShown) {
            const back = this.profile.pages.findIndex(p => p.id === this.focusReturn)
            this.focusShown = this.focusReturn = null
            if (back >= 0) return this.setPage(back)
        }
        this.focusShown = this.focusReturn = null
    }

    setPageFocus(index, rules) {
        const pg = this.profile.pages[index]
        if (!pg) return
        pg.focus = (rules ?? []).filter(r => String(r.value ?? '').trim()).map(r => ({ field: r.field === 'title' ? 'title' : 'class', value: String(r.value).trim() }))
        if (!pg.focus.length) delete pg.focus
        this.saveProfile()
        return this.pagesChanged()
    }

    // A copy of any page (not just the one showing), placed after it
    duplicatePage(index) {
        const src = this.profile.pages[index]
        if (!src) return
        const copy = { ...structuredClone(src), id: newPage('').id, name: `${src.name} copy` }
        delete copy.auto
        delete copy.focus
        // Its own copy of any button apps (they keep state, like the keyboard's layer)
        if (copy.buttonApps) copy.buttonApps = copy.buttonApps.map(r => ({ ...r, id: newPage('').id }))
        this.profile.pages.splice(index + 1, 0, copy)
        if (this.profile.page > index) this.profile.page++
        return this.setPage(index + 1)
    }

    // ---- button apps (button-apps.js): apps that take over a block of keys ----

    // The button app a key belongs to on the page showing: { record, app, index }
    buttonAppKey(id, pageIndex = this.profile.page) {
        for (const record of this.profile.pages[pageIndex]?.buttonApps ?? []) {
            const index = record.keys.indexOf(id)
            if (index < 0) continue
            this.buttonApps ??= {}
            const def = buttonAppDef(record.type)
            const app = (this.buttonApps[record.id] ??= createButtonApp(record, this.modules.get(def?.module)?.shared ?? { settings: this.settings }))
            return app ? { record, app, index } : null
        }
        return null
    }

    // A game's state changed: redraw that game's live button apps on the page
    // showing (only keys whose look changed)
    refreshButtonApps(module) {
        if (!this.profile) return
        for (const record of this.profile.pages[this.profile.page]?.buttonApps ?? []) {
            const def = buttonAppDef(record.type)
            if (!def?.live || def.module !== module) continue
            for (const k of record.keys) {
                const ba = this.buttonAppKey(k)
                const look = JSON.stringify(ba?.app.state(ba.index, this.theme()))
                this.buttonAppLooks ??= {}
                if (this.buttonAppLooks[k] === look) continue
                this.buttonAppLooks[k] = look
                this.pushToDevice(k)
                this.preview(k).then(images => this.emit('preview', { id: k, images }))
            }
        }
    }

    // A display button app draws one picture across its block; each key shows
    // its slice. The picture is drawn once per change (its signature) and size.
    buttonAppTile(ba, control) {
        const k = control.display.w, { cols, rows } = ba.record
        const sig = ba.app.state(ba.index).sig
        this.blockCache ??= {}
        let c = this.blockCache[ba.record.id]
        if (!c || c.sig !== sig || c.k !== k || c.theme !== this.game) {
            const canvas = createCanvas(cols * k, rows * k)
            try { ba.app.draw(canvas.getContext('2d'), cols * k, rows * k, this.theme()) } catch (err) { this.log(`${ba.record.title ?? ba.record.type}: ${err.message}`) }
            c = this.blockCache[ba.record.id] = { canvas, sig, k, theme: this.game }
        }
        const tile = createCanvas(k, k)
        tile.getContext('2d').drawImage(c.canvas, -(ba.index % cols) * k, -Math.floor(ba.index / cols) * k)
        return tile
    }

    // ---- dial apps (dial-apps.js): the CT's round screen under the dial ----

    // What the dial shows for the game showing: { type, config } or nothing
    dialRecord() { return (this.profile?.dial ?? {})[this.game] ?? null }

    // The apps this device can offer: only a deck with a dial has anywhere to
    // put one, and only the games that are on contribute theirs
    dialChoices() {
        if (!this.controls.some(c => c.kind === 'dial')) return []
        return dialAppList(this.modules.enabled(this.game) ? [this.game] : [])
    }

    // The running app, rebuilt whenever the record changes
    dialApp() {
        const record = this.dialRecord()
        if (!record?.type || !dialAppDef(record.type)) { this.dial = null; return null }
        if (!this.dial || this.dialSig !== JSON.stringify(record)) {
            const def = dialAppDef(record.type)
            this.dial = createDialApp(record, this.modules.get(def.module)?.shared ?? { settings: this.settings })
            this.dialSig = JSON.stringify(record)
        }
        return this.dial
    }

    async setDialApp(type, config) {
        const dial = (this.profile.dial ??= {})
        if (!type) delete dial[this.game]
        else dial[this.game] = { type, config: config ?? dial[this.game]?.config ?? {} }
        this.dial = null
        this.saveProfile()
        await this.pushToDevice('knobCT')
        this.emit('preview', { id: 'knobCT', images: await this.preview('knobCT') })
    }

    // Draw the dial again, for an app that shows the time or the game's state
    async refreshDial() {
        if (!this.dialApp()) return
        await this.pushToDevice('knobCT')
        this.emit('preview', { id: 'knobCT', images: await this.preview('knobCT') })
    }

    // A touch on the dial's screen, in its own coordinates. A wedge app turns
    // it into one of its wedges, which gets a tap and a hold of its own, just
    // like a key: the tap runs when the finger lifts, the hold at its threshold.
    startDialTouch(x, y) {
        const app = this.dialApp()
        const control = this.controls.find(c => c.kind === 'dial')
        if (!app?.tap || !control) return false
        const hit = app.tap(x, y, control.display.w)
        if (!hit) return false
        this.dialHit = hit
        this.emit('input', { id: 'knobCT', trigger: 'press', ignored: false })
        if (!hit.hold?.length) return true
        this.holdTimers ??= {}
        clearTimeout(this.holdTimers.knobCT?.timer)
        this.holdTimers.knobCT = { alsoRelease: false, timer: setTimeout(() => {
            delete this.holdTimers.knobCT
            this.stopHoldRing('knobCT')
            ;(this.holdFired ??= new Map()).set('knobCT', false)
            this.emit('input', { id: 'knobCT', trigger: 'hold', ignored: false })
            this.runSequence('knobCT', hit.hold, `Dial: ${hit.label} hold`).catch(err => this.log(err.message))
        }, hit.holdMs) }
        this.startHoldRing('knobCT', { hold: {} }, hit.holdMs)
        return true
    }

    // The finger came off: unless its hold already ran, this was a tap
    async endDialTouch() {
        const hit = this.dialHit
        this.dialHit = null
        if (!hit) return
        if (this.endHold('knobCT')) return
        if (hit.press?.length) await this.runSequence('knobCT', hit.press, `Dial: ${hit.label}`)
        else this.log(`Dial: ${hit.label} has no actions yet`)
    }

    // The colours of the game showing (themes.js)    // The colours of the game showing (themes.js)
    theme() { return themeFor(this.game, this.settings) }

    // The colours changed (Desktop's colour was picked): redraw what uses them
    async themeChanged() {
        this.buttonAppLooks = {}
        for (const record of this.profile?.pages[this.profile.page]?.buttonApps ?? []) for (const k of record.keys) this.pushToDevice(k)
        await this.runApps()
        await this.pagesChanged()
    }

    // The app key's look, its text sized to the key
    buttonAppState(ba, control) {
        const st = ba.app.state(ba.index, this.theme())
        return { ...st, fontSize: Math.round((st.fontSize ?? 24) * (control.display?.w ?? 90) / 90) }
    }

    async addButtonApp(pageIndex, type, cols, rows, keys) {
        const pg = this.profile.pages[pageIndex]
        const def = buttonAppDef(type)
        if (!pg || !def) return 'unknown app'
        if (keys.length !== cols * rows || keys.some(k => !this.controlIds.has(k) || !isPaged(k))) return 'those aren\'t all buttons'
        if (cols < def.min[0] || rows < def.min[1]) return `${def.title} needs at least ${def.min[0]} × ${def.min[1]} buttons`
        if ((pg.buttonApps ?? []).some(r => r.keys.some(k => keys.includes(k)))) return 'another button app is already there'
        ;(pg.buttonApps ??= []).push({ id: newPage('').id, type, title: def.title, cols, rows, keys, actions: { press: structuredClone(def.defaultActions ?? []) } })
        this.saveProfile()
        await this.pagesChanged()
        if (pageIndex === this.profile.page) for (const k of keys) await this.pushToDevice(k)
        for (const k of keys) this.emit('preview', { id: k, images: await this.preview(k) })
        return null
    }

    // A button app on a phone or tablet's own cells: it takes keys nobody uses
    // (from the top down) and sits on those cells, screen space or not. A
    // display app joins up seamlessly; any other app's keys become buttons there
    async addWidget(pageIndex, type, cols, rows, cells) {
        const pg = this.profile.pages[pageIndex]
        const def = buttonAppDef(type)
        if (!pg || !def) return 'unknown app'
        if (cells.length !== cols * rows) return 'bad block'
        const used = new Set((pg.buttonApps ?? []).flatMap(r => r.keys))
        const keys = this.controls.filter(c => c.kind === 'key').map(c => c.id).reverse().filter(k => !used.has(k)).slice(0, cells.length).reverse()
        if (keys.length < cells.length) return `not enough keys for ${cols} × ${rows}: make the grid bigger (right-click the tab, Grid size…)`
        ;(pg.buttonApps ??= []).push({ id: newPage('').id, type, title: def.title, cols, rows, keys, cells, actions: { press: structuredClone(def.defaultActions ?? []) } })
        this.saveProfile()
        await this.pagesChanged()
        this.sendWidgets()
        if (pageIndex === this.profile.page) for (const k of keys) await this.pushToDevice(k)
        for (const k of keys) this.emit('preview', { id: k, images: await this.preview(k) })
        return null
    }

    // Tell a phone or tablet which keys sit on screen cells on the page showing
    sendWidgets() {
        if (!this.device?.sendWidgets) return
        const allButtons = pageAllButtons(this.profile, this.profile.page)
        const items = (this.profile.pages[this.profile.page]?.buttonApps ?? []).filter(r => r.cells)
            .flatMap(r => r.keys.map((k, i) => ({ key: Number(k.slice(3)), cell: r.cells[i], ...(buttonAppDef(r.type)?.display ? {} : { button: true }) })))
        this.device.sendWidgets(items, allButtons)
    }

    // The actions a button app runs when pressed (set in the editor)
    setButtonAppActions(pageIndex, appId, actions) {
        const record = this.profile.pages[pageIndex]?.buttonApps?.find(r => r.id === appId)
        if (!record) return
        record.actions = { press: Array.isArray(actions) ? actions : [] }
        this.saveProfile()
    }

    // An app's own settings (buttonAppDef().config): kept on the record, and the
    // running app is rebuilt with them
    async setButtonAppConfig(pageIndex, appId, config) {
        const record = this.profile.pages[pageIndex]?.buttonApps?.find(r => r.id === appId)
        if (!record) return
        record.config = config && typeof config === 'object' ? config : {}
        delete this.buttonApps?.[appId]
        this.buttonAppLooks = {}
        this.saveProfile()
        await this.pagesChanged()
        if (pageIndex === this.profile.page) for (const k of record.keys) await this.pushToDevice(k)
        for (const k of record.keys) this.emit('preview', { id: k, images: await this.preview(k) })
    }

    async removeButtonApp(pageIndex, appId) {
        const pg = this.profile.pages[pageIndex]
        const record = pg?.buttonApps?.find(r => r.id === appId)
        if (!record) return
        pg.buttonApps = pg.buttonApps.filter(r => r !== record)
        if (!pg.buttonApps.length) delete pg.buttonApps
        delete this.buttonApps?.[appId]
        this.saveProfile()
        await this.pagesChanged()
        this.sendWidgets()
        if (pageIndex === this.profile.page) for (const k of record.keys) await this.pushToDevice(k)
        for (const k of record.keys) this.emit('preview', { id: k, images: await this.preview(k) })
    }

    // ---- controls bound to a game state ----

    // Put every control bound to a game state (gear, lights…) into the state
    // the game reports, on all pages, and redraw the ones showing
    syncBindings() {
        if (!this.profile) return
        const changed = new Set()
        const apply = c => {
            if (!c?.binding) return
            const s = this.modules.bindingState(c.binding)
            if (s === null || s >= c.states.length || c.current === s) return
            c.current = s
            changed.add(c)
        }
        for (const c of Object.values(this.profile.controls)) apply(c)
        for (const p of this.profile.pages) for (const k of Object.values(p.keys ?? {})) apply(k)
        if (!changed.size) return
        this.saveProfile()
        for (const c of this.controls) {
            const d = this.data(c.id)
            if (!changed.has(d)) continue
            this.emit('current', { id: c.id, current: d.current, page: this.profile.page })
            this.refresh(c.id)
        }
    }

    // Numbers and names from the games for "If value" conditions
    valueOf(what) {
        return this.modules.valueOf(what)
    }

    // ---- game triggers ----

    updateRules(rules) {
        this.profile.rules = rules
        this.saveProfile()
    }

    // Run every rule whose trigger fired. At startup the game's current state
    // arrives as "initial" triggers: those only sync pages and states, they
    // never press keys or run commands.
    async runRules({ ids, initial, data, test = false }) {
        this.emit('gameevent', { ids, initial, time: Date.now() })
        for (const rule of this.profile.rules ?? []) {
            if (rule.enabled === false || !ids.includes(rule.trigger) || (!test && !filterMatches(rule.filter, data))) continue
            if (!initial) this.log(`Game trigger: ${rule.name || rule.trigger}`)
            const actions = (rule.actions ?? []).filter(a => !initial || a.type === 'state' || a.type === 'page')
            await this.runSequence(null, actions, `Game trigger ${rule.name || rule.trigger}`)
        }
    }

    setPageAuto(index, contexts) {
        if (!this.profile.pages[index]) return
        this.profile.pages[index].auto = contexts
        this.saveProfile()
        this.pagesChanged()
        // Apply right away if this page now matches where the player is
        return this.autoPage(this.modules.get(this.game)?.contexts ?? [])
    }

    setAutoPages(on) {
        this.profile.autoPages = Boolean(on)
        this.saveProfile()
        if (on) return this.autoPage(this.modules.get(this.game)?.contexts ?? [])
    }

    // Tell the editor about pages, with previews for the keys now showing
    async pagesChanged() {
        const previews = {}
        for (const id of this.pagedIds) previews[id] = await this.preview(id)
        this.emit('pages', { ...this.pageInfo(), previews })
    }

    currentState(id) {
        const c = this.data(id)
        return c.states[c.current] ?? c.states[0]
    }

    // ---- rendering ----

    async preview(id) {
        const control = this.control(id)
        const states = this.data(id).states
        if (!control.display) return states.map(() => null)
        // The dial shows its app, when it has one
        if (control.kind === 'dial' && this.dialApp()) return [(await this.renderControl(id)).toDataURL()]
        // A key that's part of a button app shows the app's key
        const ba = this.buttonAppKey(id)
        if (ba?.app?.draw) return [this.buttonAppTile(ba, control).toDataURL()]
        if (ba) return [(await renderState(this.buttonAppState(ba, control), control.display.w, control.display.h)).toDataURL()]
        return Promise.all(states.map(async s => (await renderState(s, control.display.w, control.display.h)).toDataURL()))
    }

    async allPreviews() {
        const out = {}
        for (const c of this.controls) out[c.id] = await this.preview(c.id)
        return out
    }

    // Re-render one control in the editor and on the device
    async refresh(id) {
        this.emit('preview', { id, images: await this.preview(id) })
        await this.pushToDevice(id)
    }

    pushToDevice(id) {
        const job = async () => {
            const device = this.device
            if (!device) return
            const control = this.control(id)
            const ba = isPaged(id) && this.buttonAppKey(id)
            const state = ba ? this.buttonAppState(ba, control) : this.currentState(id)
            if (control.led) await device.setButtonColor({ id: Number(id.slice(3)), color: state.led || '#000000' })
            if (!control.display) return
            await this.sendCanvas(device, control, id, await this.renderControl(id))
        }
        // One device write at a time so images never interleave
        this.drawQueue = this.drawQueue.then(job).catch(err => this.log(`Draw failed for ${id}: ${err.message}`))
        return this.drawQueue
    }

    // What a control looks like right now: a button app's key, or its own state
    async renderControl(id) {
        const control = this.control(id)
        if (!control.display) return null
        if (control.kind === 'dial') {
            const app = this.dialApp()
            if (app) {
                const size = control.display.w
                const canvas = createCanvas(size, control.display.h)
                try { app.draw(canvas.getContext('2d'), size, this.theme()) } catch (err) { this.log(`Dial app: ${err.message}`) }
                return canvas
            }
        }
        const ba = isPaged(id) && this.buttonAppKey(id)
        if (ba?.app?.draw) return this.buttonAppTile(ba, control)
        const state = ba ? this.buttonAppState(ba, control) : this.currentState(id)
        return renderState(state, control.display.w, control.display.h)
    }

    // Put an already-drawn picture on whichever screen a control uses
    async sendCanvas(device, control, id, canvas) {
        const paint = ctx => ctx.drawImage(canvas, 0, 0)
        if (control.kind === 'key') await device.drawKey(Number(id.slice(3)), paint)
        else if (control.kind === 'dial') await device.drawScreen('knob', paint)
        else if (control.kind === 'lcd') { if (!this.apps.lcd) await device.drawScreen('lcd', paint) }
        else if (control.kind === 'knob') {
            const [screen, row] = STRIP_SLOTS[id]
            if (this.apps[screen] && !this.apps[screen].yieldsStrip?.()) return // a microapp has this strip
            await device.drawCanvas({ id: screen, width: 60, height: 90, y: row * 90 }, paint)
        }
    }

    // A device just connected: the boot animation (unless turned off), then
    // everything drawn as it should be
    async startUp() {
        await this.device?.setBrightness(this.profile.brightness ?? 0.8)
        if (this.profile.bootAnimation !== false) await this.playBoot()
        await this.syncAll()
    }

    // The boot animation is the active game's (Elite's cockpit, EVE's
    // capsule), or the plain device start-up with no game
    async playBoot(vehicle) {
        if (this.booting || !this.device) return
        await this.drawQueue.catch(() => {})
        const m = this.modules.get(this.game)
        if (m?.hasBoot && this.modules.enabled(m.id)) await m.playBoot(this, vehicle)
        else await coreBoot(this)
    }

    // Boarding a ship, deploying the SRV, launching a fighter or stepping out
    // on foot plays the boot animation for that vehicle (the module reports
    // it; not at startup, and not for taxis or the menu)
    async boarded(vehicle) {
        if (this.profile.bootAnimation === false || !this.device) return
        await this.playBoot(vehicle)
        await this.syncAll()
    }

    setBootAnimation(on) {
        this.profile.bootAnimation = Boolean(on)
        this.saveProfile()
    }

    // ---- screen alignment calibration ----
    //
    // For decks with a screen above the keys (the Galleon): the screen shows two
    // vertical lines and the outer key columns show a line down their middle.
    // The first dial moves the left line, the second dial the right one, until
    // they continue the key lines; pressing a dial or any key saves. The result
    // (screen pixels over those key columns) sizes and places the screen in the
    // editor picture.

    calibrationSetup() {
        const lcd = this.controls.find(c => c.kind === 'lcd')
        const keys = this.controls.filter(c => c.kind === 'key' && c.at)
        if (!lcd || !keys.length) return null
        const colLeft = Math.min(...keys.map(k => k.at.column)), colRight = Math.max(...keys.map(k => k.at.column))
        const span = Math.max(...keys.map(k => k.at.column + 1)) - colLeft
        return { lcd, keys, colLeft, colRight, span }
    }

    async startCalibration() {
        const setup = this.calibrationSetup()
        if (!setup) throw new Error(`${this.name} has no screen above its keys to calibrate`)
        if (!this.device) throw new Error(`${this.name} isn't connected`)
        const { lcd, colLeft, colRight, span } = setup
        const saved = this.profile.calibration
        // Start from the saved values, or from "the screen spans the key columns exactly"
        const guess = col => Math.round(((col - colLeft + 0.5) / span) * lcd.display.w)
        this.calib = { left: saved?.left ?? guess(colLeft), right: saved?.right ?? guess(colRight), colLeft, colRight }
        this.calibrating = true
        this.emit('calibration', { active: true, ...this.calib })
        await this.drawCalibration(true)
    }

    async calibrationInput(id, trig) {
        const dials = this.controls.filter(c => c.kind === 'knob').map(c => c.id)
        if ((trig === 'cw' || trig === 'ccw') && dials.length) {
            const side = id === dials[0] ? 'left' : id === dials[dials.length - 1] ? 'right' : null
            if (!side) return
            this.calib[side] = Math.max(0, Math.min(this.calibrationSetup().lcd.display.w - 1, this.calib[side] + (trig === 'cw' ? 1 : -1)))
            this.emit('calibration', { active: true, ...this.calib })
            return this.drawCalibration(false)
        }
        if (trig === 'press') return this.finishCalibration(true)
    }

    async finishCalibration(save) {
        if (!this.calibrating) return
        this.calibrating = false
        if (save) {
            this.profile.calibration = { ...this.calib }
            this.saveProfile()
            this.log(`Screen calibrated: left line at ${this.calib.left}px, right at ${this.calib.right}px`)
        }
        this.emit('calibration', { active: false, saved: save, ...(this.profile.calibration ?? {}) })
        this.emit('reload', {})
        await this.syncAll()
    }

    resetCalibration() {
        delete this.profile.calibration
        this.saveProfile()
        this.emit('reload', {})
    }

    async drawCalibration(withKeys) {
        const { lcd, keys, colLeft, colRight } = this.calibrationSetup()
        const device = this.device
        if (!device) return
        const ORANGE = '#ff7700'
        if (withKeys) {
            for (const k of keys) {
                const outer = k.at.column === colLeft || k.at.column === colRight
                await device.drawKey(k.index ?? Number(k.id.slice(3)), (ctx, w, h) => {
                    ctx.fillStyle = '#000'
                    ctx.fillRect(0, 0, w, h)
                    if (!outer) return
                    ctx.fillStyle = ORANGE
                    ctx.fillRect(Math.round(w / 2) - 1, 0, 2, h)
                })
            }
        }
        const { left, right } = this.calib
        await device.drawScreen('lcd', (ctx, w, h) => {
            ctx.fillStyle = '#000'
            ctx.fillRect(0, 0, w, h)
            ctx.fillStyle = ORANGE
            for (const x of [left, right]) ctx.fillRect(x - 1, 0, 2, h)
            ctx.fillStyle = '#ffd9a8'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            const size = Math.max(12, Math.round(h / 16))
            ctx.font = `bold ${size}px "Nimbus Sans Narrow"`
            ctx.fillText('LINE UP THE LINES WITH THE KEY COLUMNS', w / 2, h * 0.3)
            ctx.font = `${Math.round(size * 0.8)}px "JetBrains Mono"`
            ctx.fillText('left dial: left line   right dial: right line', w / 2, h * 0.3 + size * 1.4)
            ctx.fillText('press a dial or any key to save', w / 2, h * 0.3 + size * 2.6)
            ctx.fillText(`${left} px   ${right} px`, w / 2, h * 0.75)
        })
    }

    async syncAll() {
        this.sendWidgets()
        await this.device?.setBrightness(this.profile.brightness ?? 0.8)
        for (const c of this.controls) await this.pushToDevice(c.id)
        await this.runApps()
    }

    // ---- microapps ----

    // Screens a microapp can use: the side strips of Loupedeck-style devices
    // (instead of knob labels) and a Stream Deck's own screen
    surfaces() {
        const out = []
        if (this.info.strips) {
            const h = this.info.screen?.[1] ?? 270
            out.push({ id: 'left', label: 'Left strip', w: 60, h }, { id: 'right', label: 'Right strip', w: 60, h })
        }
        const lcd = this.controls.find(c => c.kind === 'lcd')
        if (lcd) out.push({ id: 'lcd', label: 'Screen', w: lcd.display.w, h: lcd.display.h })
        // A phone or tablet: the cells that aren't buttons (sized by the page)
        if (this.entry.web) out.push({ id: 'lcd', label: 'Screen space', w: this.entry.screenRect?.w || 600, h: this.entry.screenRect?.h || 300 })
        return out
    }

    // Which app each screen shows, for the game showing (each game has its own)
    gameApps(create = false) {
        const all = create ? (this.profile.gameApps ??= {}) : (this.profile.gameApps ?? {})
        return create ? (all[this.game] ??= {}) : (all[this.game] ?? {})
    }

    // Apps that can be picked for the game showing: its own and the core ones
    appChoices() {
        return appList(this.modules.enabled(this.game) ? [this.game] : [])
    }

    // A page can show its own app on a screen (or none), instead of the game's
    pageApps() {
        return this.profile?.pages[this.profile.page]?.apps ?? {}
    }
    appFor(surface) {
        const own = this.pageApps()
        return surface in own ? own[surface] : this.gameApps()[surface]
    }

    startApps() {
        this.apps = {}
        for (const s of this.surfaces()) {
            const id = this.appFor(s.id)
            const module = appModule(id)
            if (!id || (module !== 'core' && !this.modules.enabled(module))) continue
            // Core apps get this device's details (the orientation app), the
            // bars set for this very surface, and a way to read a value
            this.apps[s.id] = createApp(id, this.modules.get(module)?.shared ?? {
                settings: this.settings,
                device: () => ({ name: this.name, web: Boolean(this.entry.web), screen: this.entry.screen ?? null, orientation: this.orientation ?? null }),
                bars: () => this.barsFor(s.id),
                valueOf: what => this.valueOf(what),
                labelOf: what => this.modules.info().values.find(v => v.id === what)?.label ?? '',
            })
        }
    }

    // ---- bars (mods/apps/bars) ----

    // The bars set for a strip, kept per game the way the apps themselves are:
    // fuel and hull belong to Elite, volume and CPU to the desktop, and the
    // same strip can carry both without one overwriting the other.
    barsFor(surface) {
        return this.profile?.bars?.[this.game]?.[surface] ?? []
    }

    async setBars(surface, bars) {
        const all = (this.profile.bars ??= {})
        const forGame = (all[this.game] ??= {})
        const kept = (Array.isArray(bars) ? bars : []).slice(0, MAX_BARS).filter(b => b?.value)
        if (kept.length) forGame[surface] = kept
        else {
            delete forGame[surface]
            if (!Object.keys(forGame).length) delete all[this.game]
            if (!Object.keys(all).length) delete this.profile.bars
        }
        this.saveProfile()
        // The app reads them as it draws, so it only needs a nudge
        await this.runApps()
    }

    async setApp(surface, appId) {
        const before = this.appSig()
        this.gameApps(true)[surface] = appId || null
        this.saveProfile()
        await this.appsMaybeChanged(before)
    }

    // One page's own app on a screen: an app id, 'none' (nothing), or '' (the game's)
    async setPageApp(pageIndex, surface, appId) {
        const pg = this.profile.pages[pageIndex]
        if (!pg) return
        const before = this.appSig()
        if (!appId) { if (pg.apps) delete pg.apps[surface]; if (pg.apps && !Object.keys(pg.apps).length) delete pg.apps }
        else (pg.apps ??= {})[surface] = appId === 'none' ? null : appId
        this.saveProfile()
        await this.pagesChanged()
        await this.appsMaybeChanged(before)
    }

    appSig() { return JSON.stringify(this.surfaces().map(s => this.appFor(s.id) ?? null)) }

    // What the screens show changed (a page switch, or a new pick): restart the
    // apps, and give screens left without one back to what they show otherwise
    async appsMaybeChanged(before) {
        if (this.appSig() === before) return
        this.startApps()
        for (const s of this.surfaces()) {
            if (this.apps[s.id]) continue
            this.emit('appframe', { surface: s.id, image: null })
            if (s.id === 'lcd') this.device?.clearScreen?.()
        }
        await this.syncAll()
    }

    // ---- on-screen alerts ----

    // Flash an alert on the surface chosen for alerts, then put back what was there
    toast(t) {
        if (!this.profile?.alerts || !this.device) return
        this.toasts.push(t)
        if (!this.toasting) this.showToasts()
    }

    async showToasts() {
        this.toasting = true
        const surface = this.profile.alerts
        while (this.toasts.length) {
            const t = this.toasts.shift()
            const s = this.surfaces().find(x => x.id === surface)
            if (!s || !this.device || this.booting || this.calibrating) continue
            const canvas = renderToast(t, s.w, s.h, this.theme())
            this.emit('appframe', { surface, image: canvas.toDataURL(), toast: true })
            await this.drawQueue.catch(() => {})
            await this.device.drawScreen(surface, ctx => ctx.drawImage(canvas, 0, 0)).catch(() => {})
            await sleep(t.level === 'alert' ? 4000 : 2500)
        }
        this.toasting = false
        // Put back whatever the surface showed
        if (this.apps[surface]) await this.drawApp(surface)
        else {
            this.emit('appframe', { surface, image: null })
            for (const c of this.controls) if (surface === 'lcd' ? c.kind === 'lcd' : STRIP_SLOTS[c.id]?.[0] === surface) await this.pushToDevice(c.id)
        }
    }

    setAlerts(surface) {
        this.profile.alerts = surface || null
        this.saveProfile()
        if (surface) this.toast({ text: 'ALERTS ON', sub: 'game events will flash here', level: 'info' })
    }

    scheduleApps() {
        clearTimeout(this.appTimer)
        this.appTimer = setTimeout(() => this.runApps(), 300)
    }

    async runApps() {
        for (const [surface, app] of Object.entries(this.apps)) {
            if (!app) continue
            try {
                await app.update()
            } catch (err) {
                this.log(`${surface} app: ${err.message}`)
            }
            await this.drawApp(surface)
        }
    }

    async drawApp(surface) {
        const app = this.apps[surface], s = this.surfaces().find(x => x.id === surface)
        if (!app || !s || (this.toasting && this.profile.alerts === surface)) return
        // The bars app in knob mode: put the knobs back and leave it alone
        if (app.yieldsStrip?.()) {
            this.emit('appframe', { surface, image: null })
            for (const c of this.controls) if (STRIP_SLOTS[c.id]?.[0] === surface) await this.pushToDevice(c.id)
            return
        }
        const canvas = renderApp(app, s.w, s.h, this.theme())
        this.emit('appframe', { surface, image: canvas.toDataURL() })
        if (!this.device || this.booting || this.calibrating) return
        this.drawQueue = this.drawQueue.then(() => this.device?.drawScreen(surface, ctx => ctx.drawImage(canvas, 0, 0))).catch(err => this.log(`Draw failed for ${surface} app: ${err.message}`))
        return this.drawQueue
    }

    // A tap on a surface with an app shows its next view
    tapApp(surface) {
        const app = this.apps[surface]
        if (!app) return false
        app.tap()
        this.drawApp(surface)
        return true
    }

    // ---- device ----

    // Serial numbers other units have already claimed
    claimedSerials() {
        return new Set(Object.values(this.peers ?? {}).filter(p => p !== this).map(p => p.entry.serial).filter(Boolean))
    }

    async connectLoop() {
        // Phones and tablets connect to the app's web server (web/server.js)
        if (this.entry.web) return this.setDeviceStatus('waiting for the phone or tablet to open its page')
        if (this.entry.virtual) return this.connectVirtual()
        // The newest loop wins: an older one can still be stuck in a start-up
        // on a unit that was unplugged mid-way
        const gen = this.loopGen = (this.loopGen ?? 0) + 1
        // Keeps looking while an on-screen stand-in is open, and takes over from it
        while (!this.stopping && gen === this.loopGen && (!this.device || this.device.standIn)) {
            try {
                const claimed = this.claimedSerials()
                const found = (await listDevices()).find(d => d.model === this.model && (this.entry.serial ? d.serial === this.entry.serial : !claimed.has(d.serial)))
                if (!found) throw new Error(`no ${MODELS[this.model].name}${this.entry.serial ? ` with serial ${this.entry.serial}` : ''} plugged in`)
                const device = await openDevice(this.model, { path: found.path, productId: found.productId, reconnectInterval: false })
                if (gen !== this.loopGen) { device.close(); break }
                // Plugged in while standing in on screen: the window gives way
                if (this.device?.standIn) {
                    const stand = this.device
                    this.device = null
                    stand.close()
                    this.log(`${this.name} plugged in: on-screen stand-in closed`)
                }
                if (!this.entry.serial && found.serial) {
                    this.entry.serial = found.serial
                    this.emit('entry', this.entry)
                }
                this.attach(device)
                this.standInClosed = false
                const info = await Promise.race([device.getInfo(), sleep(2000).then(() => ({}))])
                this.setDeviceStatus('connected')
                this.log(`Connected to ${device.type}${info.version ? ` (firmware ${info.version})` : ''}`)
                await this.startUp()
            } catch (err) {
                if (!this.device?.standIn) this.setDeviceStatus(`not connected: ${err.message}`)
                // Set to show on screen while unplugged (and not closed by hand since)
                if (!this.device && this.entry.standInWhenUnplugged && !this.standInClosed) await this.openStandIn()
                await sleep(RETRY_MS)
            }
        }
    }

    // A unit that isn't plugged in can stand in as an on-screen window for now,
    // with its own profile; plugging it in (or closing the window) ends that
    async openStandIn() {
        if (this.device || this.stopping || !this.openVirtual || this.entry.virtual || this.entry.web) return
        try {
            const device = await this.openVirtual(this)
            device.standIn = true
            this.attach(device)
            this.setDeviceStatus('connected')
            this.log(`${this.name} isn't plugged in: showing it on screen for now`)
            await this.startUp()
        } catch (err) {
            this.log(`Couldn't show ${this.name} on screen: ${err.message}`)
        }
    }

    // Virtual devices open their window once; closing it disconnects
    async connectVirtual() {
        if (this.device || this.stopping || !this.openVirtual) return
        try {
            const device = await this.openVirtual(this)
            this.attach(device)
            this.setDeviceStatus('connected')
            this.log(`Opened ${device.type}`)
            await this.startUp()
        } catch (err) {
            this.setDeviceStatus(`not connected: ${err.message}`)
        }
    }

    // A phone or tablet's page connected (web/server.js); a newer connection
    // replaces an older one
    async connectWeb(device) {
        if (this.stopping) return device.close()
        const old = this.device
        if (old) { this.device = null; old.close() }
        this.attach(device)
        this.setDeviceStatus('connected')
        this.log(`${this.name} connected`)
        await this.startUp()
    }

    setDeviceStatus(s) {
        this.deviceStatus = s
        this.emit('status', this.status())
    }

    attach(device) {
        this.device = device
        device.on('unmapped', what => this.log(`${this.name} sent ${what}, which isn't mapped to a control yet`))
        device.on('down', ({ id }) => { const c = this.mapButton(id); if (!this.wedgesOwnPress(c)) this.beginPress(c) })
        device.on('up', ({ id }) => { const c = this.mapButton(id); if (!this.wedgesOwnPress(c)) this.endPress(c) })
        device.on('rotate', ({ id, delta }) => {
            const trig = delta > 0 ? 'cw' : 'ccw'
            for (let i = 0; i < Math.abs(delta); i++) this.trigger(id, trig)
        })
        device.on('touchstart', ({ changedTouches }) => {
            for (const t of changedTouches) {
                if ((t.target.screen === 'left' || t.target.screen === 'right') && !this.booting) { this.tapApp(t.target.screen); continue }
                // The CT's dial has a round screen of its own: touching it is a
                // press of the dial, like touching a key is a press of the key
                if (t.target.screen === 'knob') {
                    // A wedge app takes the touch where it landed; with no app
                    // (or one that doesn't want it) it's a press of the dial
                    const control = this.controls.find(c => c.kind === 'dial')
                    if (control && this.dialApp()?.tap && this.startDialTouch(t.x, t.y)) {
                        this.touchKeys.set(t.id, 'dial')
                        continue
                    }
                    this.touchKeys.set(t.id, 'knobCT')
                    this.beginPress('knobCT')
                    continue
                }
                // The Razer X reports its key presses as touches without a screen
                if ((t.target.screen && t.target.screen !== 'center') || t.target.key === undefined) continue
                const id = `key${t.target.key}`
                this.touchKeys.set(t.id, id)
                this.beginPress(id)
            }
        })
        device.on('touchend', ({ changedTouches }) => {
            for (const t of changedTouches) {
                const id = this.touchKeys.get(t.id)
                if (!id) continue
                this.touchKeys.delete(t.id)
                if (id === 'dial') { this.endDialTouch(); continue }
                this.endPress(id)
            }
        })
        device.on('disconnect', err => {
            if (this.device !== device) return
            this.device = null
            this.touchKeys.clear()
            this.pressCount = {}
            this.clearHolds()
            if (this.stopping) return
            if (this.entry.web) {
                this.setDeviceStatus('phone or tablet disconnected')
                return
            }
            if (this.entry.virtual) {
                this.setDeviceStatus('window closed')
                return
            }
            // The stand-in window was closed: back to looking for the real one
            if (device.standIn) {
                this.standInClosed = true // not reopened by itself until the unit has been back
                this.setDeviceStatus('not connected (on-screen stand-in closed)')
                this.connectLoop()
                return
            }
            this.setDeviceStatus('disconnected, retrying')
            this.log(`Device disconnected${err ? `: ${err.message}` : ''}`)
            setTimeout(() => this.connectLoop(), RETRY_MS)
        })
    }

    // You can't press the dial in without touching its face, so with a wedge
    // app on the screen the two would both fire — the wedge's hold and the
    // dial's own. The wedges take pressing entirely; turning is still the
    // dial's own.
    wedgesOwnPress(id) {
        return id === 'knobCT' && Boolean(this.dialApp()?.tap)
    }

    // A control can be pressed two ways at once: the CT's dial has both a
    // button under it and a touch screen on top, and one poke of a finger can
    // report both. Counting them keeps that one press and one release.
    beginPress(id) {
        this.pressCount ??= {}
        this.pressCount[id] = (this.pressCount[id] ?? 0) + 1
        if (this.pressCount[id] === 1) this.trigger(id, 'press')
    }

    endPress(id) {
        if (!this.pressCount?.[id]) return
        this.pressCount[id]--
        if (this.pressCount[id] === 0) this.trigger(id, 'release')
    }

    mapButton(id) {
        return typeof id === 'number' ? `btn${id}` : id
    }

    // ---- actions ----

    async trigger(id, trig) {
        if (!this.controlIds.has(id)) return
        // Any input during the boot animation skips it, and does nothing else
        if (this.booting) { this.bootSkip = true; return }
        if (this.calibrating) return this.calibrationInput(id, trig)
        // A press on a screen running a microapp goes to the app
        if (id === 'lcd' && trig === 'press' && this.tapApp('lcd')) return
        // A key that's part of a button app (the keyboard) belongs to the app
        const ba = isPaged(id) && this.buttonAppKey(id)
        if (ba) {
            this.emit('input', { id, trigger: trig, ignored: false })
            const def = buttonAppDef(ba.record.type)
            // An app with its own hold (the Program key) acts on the tap, so
            // that holding it can mean something else; the rest act on the way
            // down, where a keyboard wants to be
            if (def?.holdMs) {
                if (trig === 'press') return this.startAppHold(id, ba, def)
                if (trig !== 'release') return
                if (this.endHold(id)) return
            } else if (trig !== 'press') return
            const r = ba.app.press(ba.index)
            if (r.send) { const err = await this.keyboard.send({ keys: r.send, mode: 'tap', hold: 30 }); if (err) this.log(`Keyboard app: ${err}`) }
            if (r.action) await this.runSequence(id, [r.action], `${buttonAppDef(ba.record.type)?.title ?? 'Button app'}`)
            // Actions set on the app in the editor (a stat app opening a system monitor…)
            const own = buttonAppDef(ba.record.type)?.touchActions ? (ba.record.actions?.press ?? []) : []
            if (own.length) await this.runSequence(id, own, `${ba.record.title ?? ba.record.type}`)
            if (r.redraw) for (const k of ba.record.keys) this.pushToDevice(k)
            if (r.redraw) this.pagesChanged()
            return
        }
        const state = this.currentState(id)
        if (trig === 'press') this.startHold(id, state)
        // The hold already ran: the release it replaces does nothing
        if (trig === 'release' && this.endHold(id)) return this.emit('input', { id, trigger: trig, ignored: true })
        const ignored = this.suppressTurn(id, trig, state)
        this.emit('input', { id, trigger: trig, ignored })
        if (ignored) return
        const actions = state.actions?.[trig] ?? []
        await this.runSequence(id, actions, `${this.control(id)?.label ?? id} ${trig}`)
    }

    // ---- long press ----
    //
    // Held past its threshold, a control runs its "hold" actions instead of its
    // "release" ones, so a tap and a long press can do different things (start a
    // program with a tap, kill it by holding). The actions are taken at press
    // time, so changing page or state while it's held can't redirect them.
    startHold(id, state) {
        const actions = state.actions?.hold ?? []
        if (!actions.length) return
        const ms = Math.max(200, Number(state.hold?.ms) || HOLD_MS)
        // Taken at press time along with the actions, so that changing state
        // from inside the hold can't change what its own release does
        const alsoRelease = Boolean(state.hold?.alsoRelease)
        this.holdTimers ??= {}
        clearTimeout(this.holdTimers[id]?.timer)
        this.holdTimers[id] = { alsoRelease, timer: setTimeout(() => {
            delete this.holdTimers[id]
            this.stopHoldRing(id)
            ;(this.holdFired ??= new Map()).set(id, alsoRelease)
            this.emit('input', { id, trigger: 'hold', ignored: false })
            this.runSequence(id, actions, `${this.control(id)?.label ?? id} hold`).catch(err => this.log(`Hold failed for ${id}: ${err.message}`))
        }, ms) }
        this.startHoldRing(id, state, ms)
    }

    // A button app key being held: its app's hold() runs at the app's own
    // threshold, and the tap that would have followed is dropped
    startAppHold(id, ba, def) {
        const ms = Math.max(200, Number(def.holdMs) || HOLD_MS)
        this.holdTimers ??= {}
        clearTimeout(this.holdTimers[id]?.timer)
        this.holdTimers[id] = { alsoRelease: false, timer: setTimeout(async () => {
            delete this.holdTimers[id]
            this.stopHoldRing(id)
            ;(this.holdFired ??= new Map()).set(id, false)
            this.emit('input', { id, trigger: 'hold', ignored: false })
            const r = ba.app.hold?.(ba.index) ?? {}
            if (r.action) await this.runSequence(id, [r.action], `${ba.record.title ?? ba.record.type} hold`).catch(err => this.log(err.message))
            if (r.redraw) for (const k of ba.record.keys) this.pushToDevice(k)
        }, ms) }
        this.startHoldRing(id, { hold: {} }, ms)
    }

    // While a control is held, its screen shows a ring filling clockwise from
    // the top, closing just as the hold fires. Only where there's a screen to
    // draw on, and off if the state says so.
    startHoldRing(id, state, ms) {
        const control = this.control(id)
        if (!this.device || !control.display || state.hold?.ring === false) return
        const { w, h } = control.display
        const theme = this.theme()
        const started = Date.now()
        let base = null, busy = false
        const frame = async () => {
            const device = this.device
            // Skip a frame rather than pile up on a device that's still drawing
            if (!device || busy) return
            base ??= await this.renderControl(id)
            if (!base) return
            const canvas = createCanvas(w, h)
            const ctx = canvas.getContext('2d')
            ctx.drawImage(base, 0, 0)
            drawHoldRing(ctx, w, h, (Date.now() - started) / ms, theme)
            busy = true
            this.drawQueue = this.drawQueue.then(() => this.sendCanvas(device, control, id, canvas)).catch(() => {}).finally(() => { busy = false })
        }
        this.holdRings ??= {}
        this.holdRings[id] = setInterval(frame, RING_MS)
        frame()
    }

    // Take the ring down and put the control's own picture back
    stopHoldRing(id) {
        if (!this.holdRings?.[id]) return
        clearInterval(this.holdRings[id])
        delete this.holdRings[id]
        this.pushToDevice(id)
    }

    // Ends the press. True when the release that follows should be skipped:
    // a hold ran, and the state didn't ask for both. A control that holds a key
    // down on press needs the release (its key up), hence the choice.
    endHold(id) {
        this.stopHoldRing(id)
        clearTimeout(this.holdTimers?.[id]?.timer)
        if (this.holdTimers) delete this.holdTimers[id]
        if (!this.holdFired?.has(id)) return false
        const alsoRelease = this.holdFired.get(id)
        this.holdFired.delete(id)
        return !alsoRelease
    }

    // Nothing may still be counting down once the device is gone, or the hold
    // would fire at a control nobody is touching any more
    clearHolds() {
        for (const held of Object.values(this.holdTimers ?? {})) clearTimeout(held.timer)
        for (const ring of Object.values(this.holdRings ?? {})) clearInterval(ring)
        this.holdTimers = {}
        this.holdRings = {}
        this.holdFired?.clear()
    }

    // Run actions in order; a failing action is logged and the rest still
    // run, but a Stop action ends the whole sequence (including outer ones)
    async runList(id, list, label) {
        for (const action of list) {
            try {
                await this.runAction(id, action)
            } catch (err) {
                if (err === STOP) throw err
                this.log(`${label}: ${err.message}`)
            }
        }
    }

    async runSequence(id, list, label) {
        try {
            await this.runList(id, list, label)
        } catch (err) {
            if (err !== STOP) throw err
            this.log(`${label}: stopped`)
        }
    }

    // "Once per twist": a turn fires on its first tick, then further ticks in
    // the same direction are ignored until the knob rests for `gap` ms
    suppressTurn(id, trig, state) {
        if (trig !== 'cw' && trig !== 'ccw') return false
        this.lastTick ??= {}
        const key = `${id}:${trig}`
        const now = Date.now()
        const last = this.lastTick[key]
        this.lastTick[key] = now
        const once = state.once?.[trig]
        return Boolean(once?.on && last && now - last < (Number(once.gap) || 300))
    }

    async runAction(id, a) {
        switch (a.type) {
        case 'key': {
            const err = await this.keyboard.send({ keys: a.keys, mode: a.mode, hold: Number(a.hold) || 60 })
            if (err) throw new Error(`key "${a.keys}": ${err}`)
            break
        }
        case 'command':
            if (!a.command?.trim()) return
            spawn('sh', ['-c', a.command], { detached: true, stdio: 'ignore' }).on('error', e => this.log(`Command failed: ${e.message}`)).unref()
            break
        case 'page': {
            // a.device picks another device to switch (default: this one)
            const target = a.device && a.device !== this.model ? this.peers?.[a.device] : this
            if (!target?.profile) throw new Error(`no device ${a.device}`)
            const { pages, page } = target.profile
            if (a.op === 'next') await target.stepPage(1)
            else if (a.op === 'prev') await target.stepPage(-1)
            else {
                // Pages are picked by id so reordering or deleting pages doesn't retarget it
                const byId = a.pageId ? pages.findIndex(p => p.id === a.pageId) : -1
                if (a.pageId && byId < 0) throw new Error(`page no longer exists on ${target.name}`)
                await target.setPage(byId >= 0 ? byId : Math.min(Number(a.index) || 0, pages.length - 1))
            }
            break
        }
        case 'state': {
            if (!a.target && !id) throw new Error('pick which control to change')
            const c = this.data(a.target || id)
            if (!c) throw new Error(`no control ${a.target}`)
            const target = a.target || id
            if (a.op === 'next') await this.setCurrent(target, c.current + 1)
            else if (a.op === 'prev') await this.setCurrent(target, c.current - 1)
            else await this.setCurrent(target, Number(a.index) || 0)
            break
        }
        case 'if': {
            const b = this.modules.enabledModules().flatMap(m => m.bindings).find(x => x.id === a.state)
            if (!b) throw new Error(`unknown game state ${a.state} (is its game module off?)`)
            const now = this.modules.bindingState(a.state)
            if (now === null) throw new Error(`can't check ${b.label}: no game status`)
            if (now === Number(a.value)) await this.runList(id, a.actions ?? [], `If ${b.label} is ${b.states[a.value]}`)
            break
        }
        case 'brightness': {
            // Set, raise or lower the brightness of this device, another, all
            // of them, or the Galleon keyboard's backlight ('kbd')
            const step = (Number(a.value) || 0) / 100
            const level = now => a.op === 'up' ? now + step : a.op === 'down' ? now - step : step
            if (a.device === 'kbd' || a.device === '*') {
                const on = this.backlight && this.feature('keyboardBacklight')
                if (on && await this.backlight.available()) await this.backlight.set(level(await this.backlight.get()))
                else if (a.device === 'kbd') throw new Error(on ? 'Galleon keyboard backlight not reachable (plugged in? 72-galleon-backlight.rules installed?)' : 'Galleon keyboard backlight is switched off (Settings)')
                if (a.device === 'kbd') break
            }
            const targets = a.device === '*' ? Object.values(this.peers ?? { [this.id]: this }) : [a.device && a.device !== this.id ? this.peers?.[a.device] : this]
            if (!targets[0]) throw new Error(`no device ${a.device}`)
            for (const t of targets) {
                if (!t.profile) continue
                const now = t.profile.brightness ?? 0.8
                await t.setBrightness(level(now))
            }
            break
        }
        case 'app': {
            // Put an app on a screen (this device or another): a chosen one,
            // the next in the list, or none
            const target = a.device && a.device !== this.id ? this.peers?.[a.device] : this
            if (!target) throw new Error(`no device ${a.device}`)
            const surface = a.surface || target.surfaces()[0]?.id
            if (!surface) throw new Error(`${target.name} has no screen for apps`)
            let app = a.app || null
            if (app === 'next') {
                const ids = target.appChoices().map(x => x.id), cur = target.gameApps()[surface]
                app = ids[(ids.indexOf(cur) + 1) % ids.length]
            }
            await target.setApp(surface, app)
            break
        }
        case 'ifvalue':
            if (compareValue(this.valueOf(a.what), a.op, a.value)) await this.runList(id, a.actions ?? [], `If ${a.what}`)
            break
        case 'vibrate': {
            // Only the Loupedeck-protocol devices have a motor; phones and
            // tablets buzz through the browser. Everything else no-ops.
            if (!this.device) throw new Error(`${this.name} isn't connected`)
            await this.device.vibrate?.(HAPTIC[a.pattern] ?? HAPTIC.SHORT)
            break
        }
        case 'stop':
            throw STOP
        case 'delay':
            await sleep(Number(a.ms) || 0)
            break
        default: {
            // A game's own action belongs to its module. The type is the
            // module's to name, so the message asks the modules rather than
            // this knowing any game by name.
            const m = this.modules.actionModule(a.type)
            if (!m) throw new Error(this.modules.actionLabel(a.type)
                ? `the ${this.modules.actionLabel(a.type)} module is off`
                : `unknown action type ${a.type}`)
            await m.runAction(this, a)
        }
        }
    }
}
