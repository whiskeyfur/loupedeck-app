// Microapps: small live apps on a device's spare screens (a Loupedeck's
// side strips, the Galleon's top screen) that follow the game.
//
// An app builds "views" (a title, a few rows, a footer) from game data; the
// surface draws the current view to fit: a table on a big screen, a compact
// rotated card on a 60px strip. Tapping the surface shows the next view.
import { createCanvas } from 'canvas'

const ORANGE = '#ff7700', DIM = '#5a2a00', HOT = '#ffd9a8', BG = '#050302', BLUE = '#5fc8ff'
const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'

const fmt = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 10000 ? `${(n / 1000).toFixed(1)}K` : n.toLocaleString('en-US')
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

export const APPS = { market: MarketApp }
export const appList = () => Object.entries(APPS).map(([id, A]) => ({ id, title: A.title, description: A.description }))

export function createApp(id, shared) {
    const A = APPS[id]
    return A ? new A(shared.market) : null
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
    const top = view.rows[0]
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
