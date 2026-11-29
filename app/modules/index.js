// Game modules: each game's integration is a mod of its own (mods/games/<id>) and a
// module that can be switched on or off. The manager starts the enabled ones,
// works out which game is active (the one running, or the one picked in the
// header), and answers the core's questions by asking the module that owns
// the thing in question (a lamp binding, a value, an action type).
//
// "none" is the active game when nothing is running: pages made for no game.
import { EventEmitter } from 'node:events'
import { readdir, readFile } from 'node:fs/promises'
import { coreValues } from '../values.js'

// Games register themselves as their mod loads (mods/games/<id>/index.js).
// Nothing is imported here by name: a game is present because its directory
// is there and switched on, and absent in every way when it isn't.
export const MODULE_CLASSES = []
export function registerGame(ModuleClass) {
    if (!MODULE_CLASSES.includes(ModuleClass)) MODULE_CLASSES.push(ModuleClass)
}
const DETECT_MS = 5000

// Command lines of running processes, for spotting games (Proton included)
async function processes() {
    const out = []
    for (const pid of (await readdir('/proc').catch(() => [])).filter(p => /^\d+$/.test(p))) {
        // Only the program and its first argument (wine/proton launchers), so a
        // shell or grep that merely mentions a game's exe doesn't count
        try { out.push((await readFile(`/proc/${pid}/cmdline`, 'latin1')).split('\0').slice(0, 2).join(' ')) } catch {}
    }
    return out
}

export class Modules extends EventEmitter {
    active = 'none'

    // `services` is what a module can only get from the app around it: opening
    // a URL in the browser, and telling the editor something happened. Passed
    // through to every module so a game mod needs nothing named after it in
    // the base app.
    constructor({ settings, log, ...services }) {
        super()
        this.settings = settings
        this.log = log
        this.services = services
        // Built in start(), by which time the mods have registered themselves
        this.all = {}
        this.running = new Set()
        this.started = new Set()
    }

    list() { return Object.values(this.all) }
    enabled(id) { return (this.settings.get('modules') ?? {})[id] !== false }
    enabledModules() { return this.list().filter(m => this.enabled(m.id)) }
    get(id) { return this.all[id] }

    async start() {
        const { settings, log } = this
        this.all = Object.fromEntries(MODULE_CLASSES.map(M => {
            const m = new M({ settings, log, ...this.services })
            // Anything a module emits reaches the editor as a mod event
            m.on?.('notify', (event, data) => this.services.notify?.(m.id, event, data))
            return [m.id, m]
        }))
        for (const m of this.enabledModules()) await this.startModule(m)
        await this.detect()
        this.timer = setInterval(() => this.detect(), DETECT_MS)
    }

    stop() {
        clearInterval(this.timer)
        for (const id of this.started) this.all[id].stop()
    }

    async startModule(m) {
        if (this.started.has(m.id)) return
        this.started.add(m.id)
        try { await m.start() } catch (err) { this.log(`${m.name}: ${err.message}`) }
    }

    async setEnabled(id, on) {
        const m = this.all[id]
        if (!m) return
        await this.settings.set('modules', { ...(this.settings.get('modules') ?? {}), [id]: Boolean(on) })
        // The game picked at the top can't be one that's off
        if (!on && this.choice() === id) await this.settings.set('activeGame', 'auto')
        if (on) await this.startModule(m)
        else if (this.started.has(id)) { m.stop(); this.started.delete(id) }
        this.emit('changed')
        await this.detect()
    }

    // "auto" follows the running game; otherwise the game picked in the header
    choice() { return this.settings.get('activeGame') ?? 'auto' }
    async setChoice(choice) {
        await this.settings.set('activeGame', choice)
        await this.detect()
    }

    async detect() {
        const cmdlines = await processes()
        this.running = new Set(this.enabledModules().filter(m => cmdlines.some(c => m.process.test(c))).map(m => m.id))
        const choice = this.choice()
        let active = choice === 'auto' ? ([...this.running][0] ?? 'none') : choice
        if (active !== 'none' && !this.enabled(active)) active = 'none'
        if (active !== this.active) {
            this.active = active
            this.emit('active', active)
        }
        this.emit('detected')
    }

    // ---- questions the core asks ----

    owner(test) { return this.enabledModules().find(test) }
    bindingState(id) { return this.owner(m => m.hasBinding(id))?.bindingState(id) ?? null }
    // The desktop's own values answer first: they're there whatever is running,
    // and a game module has no business naming one of them
    valueOf(id) {
        if (coreValues.hasValue(id)) return coreValues.valueOf(id)
        return this.owner(m => m.hasValue(id))?.valueOf(id) ?? null
    }
    actionModule(type) { return this.owner(m => m.actionTypes[type]) }
    // What an action type is called, whether or not its module is on, so a
    // message about a switched-off game can still name it
    // The settings panels the enabled modules ask for, as plain data the
    // editor renders without knowing what game any of it belongs to.
    // A module returns [{ title, hint, fields: [...] }]; see settingsPanel()
    // in a game mod for the field types.
    settingsPanels() {
        return this.enabledModules().flatMap(m => {
            let panels = []
            try { panels = m.settingsPanel?.() ?? [] } catch (err) { this.log?.(`${m.id} settings: ${err.message}`) }
            return panels.map(panel => ({ ...panel, module: m.id, moduleName: m.name }))
        })
    }

    // One way in for everything a mod's own editor panel asks of it, so the
    // base app needs no channel named after a game. Only a method the module
    // itself declares in `callable` can be reached.
    async call(moduleId, method, args = []) {
        const m = this.get(moduleId)
        if (!m || !this.enabled(moduleId)) return null
        if (!Array.isArray(m.callable) || !m.callable.includes(method)) {
            throw new Error(`${moduleId} has no callable ${method}`)
        }
        return m[method](...args)
    }

    actionLabel(type) { return this.list().find(m => m.actionTypes[type])?.actionTypes[type] ?? null }
    activeModule() { return this.active === 'none' ? null : this.all[this.active] }

    // What the editor needs to know, for the enabled modules
    info() {
        const on = this.enabledModules()
        return {
            active: this.active,
            choice: this.choice(),
            modules: this.list().map(m => ({ id: m.id, name: m.name, enabled: this.enabled(m.id), running: this.running.has(m.id), triggerAbout: m.triggerAbout ?? '' })),
            contexts: Object.fromEntries(on.map(m => [m.id, m.contextList])),
            triggers: on.flatMap(m => m.triggerCatalogue().map(t => ({ ...t, module: m.id }))),
            bindings: on.flatMap(m => m.bindings.map(b => ({ ...b, module: m.id }))),
            values: [
                ...coreValues.values.map(v => ({ ...v, module: coreValues.id, group: coreValues.name })),
                ...on.flatMap(m => m.values.map(v => ({ ...v, module: m.id, group: m.name }))),
            ],
            actionTypes: Object.assign({}, ...on.map(m => m.actionTypes)),
            actionModules: Object.fromEntries(on.flatMap(m => Object.keys(m.actionTypes).map(t => [t, m.id]))),
        }
    }
}
