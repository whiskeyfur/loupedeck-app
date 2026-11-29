// EVE Online microapps: system, combat, mining, Jita prices, pilot (needs
// EVE login), server, and Auto (picks one by situation).
import { fmt, createApp } from '../../../microapps.js'

const secColor = s => s >= 0.45 ? 'high' : s > 0 ? 'low' : 'null'

class EveApp {
    views = []
    index = 0
    constructor(shared) { this.eve = shared.eve; this.settings = shared.settings }
    tap() { this.index = (this.index + 1) % Math.max(1, this.views.length) }
    async update() {
        this.views = (await this.build()) ?? []
        if (!this.views.length) this.views = [{ title: this.constructor.title.toUpperCase(), subtitle: 'waiting for EVE', rows: [], empty: this.constructor.empty ?? 'Start EVE and this fills in' }]
        this.index %= this.views.length
    }
}

class SystemApp extends EveApp {
    static title = 'EVE: System'
    static description = 'The system you\'re in: security, region, docked or in space'
    build() {
        const e = this.eve, s = e.sysInfo
        if (!e.system) return []
        return [{
            title: e.system.toUpperCase(), subtitle: s ? `${s.constellation} · ${s.region}` : '',
            rows: [
                { label: 'Security', value: s ? s.security.toFixed(1) : '?', short: s ? s.security.toFixed(1) : '?', note: s ? `${secColor(s.security)}-sec${e.isWormhole() ? ' · wormhole' : ''}` : '' },
                e.docked != null && { label: e.docked ? 'Docked' : 'In space', value: '', note: e.ship ? `${e.ship.type} · ${e.ship.ship_name}` : '' },
                e.character && { label: 'Pilot', value: '', note: e.character },
            ].filter(Boolean),
        }]
    }
}

class CombatApp extends EveApp {
    static title = 'EVE: Combat'
    static description = 'Damage per second in and out, and the latest hits (from the game log)'
    static live = true
    static empty = 'No combat yet'
    build() {
        const e = this.eve
        if (!e.hits.length) return []
        const last = [...e.hits].reverse().slice(0, 2)
        return [{
            title: e.inCombat() ? 'IN COMBAT' : 'COMBAT', subtitle: e.system ?? '',
            rows: [
                { label: 'Taking', value: `${e.dps('in')}/s`, short: `${e.dps('in')}`, note: 'damage per second, last 10 s' },
                { label: 'Dealing', value: `${e.dps('out')}/s`, note: 'damage per second, last 10 s' },
                ...last.map(h => ({ label: h.dir === 'in' ? `← ${h.who}` : `→ ${h.who}`, value: String(h.amount), note: `${h.weapon} ${h.quality}` })),
            ].slice(0, 3),
        }]
    }
}

class MiningApp extends EveApp {
    static title = 'EVE: Mining'
    static description = 'Units mined this session and per minute (from the game log)'
    static live = true
    static empty = 'Nothing mined yet'
    build() {
        const e = this.eve
        if (!e.mined) return []
        const lastMin = e.minedLog.filter(x => Date.now() - x.at < 60000).reduce((n, x) => n + x.amount, 0)
        const byOre = {}
        for (const x of e.minedLog) byOre[x.ore] = (byOre[x.ore] ?? 0) + x.amount
        return [{
            title: 'MINING', subtitle: e.system ?? '',
            rows: [
                { label: 'Session', value: fmt(e.mined), short: fmt(e.mined), note: 'units mined since the app started' },
                { label: 'Last minute', value: fmt(lastMin), note: 'units' },
                ...Object.entries(byOre).sort((a, b) => b[1] - a[1]).slice(0, 1).map(([ore, n]) => ({ label: ore, value: fmt(n), note: 'last 10 minutes' })),
            ],
        }]
    }
}

class JitaApp extends EveApp {
    static title = 'EVE: Jita prices'
    static description = 'Best sell and buy in Jita 4-4 for the items you watch (set them in Modules)'
    async build() {
        const items = (this.settings.get('eve')?.watch ?? ['Tritanium', 'Skill Extractor', 'Large Skill Injector']).slice(0, 6)
        const prices = (await Promise.all(items.map(i => this.eve.esi.jita(i).catch(() => null)))).filter(Boolean)
        const views = []
        for (let i = 0; i < prices.length; i += 3) views.push({
            title: 'JITA 4-4', subtitle: 'best sell / buy, ISK',
            rows: prices.slice(i, i + 3).map(p => ({ label: p.name, value: p.sell != null ? fmt(p.sell) : '—', short: p.sell != null ? fmt(p.sell) : '—', note: `buy ${p.buy != null ? fmt(p.buy) : '—'}` })),
        })
        return views
    }
}

class PilotApp extends EveApp {
    static title = 'EVE: Pilot'
    static description = 'Wallet, ship and skill queue for each logged-in character (tap to flip; needs the EVE login in Games)'
    static live = true
    build() {
        const e = this.eve
        const logged = e.esi.characters().map(c => e.pilotNamed(c.name, c.id))
        if (!logged.length) return [{ title: 'PILOT', subtitle: '', rows: [{ label: 'Not logged in', value: '', note: 'Log in with EVE under Games' }] }]
        const fmtLeft = ms => ms == null ? '' : ms > 864e5 ? `${Math.floor(ms / 864e5)}d ${Math.floor(ms / 3.6e6) % 24}h` : `${Math.floor(ms / 3.6e6)}h ${Math.floor(ms / 6e4) % 60}m`
        // The followed character first
        logged.sort((a, b) => (b === e.pilot) - (a === e.pilot))
        return logged.map(p => {
            const q = p.skillQueue[0]
            const left = q?.finish_date ? Math.max(0, Date.parse(q.finish_date) - Date.now()) : null
            return {
                title: p.name.toUpperCase(), subtitle: [p.online ? 'online' : p.online === false ? 'offline' : '', p.ship ? `${p.ship.type} · ${p.ship.ship_name}` : '', p.system ?? ''].filter(Boolean).join(' · '),
                rows: [
                    { label: 'Wallet', value: p.wallet != null ? fmt(Math.round(p.wallet)) : '?', short: p.wallet != null ? fmt(Math.round(p.wallet)) : '?', note: 'ISK' },
                    q && { label: q.name, value: fmtLeft(left), note: `training to level ${q.finished_level}` },
                    !q && { label: 'Skill queue', value: 'empty', note: 'nothing training' },
                    p.skillQueue[1] && { label: p.skillQueue[1].name, value: '', note: `next, to level ${p.skillQueue[1].finished_level}` },
                ].filter(Boolean),
            }
        })
    }
}

class ServerApp extends EveApp {
    static title = 'EVE: Server'
    static description = 'Tranquility status and players online'
    static live = true
    build() {
        const s = this.eve.server
        if (!s) return []
        return [{ title: 'TRANQUILITY', subtitle: s.vip ? 'VIP mode' : 'online', rows: [{ label: 'Players', value: fmt(s.players), short: fmt(s.players), note: `since ${new Date(s.start_time).toLocaleString()}` }, { label: 'Version', value: '', note: s.server_version }] }]
    }
}

class EveAutoApp {
    static title = 'EVE: Auto (follows what you\'re doing)'
    static description = 'In combat → Combat · mining → Mining · otherwise System'
    static live = true
    index = 0
    constructor(shared) { this.shared = shared; this.apps = {}; this.current = null }
    get views() { return this.apps[this.current]?.views ?? [{ title: 'EVE', subtitle: 'waiting for EVE', rows: [] }] }
    async update() {
        const e = this.shared.eve
        const id = e.inCombat() ? 'eve-combat' : e.minedLog.some(x => Date.now() - x.at < 120000) ? 'eve-mining' : 'eve-system'
        if (id !== this.current) { this.current = id; this.index = 0 }
        const app = (this.apps[id] ??= createApp(id, this.shared))
        await app.update()
        this.index = app.index
    }
    tap() { this.apps[this.current]?.tap(); this.index = this.apps[this.current]?.index ?? 0 }
}

export const EVE_APPS = { 'eve-auto': EveAutoApp, 'eve-system': SystemApp, 'eve-combat': CombatApp, 'eve-mining': MiningApp, 'eve-jita': JitaApp, 'eve-pilot': PilotApp, 'eve-server': ServerApp }
