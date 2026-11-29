// The Elite Dangerous module: everything that knows about Elite. The core app
// talks to it only through this interface (see modules/index.js):
//   events   'triggers' { ids, initial, data }  for game triggers
//            'contexts' ids                     where the player is (auto pages)
//            'state'                            game state changed (lamps, apps)
//            'apps'                             app data changed
//            'toast' { text, sub, level }       an on-screen alert
//            'boarding' vehicle                 got into ship / SRV / fighter / on foot
//   catalogs contextList, triggerCatalogue(), bindings, values, actionTypes
//   queries  bindingState(id), valueOf(id), runAction(controller, action)
//   extras   playBoot(controller, vehicle), shared (for its apps), keybinds()
import { EventEmitter } from 'node:events'
import { EliteStatus, CONTEXTS } from './elite-status.js'
import { triggerCatalogue } from './elite-events.js'
import { ELITE_BINDINGS, BINDING_BY_ID, bindingState } from './elite-bindings.js'
import { getEliteBindings, journalDir, setJournalOverride } from './elite.js'
import { existsSync } from 'node:fs'
import { GameState } from './game-state.js'
import { JOURNAL_FIELDS } from './journal-fields.js'
import { MarketData } from './market.js'
import { Uploaders } from './uploaders.js'
import { toastFor, FLAG_TOASTS } from './alerts.js'
import { playBoot } from './boot.js'
import { registerGame } from '../../../modules/index.js'
import { registerTheme } from '../../../themes.js'
import { registerBootTheme } from '../../../boot.js'


// Shields are a Flags bit, not a strength: the game reports only up or down,
// so this is 100 or 0 -- a bar of it reads full or empty, never part way.
const VALUES = [['fuel', 'Fuel %'], ['fuelTons', 'Fuel (t)'], ['hull', 'Hull %'], ['shields', 'Shields (up/down)'], ['cargo', 'Cargo %'], ['cargoTons', 'Cargo (t)'], ['jumps', 'Jumps left'], ['credits', 'Credits'], ['missions', 'Active missions'], ['system', 'System'], ['station', 'Station'], ['legal', 'Legal state']]
const TEXT_VALUES = ['system', 'station', 'legal']

export class EliteModule extends EventEmitter {
    id = 'elite'
    name = 'Elite Dangerous'
    process = /EliteDangerous64\.exe/
    contextList = CONTEXTS.map(({ id, label }) => ({ id, label }))
    bindings = ELITE_BINDINGS.map(b => ({ ...b, module: 'elite' }))
    values = VALUES.map(([id, label]) => ({ id, label, text: TEXT_VALUES.includes(id) }))
    actionTypes = { elite: 'Elite Dangerous' }
    hasBoot = true
    // Shown in the rules panel under its trigger list
    triggerAbout = 'Covers every Status.json flag, screen and legal state, the auto-page situations and every Player Journal event.'

    constructor({ settings, log }) {
        super()
        // A folder set in Settings before anything reads the journal
        setJournalOverride(settings.get('elite')?.journalDir)
        this.settings = settings
        this.log = log
        this.status = new EliteStatus()
        this.game = new GameState(this.status)
        this.market = new MarketData(this.status)
        this.shared = { market: this.market, game: this.game, settings, status: this.status }
        this.status.on('triggers', t => {
            this.emit('triggers', t)
            if (!t.initial) for (const id of t.ids) if (FLAG_TOASTS[id]) this.emit('toast', FLAG_TOASTS[id])
        })
        this.status.on('status', () => this.emit('state'))
        this.status.on('contexts', contexts => {
            this.emit('contexts', contexts)
            // Boarding a vehicle (not at startup, taxis or the menu)
            const vehicle = ['srv', 'fighter', 'foot', 'ship'].find(v => contexts.includes(v)) ?? null
            const before = this.vehicle
            this.vehicle = vehicle
            if (before !== undefined && vehicle && vehicle !== before) this.emit('boarding', vehicle)
        })
        this.game.on('update', () => { this.emit('state'); this.emit('apps') })
        this.game.on('event', e => { const t = toastFor(e, this.game); if (t) this.emit('toast', t) })
        this.market.on('update', () => this.emit('apps'))
        this.market.on('error', msg => log(msg))
    }

    async start() {
        this.status.start()
        this.market.start()
        await this.game.start()
        this.uploaders = new Uploaders({ game: this.game, settings: this.settings, log: this.log })
    }

    stop() {
        this.status.stop()
        this.market.stop()
        this.game.stop()
        this.uploaders?.stop()
    }

    get contexts() { return this.status.contexts }
    triggerCatalogue() { return triggerCatalogue() }
    keybinds() { return getEliteBindings() }
    uploadStatus() { return this.uploaders?.status ?? {} }
    materials() { return Object.values(this.game.materials).sort((a, b) => a.label.localeCompare(b.label)) }

    hasBinding(id) { return Boolean(BINDING_BY_ID[id]) }
    bindingState(id) { return bindingState(id, this.status.status, this.game) }

    // What its editor panel may ask of it
    callable = ['keybinds', 'shareInfo', 'applyShare', 'materials', 'triggerFields', 'eliteInfo', 'setJournalDir']

    // Its panel as data. 'group' is a service: a switch, its own fields and a
    // line saying when it last sent anything.
    // Where the game writes its journal. Found by itself on the usual Steam
    // layouts; set here when it's somewhere else, which is what a move
    // between distributions does.
    eliteInfo() {
        const dir = journalDir()
        return { journalDir: this.settings.get('elite')?.journalDir ?? '', found: existsSync(dir), using: dir }
    }

    async setJournalDir({ journalDir: dir } = {}) {
        await this.settings.set('elite', { ...(this.settings.get('elite') ?? {}), journalDir: dir || null })
        setJournalOverride(dir)
        return this.eliteInfo()
    }

    settingsPanel() {
        const info = this.eliteInfo()
        return [{
            title: 'Elite Dangerous: game folder',
            hint: info.found
                ? `Reading the game's journal from ${info.using}`
                : `Nothing found at ${info.using}. Set the folder holding Status.json and the Journal logs \u2014 under the Steam Proton prefix, Saved Games/Frontier Developments/Elite Dangerous.`,
            read: 'eliteInfo',
            fields: [{ key: 'journalDir', type: 'text', label: 'Game folder', placeholder: 'found automatically', call: 'setJournalDir' }],
        }, {
            title: 'Elite Dangerous: data sharing',
            hint: 'Off until you switch them on. These send your game data to outside services, as EDDI does.',
            read: 'shareInfo',
            fields: [
                { type: 'group', key: 'eddn', label: 'EDDN (Elite Dangerous Data Network)', call: 'applyShare',
                  hint: 'Shares system, body and market data you see. No account; feeds Inara, EDSM, Spansh and Ardent (which the Market app uses).', fields: [] },
                { type: 'group', key: 'edsm', label: 'EDSM flight log', call: 'applyShare',
                  hint: 'Uploads your journal to edsm.net. API key from EDSM → Settings → API key.',
                  fields: [{ key: 'commander', type: 'text', label: 'Commander', placeholder: 'defaults to your commander name' }, { key: 'apiKey', type: 'password', label: 'API key' }] },
                { type: 'group', key: 'inara', label: 'Inara commander profile', call: 'applyShare',
                  hint: 'Sends travel, ship and credits to inara.cz once a minute. Personal API key from Inara → Settings → Inara API.',
                  fields: [{ key: 'commander', type: 'text', label: 'Commander', placeholder: 'defaults to your commander name' }, { key: 'apiKey', type: 'password', label: 'API key' }] },
            ],
        }]
    }

    // Current values for the panel above, status lines included
    // The extra fields a journal trigger can be matched on, for the rules
    // editor. It asks whichever game is showing; this is Elite's answer.
    triggerFields(trigger) { return JOURNAL_FIELDS[String(trigger ?? '').slice(8)] ?? [] }

    shareInfo() {
        const status = this.uploadStatus()
        return Object.fromEntries(['eddn', 'edsm', 'inara'].map(key =>
            [key, { ...(this.settings.get(key) ?? {}), status: status?.[key] ?? '' }]))
    }

    async applyShare(key, conf) {
        if (!['eddn', 'edsm', 'inara'].includes(key)) return null
        const { status, ...keep } = conf ?? {}
        await this.settings.set(key, keep)
        return this.shareInfo()
    }

    hasValue(id) { return VALUES.some(([v]) => v === id) }
    valueOf(what) {
        const g = this.game
        switch (what) {
        case 'fuel': return g.fuelPercent()
        case 'fuelTons': return g.fuel?.FuelMain ?? null
        case 'hull': return g.hullPercent()
        case 'shields': { const up = this.bindingState('shields'); return up == null ? null : (up === 1 ? 100 : 0) }
        case 'cargo': return g.cargoPercent()
        case 'cargoTons': return g.cargoCount
        case 'jumps': return g.route.length
        case 'credits': return g.status?.Balance ?? g.credits
        case 'missions': return Object.keys(g.missions).length
        case 'system': return g.system
        case 'station': return g.station?.name ?? null
        case 'legal': return g.legal
        }
        return null
    }

    // The "Elite Dangerous" action: press whatever key the game has bound
    async runAction(controller, a) {
        const { actions } = await getEliteBindings()
        const bound = actions[a.action]
        if (!bound) throw new Error(`Elite action "${a.action}" not found in your bindings`)
        if (!bound.combo) throw new Error(`Elite action "${bound.name}" has no keyboard key bound in the game`)
        const err = await controller.keyboard.send({ keys: bound.combo, mode: a.mode, hold: Number(a.hold) || 60 })
        if (err) throw new Error(`Elite "${bound.name}" (${bound.combo}): ${err}`)
    }

    playBoot(controller, vehicle) { return playBoot(controller, vehicle) }
}

// This game is here because its directory is: the loader imports this,
// and the module manager builds from what has registered.
registerGame(EliteModule)

// Its colours, rather than the base app knowing them
registerTheme('elite', { main: '#ff7700', dim: '#5a2a00', hot: '#ffd9a8', bg: '#050302', accent: '#5fc8ff', glow: [255, 140, 30], shape: 'ring' })
registerBootTheme('elite', { main: '#ff7700', dim: '#5a2a00', hot: '#ffd9a8', bg: '#050302', accent: '#5fc8ff', glow: [255, 140, 30], shape: 'ring' })
