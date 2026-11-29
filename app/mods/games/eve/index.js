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
import { Esi, CALLBACK } from './esi.js'
import { registerGame } from '../../../modules/index.js'
import { registerTheme } from '../../../themes.js'
import { registerBootTheme } from '../../../boot.js'
import { playBoot } from './boot.js'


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
    ['eve.character', 'Switched character'], ['eve.docked', 'Docked (EVE login)'], ['eve.undocked', 'Undocked (EVE login)'], ['eve.ship', 'Changed ship (EVE login)'],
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
    ['eve.wallet', 'EVE: wallet ISK', false], ['eve.ship', 'EVE: ship type', true], ['eve.character', 'EVE: character', true],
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

    // Characters (an account has several, and several clients can run at
    // once): each one's own state, by name. `pilot` is the one the devices
    // follow: the one picked in Games, or with "auto" the last one active in
    // the logs (or online, from ESI).
    pilots = new Map()
    pilot = null
    server = null

    constructor({ settings, log, openExternal, notify }) {
        super()
        this.openExternal = openExternal
        this.notify = notify
        this.settings = settings
        this.log = log
        this.logs = new EveLogs(settings)
        this.esi = new Esi(settings)
        this.shared = { eve: this, settings }
        this.logs.on('line', l => this.onLine(l))
    }

    // The followed character's state, for apps, values and situations
    get character() { return this.pilot?.name ?? null }
    get system() { return this.pilot?.system ?? null }
    get sysInfo() { return this.pilot?.sysInfo ?? null }
    get hits() { return this.pilot?.hits ?? [] }
    get mined() { return this.pilot?.mined ?? 0 }
    get minedLog() { return this.pilot?.minedLog ?? [] }
    get notifications() { return this.pilot?.notifications ?? [] }
    get docked() { return this.pilot?.docked ?? null }
    get ship() { return this.pilot?.ship ?? null }
    get wallet() { return this.pilot?.wallet ?? null }
    get skillQueue() { return this.pilot?.skillQueue ?? [] }

    pilotNamed(name, id = null) {
        if (!name) return null
        let p = this.pilots.get(name)
        if (!p) {
            p = { name, id, system: null, sysInfo: null, hits: [], mined: 0, minedLog: [], notifications: [], docked: null, ship: null, wallet: null, skillQueue: [], active: 0, online: null }
            this.pilots.set(name, p)
        }
        if (id) p.id = id
        return p
    }

    // "auto" or a character name
    choice() { return this.settings.get('eve')?.follow ?? 'auto' }

    // Pick the followed character again; tell everyone when it changes
    choose() {
        const choice = this.choice()
        const all = [...this.pilots.values()]
        let next = choice !== 'auto' ? this.pilots.get(choice) ?? this.pilotNamed(choice) : null
        if (!next) next = all.filter(p => p.active).sort((a, b) => b.active - a.active)[0] ?? all.find(p => p.online) ?? all[0] ?? null
        if (next === this.pilot) return
        const before = this.pilot
        this.pilot = next
        if (before && next) {
            this.fire(['eve.character'], { character: next.name })
            this.emit('toast', { text: next.name.toUpperCase(), sub: next.system ? `now following · ${next.system}` : 'now following', level: 'info' })
        }
        this.contextsChanged()
        this.changed()
    }

    async setFollow(follow) {
        await this.esi.saveConf({ follow })
        this.choose()
    }

    async start() {
        this.logs.start()
        this.refreshServer()
        this.slow = setInterval(() => { this.refreshServer(); this.refreshPilots(true) }, 60000)
        this.fast = setInterval(() => { this.refreshPilots(false); this.tickCombat() }, 5000)
        this.refreshPilots(true)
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

    // Game triggers come from the followed character only, so an alt's
    // fight or jump doesn't drive your pages (in "auto" it becomes the
    // followed one first)
    fire(ids, data, initial = false, from = this.pilot) {
        if (from !== this.pilot) return
        this.emit('triggers', { ids, data: { event: ids[0], character: from?.name, ...data }, initial })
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

    isWormhole(p = this.pilot) { return /^J\d{6}$/.test(p?.system ?? '') || p?.system === 'Thera' }
    inCombat(p = this.pilot) { return (p?.hits ?? []).some(h => Date.now() - h.at < COMBAT_WINDOW_MS) }
    dps(dir, p = this.pilot) {
        const recent = (p?.hits ?? []).filter(h => h.dir === dir && Date.now() - h.at < 10000)
        return Math.round(recent.reduce((n, h) => n + h.amount, 0) / 10)
    }

    async onLine(l) {
        const p = this.pilotNamed(l.character)
        if (!p) return
        // Something the player did (not the history read at startup) makes
        // this the active character
        if (!l.initial) p.active = Date.now()
        else p.active ||= 1
        this.choose()
        const followed = p === this.pilot
        if (l.kind === 'system') {
            if (l.text === p.system) return
            p.system = l.text
            try { p.sysInfo = await this.esi.systemInfo(l.text) } catch { p.sysInfo = null }
            const c = this.isWormhole(p) ? 'wormhole' : secClass(p.sysInfo?.security)
            this.fire(['eve.system', ...(c ? [`eve.${c}`] : [])], { system: l.text, security: p.sysInfo?.security, region: p.sysInfo?.region }, Boolean(l.initial), p)
            if (!l.initial && followed) this.emit('toast', { text: l.text.toUpperCase(), sub: p.sysInfo ? `${p.sysInfo.security.toFixed(1)} · ${p.sysInfo.region}` : '', level: (p.sysInfo?.security ?? 1) < 0.45 ? 'alert' : 'info' })
            this.contextsChanged()
            return this.changed()
        }
        if (l.kind === 'combat') {
            const m = /^(\d+) (to|from) (.+?) - (.+?)(?: - (.+))?$/.exec(l.text)
            if (!m) return
            const wasInCombat = this.inCombat(p)
            const hit = { at: Date.now(), amount: Number(m[1]), dir: m[2] === 'from' ? 'in' : 'out', who: m[3], weapon: m[4], quality: m[5] ?? '' }
            p.hits.push(hit)
            p.hits = p.hits.filter(h => Date.now() - h.at < 60000)
            this.fire([hit.dir === 'in' ? 'eve.hit.in' : 'eve.hit.out', ...(wasInCombat ? [] : ['eve.combat.start'])], hit, false, p)
            if (!wasInCombat) { this.contextsChanged(); if (followed) this.emit('toast', { text: 'COMBAT', sub: `${hit.dir === 'in' ? 'under fire from' : 'engaging'} ${hit.who}`, level: 'alert' }) }
            return this.changed()
        }
        if (l.kind === 'mining') {
            const m = /(\d[\d,]*) units? of (.+?)\*?\.?$/.exec(l.text)
            if (!m) return
            const amount = Number(m[1].replace(/,/g, ''))
            p.mined += amount
            p.minedLog.push({ at: Date.now(), amount, ore: m[2] })
            p.minedLog = p.minedLog.filter(x => Date.now() - x.at < 600000)
            this.fire(['eve.mining'], { amount, ore: m[2] }, false, p)
            return this.changed()
        }
        if (l.kind === 'notify' || l.kind === 'info') {
            p.notifications.unshift({ at: Date.now(), text: l.text })
            p.notifications = p.notifications.slice(0, 20)
            this.fire([`eve.${l.kind}`], { text: l.text }, false, p)
            if (l.kind === 'notify' && followed) this.emit('toast', { text: 'NOTIFY', sub: l.text.slice(0, 80), level: 'info' })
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

    // Every logged-in character: online, where it is, ship, wallet, skill queue
    async refreshPilots(slow) {
        for (const { id, name } of this.esi.characters()) await this.refreshPilot(this.pilotNamed(name, id), slow)
        this.choose()
    }

    async refreshPilot(p, slow) {
        const auth = p.id
        try {
            if (slow || p.online === null) p.online = (await this.esi.get(`/characters/${auth}/online/`, { auth, ttl: 50000 })).online
            const loc = await this.esi.get(`/characters/${auth}/location/`, { auth, ttl: 4000 })
            const docked = Boolean(loc.station_id || loc.structure_id)
            if (p.docked !== null && docked !== p.docked) this.fire([docked ? 'eve.docked' : 'eve.undocked'], { station: loc.station_id ?? loc.structure_id }, false, p)
            p.docked = docked
            if (!p.system || p.sysInfo?.id !== loc.solar_system_id) {
                p.sysInfo = await this.esi.systemById(loc.solar_system_id)
                p.system = p.sysInfo.name
            }
            const ship = await this.esi.get(`/characters/${auth}/ship/`, { auth, ttl: 4000 })
            if (p.ship && ship.ship_item_id !== p.ship.ship_item_id) this.fire(['eve.ship'], { ship: ship.ship_name }, false, p)
            const type = await this.esi.get(`/universe/types/${ship.ship_type_id}/`, { ttl: 864e5 })
            p.ship = { ...ship, type: type.name }
            if (slow) {
                p.wallet = await this.esi.get(`/characters/${auth}/wallet/`, { auth, ttl: 50000 })
                const queue = await this.esi.get(`/characters/${auth}/skillqueue/`, { auth, ttl: 50000 })
                const names = await this.namesFor(queue.slice(0, 3).map(q => q.skill_id))
                p.skillQueue = queue.slice(0, 3).map(q => ({ ...q, name: names[q.skill_id] ?? `Skill ${q.skill_id}` }))
            }
            if (p === this.pilot) this.contextsChanged()
            this.changed()
        } catch (err) {
            if (slow) this.log(`EVE (${p.name}): ${err.message}`)
        }
    }

    async namesFor(ids) {
        if (!ids.length) return {}
        const res = await this.esi.post('/universe/names/', ids).catch(() => [])
        return Object.fromEntries(res.map(r => [r.id, r.name]))
    }

    async logout(id) {
        await this.esi.logout(id)
        for (const p of this.pilots.values()) if (p.id === id) { p.online = null; p.wallet = null; p.skillQueue = [] }
        this.changed()
    }

    // ---- interface ----

    triggerAbout = 'Covers system changes and security, combat, mining, notifications, docking, ship and character changes.'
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
        case 'eve.character': return this.character
        }
        return null
    }
    async runAction() {}
    playBoot(controller) { return playBoot(controller, this) }

    // For the Games view
    // What its editor panel may ask of it. Nothing else can be reached.
    callable = ['setupInfo', 'applyConf', 'login', 'finish', 'logout']

    // The panel itself, as data: the editor draws this without knowing it's
    // EVE. Values are read by the editor through setupInfo().
    settingsPanel() {
        return [{
            title: 'EVE Online',
            hint: 'Logs give the system you are in, combat hits and mining. ESI (the API) gives the rest, and needs an application of your own.',
            fields: [
                { key: 'logDir', type: 'text', label: 'Log folder', placeholder: "default: EVE's own", call: 'applyConf' },
                { key: 'follow', type: 'select', label: 'Follow', call: 'applyConf' },
                { key: 'clientId', type: 'text', label: 'Client ID', call: 'applyConf' },
                { key: 'clientSecret', type: 'password', label: 'Secret', placeholder: 'saved', call: 'applyConf' },
                { key: 'callback', type: 'text', label: 'Callback', call: 'applyConf' },
                { type: 'button', label: 'Log in a character', call: 'login' },
                { type: 'list', key: 'characters', label: 'Characters', remove: 'logout' },
            ],
        }]
    }

    // Everything the old eve:conf handler did, where it belongs
    async applyConf(patch = {}) {
        const { follow, ...rest } = patch
        if (Object.keys(rest).length) await this.esi.saveConf(rest)
        if ('logDir' in rest) this.logs.restart()
        if (follow !== undefined) await this.setFollow(follow)
        return this.setupInfo()
    }

    // The browser flow. The app opens the URL; when the callback can't come
    // back by itself the editor asks for the address it landed on (finish).
    async login() {
        try {
            const { url, done, paste } = this.esi.login()
            this.openExternal?.(url)
            if (paste) {
                done.then(who => { this.refreshPilots(true); this.emit('notify', 'loggedin', { character: who }) }, () => {})
                return { ok: true, paste: true }
            }
            const who = await done
            this.refreshPilots(true)
            return { ok: true, character: who }
        } catch (err) { return { ok: false, error: err.message } }
    }

    async finish(address) {
        try {
            const who = await this.esi.finish(address)
            this.refreshPilots(true)
            return { ok: true, character: who }
        } catch (err) { return { ok: false, error: err.message } }
    }

    async setupInfo() {
        const conf = this.esi.conf()
        const logged = this.esi.characters()
        const names = new Set([...this.pilots.keys(), ...logged.map(c => c.name)])
        const characters = [...names].map(name => {
            const p = this.pilots.get(name), login = logged.find(c => c.name === name)
            return { name, id: login?.id ?? p?.id ?? null, loggedIn: Boolean(login), system: p?.system ?? null, online: p?.online ?? null, active: p?.active ?? 0, followed: p === this.pilot }
        })
        return { logDir: await this.logs.findDir(), searched: LOG_DIRS, clientId: conf.clientId ?? '', hasSecret: Boolean(conf.clientSecret), callback: conf.callback ?? '', defaultCallback: CALLBACK, follow: this.choice(), characters, watch: conf.watch ?? ['Tritanium', 'Skill Extractor', 'Large Skill Injector'] }
    }
}

// This game is here because its directory is: the loader imports this,
// and the module manager builds from what has registered.
registerGame(EveModule)

// Its colours, rather than the base app knowing them
registerTheme('eve', { main: '#3fb8e8', dim: '#183a4a', hot: '#e8f4fa', bg: '#020507', accent: '#ffffff', glow: [120, 200, 255], shape: 'hex' })
registerBootTheme('eve', { main: '#d8e4ea', dim: '#22343e', hot: '#ffffff', bg: '#020507', accent: '#3fb8e8', glow: [120, 200, 255], shape: 'hex' })
