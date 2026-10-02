// The EVE Online module. Two sources:
//   - the local logs (logs.js): which system you're in (Local chat), combat
//     hits, mining yields and notifications (game log). Works with no setup.
//   - ESI (esi.js): system security and region, Jita prices and server status
//     with no login; your location (docked or in space), ship, wallet and
//     skill queue after logging in with EVE SSO (needs a free EVE app Client ID).
// It offers situations for auto pages, game triggers, lamps, values and apps,
// like the Elite module (see modules/elite/index.js for the interface).
import { EventEmitter } from 'node:events'
import { EveLogs, LOG_DIRS } from './logs.js'
import { Esi } from './esi.js'
import { EVE_APPS } from './apps.js'
import { registerApps } from '../../microapps.js'
import { playBoot } from './boot.js'

registerApps('eve', EVE_APPS)

const COMBAT_WINDOW_MS = 15000
const secClass = s => s == null ? null : s >= 0.45 ? 'highsec' : s > 0 ? 'lowsec' : 'nullsec'

const CONTEXTS = [
    { id: 'eve.incombat', label: 'In combat' },
    { id: 'eve.docked', label: 'Docked (needs EVE login)' },
    { id: 'eve.space', label: 'In space (needs EVE login)' },
    { id: 'eve.wormhole', label: 'Wormhole space' },
    { id: 'eve.highsec', label: 'High-sec system' },
    { id: 'eve.lowsec', label: 'Low-sec system' },
    { id: 'eve.nullsec', label: 'Null-sec system' },
    { id: 'eve.any', label: 'Playing EVE (anywhere)' },
]

const TRIGGERS = [
    ['eve.system', 'Entered a new system'], ['eve.highsec', 'Entered high-sec'], ['eve.lowsec', 'Entered low-sec'], ['eve.nullsec', 'Entered null-sec'], ['eve.wormhole', 'Entered wormhole space'],
    ['eve.combat.start', 'Combat started'], ['eve.combat.end', 'Combat ended (15 s quiet)'], ['eve.hit.in', 'Took a hit'], ['eve.hit.out', 'Landed a hit'],
    ['eve.mining', 'Mined ore'], ['eve.notify', 'Notification (game log)'], ['eve.info', 'Info message (game log)'],
    ['eve.docked', 'Docked (EVE login)'], ['eve.undocked', 'Undocked (EVE login)'], ['eve.ship', 'Changed ship (EVE login)'],
].map(([id, label]) => ({ id, group: 'EVE Online', label }))

const BINDINGS = [
    ['eve.incombat', 'In combat', ['Quiet', 'Combat'], '#ff3030'],
    ['eve.docked', 'Docked', ['Space', 'Docked'], '#30d060'],
    ['eve.lowsec', 'Low-sec', ['No', 'Low-sec'], '#ffa000'],
    ['eve.nullsec', 'Null-sec / WH', ['No', 'Null-sec'], '#ff3030'],
    ['eve.highsec', 'High-sec', ['No', 'High-sec'], '#3a8cff'],
].map(([id, label, states, color]) => ({ id, group: 'EVE Online', label, states, action: null, color, module: 'eve' }))

const VALUES = [
    ['eve.security', 'EVE: system security', false], ['eve.system', 'EVE: system', true], ['eve.region', 'EVE: region', true],
    ['eve.dpsIn', 'EVE: damage taken /s', false], ['eve.dpsOut', 'EVE: damage dealt /s', false], ['eve.mined', 'EVE: units mined (session)', false],
    ['eve.wallet', 'EVE: wallet ISK', false], ['eve.ship', 'EVE: ship type', true],
]

export class EveModule extends EventEmitter {
    id = 'eve'
    name = 'EVE Online'
    process = /exefile\.exe/i
    contextList = CONTEXTS
    bindings = BINDINGS
    values = VALUES.map(([id, label, text]) => ({ id, label, text }))
    actionTypes = {}
    hasBoot = true

    // What we know
    character = null; system = null; sysInfo = null
    hits = []        // { at, dir: 'in' | 'out', amount, who, weapon }
    mined = 0; minedLog = []   // { at, amount, ore }
    notifications = []
    docked = null; ship = null; wallet = null; skillQueue = []
    server = null

    constructor({ settings, log }) {
        super()
        this.settings = settings
        this.log = log
        this.logs = new EveLogs(settings)
        this.esi = new Esi(settings)
        this.shared = { eve: this, settings }
        this.logs.on('line', l => this.onLine(l))
    }

    async start() {
        this.logs.start()
        this.refreshServer()
        this.slow = setInterval(() => { this.refreshServer(); this.refreshPilot(true) }, 60000)
        this.fast = setInterval(() => { this.refreshPilot(false); this.tickCombat() }, 5000)
        this.refreshPilot(true)
    }

    stop() {
        this.logs.stop()
        clearInterval(this.slow)
        clearInterval(this.fast)
    }

    changed() {
        clearTimeout(this.debounce)
        this.debounce = setTimeout(() => { this.emit('state'); this.emit('apps') }, 150)
    }

    fire(ids, data, initial = false) {
        this.emit('triggers', { ids, data: { event: ids[0], ...data }, initial })
    }

    get contexts() {
        const out = []
        if (this.inCombat()) out.push('eve.incombat')
        if (this.docked === true) out.push('eve.docked')
        if (this.docked === false) out.push('eve.space')
        if (this.isWormhole()) out.push('eve.wormhole')
        const c = secClass(this.sysInfo?.security)
        if (c && !this.isWormhole()) out.push(`eve.${c}`)
        if (this.system) out.push('eve.any')
        return out
    }

    contextsChanged() {
        const now = this.contexts.join()
        if (now === this.lastContexts) return
        this.lastContexts = now
        this.emit('contexts', this.contexts)
    }

    isWormhole() { return /^J\d{6}$/.test(this.system ?? '') || this.system === 'Thera' }
    inCombat() { return this.hits.some(h => Date.now() - h.at < COMBAT_WINDOW_MS) }
    dps(dir) {
        const recent = this.hits.filter(h => h.dir === dir && Date.now() - h.at < 10000)
        return Math.round(recent.reduce((n, h) => n + h.amount, 0) / 10)
    }

    async onLine(l) {
        if (l.character) this.character = l.character
        if (l.kind === 'system') {
            if (l.text === this.system) return
            this.system = l.text
            try { this.sysInfo = await this.esi.systemInfo(l.text) } catch { this.sysInfo = null }
            const c = this.isWormhole() ? 'wormhole' : secClass(this.sysInfo?.security)
            this.fire(['eve.system', ...(c ? [`eve.${c}`] : [])], { system: l.text, security: this.sysInfo?.security, region: this.sysInfo?.region }, Boolean(l.initial))
            if (!l.initial) this.emit('toast', { text: l.text.toUpperCase(), sub: this.sysInfo ? `${this.sysInfo.security.toFixed(1)} · ${this.sysInfo.region}` : '', level: (this.sysInfo?.security ?? 1) < 0.45 ? 'alert' : 'info' })
            this.contextsChanged()
            return this.changed()
        }
        if (l.kind === 'combat') {
            const m = /^(\d+) (to|from) (.+?) - (.+?)(?: - (.+))?$/.exec(l.text)
            if (!m) return
            const wasInCombat = this.inCombat()
            const hit = { at: Date.now(), amount: Number(m[1]), dir: m[2] === 'from' ? 'in' : 'out', who: m[3], weapon: m[4], quality: m[5] ?? '' }
            this.hits.push(hit)
            this.hits = this.hits.filter(h => Date.now() - h.at < 60000)
            this.fire([hit.dir === 'in' ? 'eve.hit.in' : 'eve.hit.out', ...(wasInCombat ? [] : ['eve.combat.start'])], hit)
            if (!wasInCombat) { this.contextsChanged(); this.emit('toast', { text: 'COMBAT', sub: `${hit.dir === 'in' ? 'under fire from' : 'engaging'} ${hit.who}`, level: 'alert' }) }
            return this.changed()
        }
        if (l.kind === 'mining') {
            const m = /(\d[\d,]*) units? of (.+?)\*?\.?$/.exec(l.text)
            if (!m) return
            const amount = Number(m[1].replace(/,/g, ''))
            this.mined += amount
            this.minedLog.push({ at: Date.now(), amount, ore: m[2] })
            this.minedLog = this.minedLog.filter(x => Date.now() - x.at < 600000)
            this.fire(['eve.mining'], { amount, ore: m[2] })
            return this.changed()
        }
        if (l.kind === 'notify' || l.kind === 'info') {
            this.notifications.unshift({ at: Date.now(), text: l.text })
            this.notifications = this.notifications.slice(0, 20)
            this.fire([`eve.${l.kind}`], { text: l.text })
            if (l.kind === 'notify') this.emit('toast', { text: 'NOTIFY', sub: l.text.slice(0, 80), level: 'info' })
            return this.changed()
        }
    }

    tickCombat() {
        const now = this.inCombat()
        if (this.wasInCombat && !now) { this.fire(['eve.combat.end'], {}); this.contextsChanged(); this.changed() }
        this.wasInCombat = now
    }

    async refreshServer() {
        try { this.server = await this.esi.get('/status/', { ttl: 50000 }); this.changed() } catch {}
    }

    // With an SSO login: where the character is, ship, wallet, skill queue
    async refreshPilot(slow) {
        if (!this.esi.loggedIn()) return
        const id = this.esi.conf().characterId
        try {
            const loc = await this.esi.get(`/characters/${id}/location/`, { auth: true, ttl: 4000 })
            const docked = Boolean(loc.station_id || loc.structure_id)
            if (this.docked !== null && docked !== this.docked) this.fire([docked ? 'eve.docked' : 'eve.undocked'], { station: loc.station_id ?? loc.structure_id })
            this.docked = docked
            if (!this.system || this.sysInfo?.id !== loc.solar_system_id) {
                this.sysInfo = await this.esi.systemById(loc.solar_system_id)
                this.system = this.sysInfo.name
            }
            const ship = await this.esi.get(`/characters/${id}/ship/`, { auth: true, ttl: 4000 })
            if (this.ship && ship.ship_item_id !== this.ship.ship_item_id) this.fire(['eve.ship'], { ship: ship.ship_name })
            const type = await this.esi.get(`/universe/types/${ship.ship_type_id}/`, { ttl: 864e5 })
            this.ship = { ...ship, type: type.name }
            if (slow) {
                this.wallet = await this.esi.get(`/characters/${id}/wallet/`, { auth: true, ttl: 50000 })
                const queue = await this.esi.get(`/characters/${id}/skillqueue/`, { auth: true, ttl: 50000 })
                const names = await this.namesFor(queue.slice(0, 3).map(q => q.skill_id))
                this.skillQueue = queue.slice(0, 3).map(q => ({ ...q, name: names[q.skill_id] ?? `Skill ${q.skill_id}` }))
            }
            this.contextsChanged()
            this.changed()
        } catch (err) {
            if (slow) this.log(`EVE: ${err.message}`)
        }
    }

    async namesFor(ids) {
        if (!ids.length) return {}
        const res = await this.esi.post('/universe/names/', ids).catch(() => [])
        return Object.fromEntries(res.map(r => [r.id, r.name]))
    }

    // ---- interface ----

    triggerCatalogue() { return TRIGGERS }
    hasBinding(id) { return BINDINGS.some(b => b.id === id) }
    bindingState(id) {
        const c = this.contexts
        if (id === 'eve.nullsec') return c.includes('eve.nullsec') || c.includes('eve.wormhole') ? 1 : 0
        return c.includes(id) ? 1 : 0
    }
    hasValue(id) { return VALUES.some(([v]) => v === id) }
    valueOf(id) {
        switch (id) {
        case 'eve.security': return this.sysInfo?.security ?? null
        case 'eve.system': return this.system
        case 'eve.region': return this.sysInfo?.region ?? null
        case 'eve.dpsIn': return this.dps('in')
        case 'eve.dpsOut': return this.dps('out')
        case 'eve.mined': return this.mined
        case 'eve.wallet': return this.wallet
        case 'eve.ship': return this.ship?.type ?? null
        }
        return null
    }
    async runAction() {}
    playBoot(controller) { return playBoot(controller, this) }

    // For the Modules panel
    async setupInfo() {
        const conf = this.esi.conf()
        return { logDir: await this.logs.findDir(), searched: LOG_DIRS, clientId: conf.clientId ?? '', character: conf.character ?? null, watch: conf.watch ?? ['Tritanium', 'Skill Extractor', 'Large Skill Injector'] }
    }
}
