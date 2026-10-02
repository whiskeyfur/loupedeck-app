// Microapps: small live apps on a device's spare screens (a Loupedeck's
// side strips, the Galleon's top screen) that follow the game.
//
// An app builds "views" (a title, a few rows, a footer) from game data; the
// surface draws the current view to fit: a table on a big screen, a compact
// rotated card on a 60px strip. Tapping the surface shows the next view.
import { createCanvas } from 'canvas'

const ORANGE = '#ff7700', DIM = '#5a2a00', HOT = '#ffd9a8', BG = '#050302', BLUE = '#5fc8ff'
const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'

const fmt = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 10000 ? `${(n / 1000).toFixed(1)}K` : n.toLocaleString('en-US')
const pretty = name => name.replace(/^\$|_name;$/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase())
const ago = iso => {
    if (!iso) return ''
    const h = (Date.now() - Date.parse(iso)) / 3.6e6
    return h < 1 ? 'just now' : h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`
}

function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = max
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 7)
}

class MarketApp {
    static title = 'Market'
    static description = 'Where to sell your cargo, and trade ideas from the station you\'re docked at'
    views = [{ title: 'MARKET', subtitle: 'waiting for Elite', rows: [], footer: '' }]
    index = 0

    constructor(market) {
        this.market = market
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

export const APPS = { auto: AutoApp, market: MarketApp, route: RouteApp, exploration: ExplorationApp, missions: MissionsApp, materials: MaterialsApp, ship: ShipApp, carrier: CarrierApp, galnet: GalnetApp, crime: CrimeApp }
export const appList = () => Object.entries(APPS).map(([id, A]) => ({ id, title: A.title, description: A.description }))
export const isLive = app => Boolean(app?.constructor.live)

export function createApp(id, shared) {
    const A = APPS[id]
    if (!A) return null
    return A === MarketApp ? new A(shared.market) : new A(shared)
}

// A short pop-up over a surface: { text, sub, level: 'alert' | 'good' | 'info' }
export function renderToast(toast, w, h) {
    const c = createCanvas(w, h), ctx = c.getContext('2d')
    const color = toast.level === 'alert' ? '#ff3030' : toast.level === 'good' ? '#30d060' : ORANGE
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h)
    if (w < 120) {
        ctx.translate(0, h); ctx.rotate(-Math.PI / 2)
        ;[w, h] = [h, w]
    }
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, h * 0.12); ctx.fillRect(0, h * 0.88, w, h * 0.12)
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    fit(ctx, toast.text, HUD, h * 0.42, w * 0.92)
    ctx.fillText(toast.text, w / 2, toast.sub ? h * 0.42 : h / 2)
    if (toast.sub) { ctx.fillStyle = HOT; fit(ctx, toast.sub, MONO, h * 0.14, w * 0.9, 'normal'); ctx.fillText(toast.sub, w / 2, h * 0.7) }
    return c
}

// Draw an app's current view on a surface of w x h
export function renderApp(app, w, h) {
    const view = app.views[app.index] ?? app.views[0]
    const count = app.views.length > 1 ? `${app.index + 1}/${app.views.length}` : ''
    return w < 120 ? renderStrip(view, w, h, count) : renderPanel(view, w, h, count)
}

function renderPanel(view, w, h, count) {
    const c = createCanvas(w, h), ctx = c.getContext('2d')
    ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h)
    const head = h * 0.16
    ctx.fillStyle = ORANGE; ctx.fillRect(0, 0, w, head)
    ctx.fillStyle = BG; ctx.textBaseline = 'middle'
    fit(ctx, view.title, HUD, head * 0.7, w * 0.82)
    ctx.fillText(view.title, w * 0.03, head / 2)
    if (count) { ctx.textAlign = 'right'; fit(ctx, count, MONO, head * 0.45, w * 0.12, 'normal'); ctx.fillText(count, w * 0.97, head / 2); ctx.textAlign = 'left' }
    ctx.fillStyle = HOT
    fit(ctx, view.subtitle ?? '', HUD, h * 0.06, w * 0.94, 'normal')
    ctx.fillText(view.subtitle ?? '', w * 0.03, head + h * 0.06)
    if (view.text) {
        // A paragraph (Galnet): word-wrapped under the subtitle
        ctx.fillStyle = HOT
        const size = Math.round(h * 0.055)
        ctx.font = `${size}px ${MONO}`
        const words = view.text.split(' '), lines = []
        let line = ''
        for (const word of words) {
            if (ctx.measureText(line + ' ' + word).width > w * 0.94 && line) { lines.push(line); line = word } else line = line ? line + ' ' + word : word
        }
        if (line) lines.push(line)
        lines.slice(0, Math.floor((h * 0.72) / (size * 1.3))).forEach((l, i) => ctx.fillText(l, w * 0.03, head + h * 0.15 + i * size * 1.3))
        return c
    }
    const rows = view.rows.length ? view.rows : [{ label: view.empty ?? '', value: '', note: '' }]
    const rowH = (h * 0.63) / 3
    rows.slice(0, 3).forEach((r, i) => {
        const y = head + h * 0.12 + i * rowH
        ctx.strokeStyle = DIM; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(w * 0.03, y + rowH - 2); ctx.lineTo(w * 0.97, y + rowH - 2); ctx.stroke()
        ctx.fillStyle = ORANGE
        fit(ctx, r.label, HUD, rowH * 0.42, w * 0.55)
        ctx.fillText(r.label, w * 0.03, y + rowH * 0.32)
        if (r.value) { ctx.fillStyle = BLUE; ctx.textAlign = 'right'; fit(ctx, r.value, HUD, rowH * 0.5, w * 0.38); ctx.fillText(r.value, w * 0.97, y + rowH * 0.34); ctx.textAlign = 'left' }
        ctx.fillStyle = HOT
        fit(ctx, r.note ?? '', MONO, rowH * 0.22, w * 0.94, 'normal')
        ctx.fillText(r.note ?? '', w * 0.03, y + rowH * 0.74)
    })
    ctx.fillStyle = DIM
    fit(ctx, view.footer ?? '', MONO, h * 0.04, w * 0.94, 'normal')
    ctx.fillText(view.footer ?? '', w * 0.03, h * 0.96)
    return c
}

// A 60px-wide strip: the card is drawn sideways (read with your head tilted left)
function renderStrip(view, w, h, count) {
    const W = h, H = w // landscape card
    const card = createCanvas(W, H), ctx = card.getContext('2d')
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = ORANGE; ctx.fillRect(0, 0, 4, H)
    ctx.textBaseline = 'middle'
    const top = view.rows[0] ?? (view.short ? { label: view.short, note: '' } : null)
    ctx.fillStyle = ORANGE
    fit(ctx, view.title, HUD, H * 0.3, W * 0.62)
    ctx.fillText(view.title, 10, H * 0.24)
    if (top?.short || top?.value) {
        const v = top.short ?? top.value
        ctx.fillStyle = BLUE; ctx.textAlign = 'right'
        fit(ctx, v, HUD, H * 0.55, W * 0.34)
        ctx.fillText(v, W - 6, H * 0.4)
        ctx.textAlign = 'left'
    }
    ctx.fillStyle = HOT
    const note = top ? `${top.label} · ${top.note ?? ''}` : view.empty ?? view.subtitle ?? ''
    fit(ctx, note, MONO, H * 0.2, W - 16, 'normal')
    ctx.fillText(note, 10, H * 0.76)
    if (count) { ctx.fillStyle = DIM; fit(ctx, count, MONO, H * 0.18, 40, 'normal'); ctx.fillText(count, 10, H * 0.5) }
    const c = createCanvas(w, h), out = c.getContext('2d')
    out.translate(0, h)
    out.rotate(-Math.PI / 2)
    out.drawImage(card, 0, 0)
    return c
}
