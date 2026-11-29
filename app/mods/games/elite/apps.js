// Elite Dangerous microapps: market, route, exploration, missions, materials,
// ship, fleet carrier, Galnet, crime, and Auto (picks one by situation).
import { fmt, pretty, ago, createApp } from '../../../microapps.js'

class MarketApp {
    static title = 'Market'
    static description = 'Where to sell your cargo, and trade ideas from the station you\'re docked at'
    views = [{ title: 'MARKET', subtitle: 'waiting for Elite', rows: [], footer: '' }]
    index = 0

    constructor(shared) {
        this.market = shared.market
    }

    async update() {
        const m = this.market
        const views = []
        if (!m.system) views.push({ title: 'MARKET', subtitle: 'waiting for Elite', rows: [{ label: 'No location yet', value: '', note: 'Start the game and the market follows you' }] })
        if (m.docked && m.station) {
            const ideas = await m.tradeIdeas()
            views.push({
                title: `TRADE FROM ${m.station.name.toUpperCase()}`, subtitle: `${m.system} · best buys here, sold within 40 ly`,
                rows: ideas.slice(0, 3).map(i => ({ label: i.label ?? pretty(i.name), value: `+${fmt(i.profit)}/t`, short: `+${fmt(i.profit)}`, note: `buy ${fmt(i.buy)} → ${fmt(i.price)} at ${i.station} (${i.system}, ${Math.round(i.distance)} ly, pad ${'SML'[i.pad - 1] ?? '?'})` })),
                empty: m.local ? 'Nothing here sells for more nearby' : 'Loading this market…',
                footer: ideas[0] ? `prices ${ago(ideas[0].updated)} · Ardent / EDDN` : '',
            })
        }
        const cargo = m.cargo.slice(0, 5)
        const allBest = await Promise.all(cargo.map(c => m.bestSells(c.name)))
        const names = await m.names()
        for (const [k, c] of cargo.entries()) {
            const label = c.label ?? names[c.name] ?? pretty(c.name)
            const here = m.docked ? m.local?.find(i => i.name === c.name) : null
            const best = allBest[k]
            const rows = []
            if (here?.sell) rows.push({ label: 'Here', value: `${fmt(here.sell)}`, short: fmt(here.sell), note: `${m.station?.name} · galactic mean ${fmt(here.mean)}` })
            for (const b of best.slice(0, here ? 2 : 3)) rows.push({ label: `${Math.round(b.distance)} ly`, value: fmt(b.price), short: fmt(b.price), note: `${b.station} (${b.system}) · pad ${'SML'[b.pad - 1] ?? '?'} · demand ${fmt(b.demand)}` })
            views.push({ title: `SELL ${label.toUpperCase()} ×${c.count}`, subtitle: `best prices within 40 ly of ${m.system}`, rows, empty: 'No buyers nearby', footer: best[0] ? `prices ${ago(best[0].updated)} · Ardent / EDDN` : '' })
        }
        if (m.system && !m.docked && !m.cargo.length) views.push({ title: 'MARKET', subtitle: m.system, rows: [{ label: 'Hold empty', value: '', note: 'Dock at a station for trade ideas' }] })
        this.views = views.length ? views : this.views
        this.index %= this.views.length
    }

    tap() {
        this.index = (this.index + 1) % this.views.length
    }
}

// Apps over the game-state tracker (game-state.js). Each builds its views
// from `this.game`; `live` apps are redrawn every few seconds (countdowns).
class GameApp {
    views = [{ title: 'WAITING', subtitle: 'for Elite', rows: [] }]
    index = 0
    constructor(shared) {
        this.game = shared.game
        this.settings = shared.settings
        this.market = shared.market
    }
    tap() { this.index = (this.index + 1) % this.views.length }
    async update() {
        const views = await this.build()
        this.views = views?.length ? views : [{ title: this.constructor.title.toUpperCase(), subtitle: this.game.system ?? 'waiting for Elite', rows: [], empty: this.constructor.empty ?? 'Nothing to show' }]
        this.index %= this.views.length
    }
}

const SCOOPABLE = /^[KGBFOAM]/
const left = iso => {
    const ms = Date.parse(iso) - Date.now()
    if (!(ms > 0)) return 'expired'
    const h = Math.floor(ms / 3.6e6), m = Math.floor(ms / 6e4) % 60
    return h >= 48 ? `${Math.floor(h / 24)}d` : h ? `${h}h ${m}m` : `${m}m ${Math.floor(ms / 1000) % 60}s`
}

class RouteApp extends GameApp {
    static title = 'Route'
    static description = 'Next jumps on your plotted route, and whether each star can be fuel-scooped'
    static empty = 'No route plotted'
    build() {
        const g = this.game
        if (!g.route.length) return [{ title: 'ROUTE', subtitle: g.system ?? 'waiting for Elite', rows: [{ label: 'No route plotted', value: '', note: 'Plot a route in the galaxy map' }], footer: fuelLine(g) }]
        const rows = g.route.slice(0, 3).map((r, i) => ({ label: r.system, value: SCOOPABLE.test(r.starClass) ? 'SCOOP' : r.starClass, short: SCOOPABLE.test(r.starClass) ? 'SCOOP' : r.starClass, note: `${i === 0 ? 'next jump' : `jump ${i + 1}`} · star class ${r.starClass}${SCOOPABLE.test(r.starClass) ? ' · fuel star' : ' · not scoopable'}` }))
        const scoopIn = g.route.findIndex(r => SCOOPABLE.test(r.starClass))
        return [{ title: `ROUTE · ${g.route.length} JUMP${g.route.length > 1 ? 'S' : ''} LEFT`, subtitle: `to ${g.route[g.route.length - 1].system}`, rows, footer: `${fuelLine(g)}${scoopIn >= 0 ? ` · next fuel star in ${scoopIn + 1} jump${scoopIn ? 's' : ''}` : ' · no fuel stars ahead'}` }]
    }
}

const fuelLine = g => g.fuelPercent() != null ? `fuel ${Math.round(g.fuelPercent())}% (${g.fuel.FuelMain.toFixed(1)} t)` : ''

class ExplorationApp extends GameApp {
    static title = 'Exploration'
    static description = 'System scan progress, the most valuable bodies, and biological signals'
    build() {
        const g = this.game
        if (!g.system) return []
        const bodies = Object.values(g.bodies).filter(b => b.value)
        const top = [...bodies].sort((a, b) => b.value - a.value).slice(0, 3)
        const found = Object.values(g.bodies).filter(b => b.planetClass || b.star).length
        const short = name => name.startsWith(g.system) ? name.slice(g.system.length).trim() || name : name
        const views = [{
            title: `SCAN · ${g.system.toUpperCase()}`, subtitle: g.bodyCount != null ? `${found} of ${g.bodyCount} bodies scanned${g.allFound ? ' · system complete' : ''}` : 'Honk (discovery scan) to count the bodies',
            rows: top.map(b => ({ label: short(b.name), value: fmt(b.value), short: fmt(b.value), note: `${b.star ? `${b.starType} star` : b.planetClass}${b.terraformable ? ' · terraformable' : ''}${b.discovered ? '' : ' · first discovery'}${b.mapped ? ' · mapped' : b.star ? '' : ' · map it for ×4'}` })),
            empty: 'Nothing scanned yet', footer: `system value ~${fmt(g.systemValue())} cr (estimate)`,
        }]
        const bio = Object.values(g.bodies).filter(b => b.bio > 0)
        if (bio.length || g.organics.length) views.push({
            title: `BIO · ${bio.reduce((n, b) => n + b.bio, 0)} SIGNALS`, subtitle: g.system,
            rows: [...g.organics.filter(o => o.scans < 3).map(o => ({ label: o.species, value: `${o.scans}/3`, short: `${o.scans}/3`, note: `${short(o.body)} · ${o.genus} · keep sampling` })),
                ...bio.map(b => ({ label: short(b.name), value: `${b.bio} bio`, short: `${b.bio}`, note: `${g.organics.filter(o => o.body === b.name && o.scans >= 3).length} analysed` }))].slice(0, 3),
            footer: `${g.organics.filter(o => o.scans >= 3).length} species analysed here`,
        })
        return views
    }
}

class MissionsApp extends GameApp {
    static title = 'Missions'
    static description = 'Active missions: destination and time left, flagged when you\'re there'
    static live = true
    static empty = 'No active missions'
    build() {
        const g = this.game
        const list = Object.values(g.missions).sort((a, b) => (Date.parse(a.expiry) || 9e15) - (Date.parse(b.expiry) || 9e15))
        if (!list.length) return [{ title: 'MISSIONS', subtitle: g.system ?? '', rows: [{ label: 'No active missions', value: '', note: '' }] }]
        const views = []
        for (let i = 0; i < list.length; i += 3) views.push({
            title: `MISSIONS · ${list.length} ACTIVE`, subtitle: g.system ? `you're in ${g.system}` : '',
            rows: list.slice(i, i + 3).map(m => ({ label: m.name.replace(/^Mission_|_name$/gi, '').replace(/_/g, ' '), value: m.expiry ? left(m.expiry) : '', short: m.destSystem === g.system ? 'HERE' : (m.expiry ? left(m.expiry) : ''), note: `${m.destSystem === g.system ? '★ HERE · ' : ''}${m.destStation ? `${m.destStation}, ` : ''}${m.destSystem ?? 'destination unknown'}${m.reward ? ` · ${fmt(m.reward)} cr` : ''}` })),
        })
        return views
    }
}

class MaterialsApp extends GameApp {
    static title = 'Materials'
    static description = 'Materials below the targets you set (set targets in Apps), lowest first'
    build() {
        const g = this.game, targets = this.settings.get('materialTargets') ?? {}
        const below = Object.entries(targets).map(([name, target]) => ({ m: g.materials[name] ?? { name, label: name, count: 0, category: '' }, target }))
            .filter(x => x.m.count < x.target).sort((a, b) => a.m.count / a.target - b.m.count / b.target)
        if (!Object.keys(targets).length) return [{ title: 'MATERIALS', subtitle: `${Object.keys(g.materials).length} kinds in stock`, rows: [{ label: 'No targets set', value: '', note: 'Set targets under Apps → Materials' }] }]
        if (!below.length) return [{ title: 'MATERIALS', subtitle: 'all targets met', rows: [{ label: '✓ Stocked up', value: '', note: `${Object.keys(targets).length} targets` }] }]
        const views = []
        for (let i = 0; i < below.length; i += 3) views.push({
            title: `MATERIALS · ${below.length} LOW`, subtitle: 'below your targets',
            rows: below.slice(i, i + 3).map(({ m, target }) => ({ label: pretty(m.label), value: `${m.count}/${target}`, short: `${m.count}/${target}`, note: `${m.category ? `${m.category} · ` : ''}need ${target - m.count} more` })),
        })
        return views
    }
}

class ShipApp extends GameApp {
    static title = 'Ship'
    static description = 'Hull, fuel, cargo hold, jump range and rebuy for your current ship'
    build() {
        const g = this.game, s = g.ship
        if (!s.type) return []
        return [{
            title: (s.name || s.type).toUpperCase(), subtitle: `${s.type}${s.ident ? ` · ${s.ident}` : ''}`,
            rows: [
                { label: 'Hull', value: g.hullPercent() != null ? `${Math.round(g.hullPercent())}%` : '?', short: `${Math.round(g.hullPercent() ?? 0)}%`, note: `rebuy ${s.rebuy ? fmt(s.rebuy) : '?'} cr` },
                { label: 'Fuel', value: g.fuelPercent() != null ? `${Math.round(g.fuelPercent())}%` : '?', note: fuelLine(g) + (s.maxJump ? ` · jump ${s.maxJump.toFixed(1)} ly` : '') },
                { label: 'Cargo', value: s.cargoCap ? `${g.cargoCount}/${s.cargoCap}` : `${g.cargoCount}`, note: g.cargo.length ? g.cargo.slice(0, 3).map(c => `${c.label} ${c.count}`).join(' · ') : 'hold empty' },
            ],
        }]
    }
}

class CarrierApp extends GameApp {
    static title = 'Fleet carrier'
    static description = 'Your carrier: jump countdown, tritium and balance'
    static live = true
    build() {
        const c = this.game.carrier
        if (!c) return [{ title: 'FLEET CARRIER', subtitle: '', rows: [{ label: 'No carrier data', value: '', note: 'Open the carrier management screen once' }] }]
        const rows = []
        if (c.jump) rows.push({ label: 'Jump', value: left(c.jump.departure), short: left(c.jump.departure), note: `to ${c.jump.system}${c.jump.body ? ` (${c.jump.body})` : ''}` })
        rows.push({ label: 'Tritium', value: c.fuel != null ? `${c.fuel} t` : '?', short: `${c.fuel ?? '?'}t`, note: 'in the fuel tank' })
        rows.push({ label: 'Balance', value: c.balance != null ? fmt(c.balance) : '?', note: 'carrier bank' })
        return [{ title: (c.name ?? 'FLEET CARRIER').toUpperCase(), subtitle: c.callsign ?? '', rows }]
    }
}

class GalnetApp extends GameApp {
    static title = 'Galnet'
    static description = 'The latest Galnet news; tap for the next article'
    build() {
        return this.game.galnet.map(a => ({ title: 'GALNET', subtitle: `${a.title} · ${a.date ?? ''}`, rows: [], text: a.body, short: a.title }))
    }
}

class CrimeApp extends GameApp {
    static title = 'Crime'
    static description = 'Your legal status here, fines and bounties, and the nearest Interstellar Factors'
    async build() {
        const g = this.game
        if (!g.system) return []
        const rows = [{ label: 'Status', value: g.legal.toUpperCase(), short: g.legal.toUpperCase(), note: g.wanted() ? 'you are wanted or fined here' : 'clean in this system' }]
        for (const c of g.crimes.slice(0, 1)) rows.push({ label: c.faction, value: fmt(c.bounty || c.fine), note: `${c.bounty ? 'bounty' : 'fine'} · ${c.crime}` })
        const f = await g.factors()
        if (f) rows.push({ label: 'Interstellar Factors', value: `${Math.round(f.distance)} ly`, note: `${f.station}, ${f.system} · ${Math.round(f.ls)} ls from star` })
        return [{ title: `LEGAL · ${g.system.toUpperCase()}`, subtitle: '', rows }]
    }
}

// Picks the app that fits what you're doing right now
class AutoApp {
    static title = 'Auto (follows what you\'re doing)'
    static description = 'Wanted → Crime · docked → Market · route plotted → Route · in the SRV or on foot → Exploration · missions active → Missions · otherwise Ship'
    static live = true
    index = 0
    constructor(shared) {
        this.shared = shared
        this.apps = {}
        this.current = null
    }
    get views() { return this.apps[this.current]?.views ?? [{ title: 'AUTO', subtitle: 'waiting for Elite', rows: [] }] }
    choose() {
        const g = this.shared.game, ctx = g.elite?.contexts ?? []
        if (g.wanted()) return 'crime'
        if (g.docked) return 'market'
        if (g.route.length) return 'route'
        if (ctx.includes('srv') || ctx.includes('foot') || ctx.includes('gui.fss') || ctx.includes('gui.saa')) return 'exploration'
        if (Object.keys(g.missions).length) return 'missions'
        return 'ship'
    }
    async update() {
        const id = this.choose()
        if (id !== this.current) { this.current = id; this.index = 0 }
        const app = (this.apps[id] ??= createApp(id, this.shared))
        await app.update()
        this.index = app.index
    }
    tap() { this.apps[this.current]?.tap(); this.index = this.apps[this.current]?.index ?? 0 }
}

export const ELITE_APPS = { auto: AutoApp, market: MarketApp, route: RouteApp, exploration: ExplorationApp, missions: MissionsApp, materials: MaterialsApp, ship: ShipApp, carrier: CarrierApp, galnet: GalnetApp, crime: CrimeApp }
