// KWrite as a "game".
//
// It isn't one, which is the point: this mod exists to show that everything a
// game brings can be brought by a directory the base app has never heard of.
// Nothing outside app/mods names it. It is written only against the interface
// in modules/index.js, the same one Elite and EVE use:
//
//   events   'contexts' ids   where you are, for auto pages
//            'triggers' {...} for the rules
//            'state'          something changed, redraw lamps and apps
//   catalogs contextList, triggerCatalogue(), bindings, values, actionTypes
//   queries  bindingState(id), valueOf(id), runAction(controller, action)
//
// What it can actually know about KWrite is what any program can know from
// outside: whether it's running, how many windows it has, and how long it has
// been up. That's enough to drive pages, lamps, bars and triggers.
import { EventEmitter } from 'node:events'
import { readdir, readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { registerGame } from '../../../modules/index.js'
import { registerTheme } from '../../../themes.js'
import { registerBootTheme } from '../../../boot.js'

const POLL_MS = 2000

// Where you are, for auto pages: a page can follow each of these
const CONTEXTS = [
    { id: 'kwrite.running', label: 'KWrite is open' },
    { id: 'kwrite.many', label: 'More than one window' },
    { id: 'kwrite.closed', label: 'KWrite is closed' },
]

// What the rules can fire on
const TRIGGERS = [
    { id: 'kwrite.opened', label: 'KWrite opened', group: 'KWrite' },
    { id: 'kwrite.closed', label: 'KWrite closed', group: 'KWrite' },
    { id: 'kwrite.window', label: 'A window opened or closed', group: 'KWrite' },
]

// Lamps: a round button can light with one of these
const BINDINGS = [
    { id: 'kwrite.open', label: 'KWrite open', states: ['Closed', 'Open'], color: '#6fb3ff' },
]

// Numbers, for bars and the "If value" action
const VALUES = [
    { id: 'kwriteWindows', label: 'KWrite windows', min: 0, max: 8 },
    { id: 'kwriteUp', label: 'KWrite running (0/100)', min: 0, max: 100 },
    { id: 'kwriteMinutes', label: 'KWrite open (minutes)', min: 0, max: 120 },
]

const isPid = name => /^\d+$/.test(name)

export class KWriteModule extends EventEmitter {
    id = 'kwrite'
    name = 'KWrite'
    // How the app spots it running, the same way it spots a game
    process = /\bkwrite\b/
    contextList = CONTEXTS.map(({ id, label }) => ({ id, label }))
    bindings = BINDINGS.map(b => ({ ...b, module: 'kwrite' }))
    values = VALUES
    actionTypes = { kwrite: 'KWrite' }
    triggerAbout = 'Covers KWrite opening and closing, and its windows coming and going.'

    windows = 0
    since = null

    constructor({ settings, log }) {
        super()
        this.settings = settings
        this.log = log
    }

    // ---- the manager starts and stops it ----

    async start() {
        this.timer = setInterval(() => this.poll(), POLL_MS)
        await this.poll(true)
    }

    stop() {
        clearInterval(this.timer)
        this.timer = null
    }

    // ---- what it can find out ----

    // KWrite's processes, by reading /proc. Only the program itself counts,
    // not its arguments: the app's own game detection looks at the first
    // argument too, because a Proton launcher is the thing that names the
    // game, but a native editor opening a file called kwrite-notes.txt is
    // not another KWrite.
    async count() {
        let n = 0
        for (const pid of (await readdir('/proc').catch(() => [])).filter(isPid)) {
            try {
                const argv0 = (await readFile(`/proc/${pid}/cmdline`, 'latin1')).split('\0')[0] ?? ''
                if (/^kwrite$/.test(argv0.split('/').pop() ?? '')) n++
            } catch {}
        }
        return n
    }

    async poll(initial = false) {
        const before = this.windows
        this.windows = await this.count()
        if (this.windows && !this.since) this.since = Date.now()
        if (!this.windows) this.since = null
        if (this.windows === before && !initial) return

        // Triggers: what just happened
        const fired = []
        if (!initial) {
            if (before === 0 && this.windows > 0) fired.push('kwrite.opened')
            if (before > 0 && this.windows === 0) fired.push('kwrite.closed')
            fired.push('kwrite.window')
        }
        if (fired.length) this.emit('triggers', { ids: fired, initial: false, data: { windows: this.windows } })
        this.emit('contexts', this.contexts)
        this.emit('state')
    }

    // Where you are now, for auto pages
    get contexts() {
        if (!this.windows) return ['kwrite.closed']
        return this.windows > 1 ? ['kwrite.running', 'kwrite.many'] : ['kwrite.running']
    }

    // ---- what the app asks it ----

    triggerCatalogue() { return TRIGGERS }

    hasBinding(id) { return BINDINGS.some(b => b.id === id) }
    bindingState(id) { return id === 'kwrite.open' ? (this.windows ? 1 : 0) : null }

    hasValue(id) { return VALUES.some(v => v.id === id) }
    valueOf(id) {
        switch (id) {
        case 'kwriteWindows': return this.windows
        case 'kwriteUp': return this.windows ? 100 : 0
        case 'kwriteMinutes': return this.since ? (Date.now() - this.since) / 60000 : 0
        }
        return null
    }

    // The "KWrite" action a key can run: open the editor, or a file from the
    // folder set in its settings panel
    async runAction(controller, action) {
        const file = String(action.file ?? '').trim()
        const dir = this.settings.get('kwrite')?.dir
        const args = file ? [dir ? `${dir.replace(/\/$/, '')}/${file}` : file] : []
        execFile('kwrite', args, () => {})
    }

    // ---- its own settings panel, rendered by the editor as data ----

    callable = ['info', 'apply']

    settingsPanel() {
        return [{
            title: 'KWrite',
            hint: 'An example mod. The folder below is where the KWrite action looks for a file it was given a bare name for.',
            read: 'info',
            fields: [{ key: 'dir', type: 'text', label: 'Documents folder', placeholder: 'e.g. ~/Documents', call: 'apply' }],
        }]
    }

    info() {
        return { dir: this.settings.get('kwrite')?.dir ?? '', windows: this.windows }
    }

    async apply({ dir } = {}) {
        await this.settings.set('kwrite', { ...(this.settings.get('kwrite') ?? {}), dir: dir || null })
        return this.info()
    }
}

registerGame(KWriteModule)

// Its own colours, for the strips, the keys and the alerts
registerTheme('kwrite', { main: '#6fb3ff', dim: '#1b2d42', hot: '#eaf4ff', bg: '#05080c', accent: '#ffd479', glow: [110, 180, 255], shape: 'square' })
registerBootTheme('kwrite', { main: '#6fb3ff', dim: '#1b2d42', hot: '#ffffff', bg: '#05080c', accent: '#ffd479', glow: [110, 180, 255], shape: 'square' })
