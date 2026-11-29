// Microapps: small live apps on a device's spare screens (a Loupedeck's
// side strips, the Galleon's top screen) that follow the game.
//
// An app builds "views" (a title, a few rows, a footer) from game data; the
// surface draws the current view to fit: a table on a big screen, a compact
// rotated card on a 60px strip. Tapping the surface shows the next view.
import { createCanvas } from 'canvas'

// Colours of the game being drawn for (themes.js); set per render
let ORANGE = '#ff7700', DIM = '#5a2a00', HOT = '#ffd9a8', BG = '#050302', BLUE = '#5fc8ff'
function usePalette(t) { if (t) ({ main: ORANGE, dim: DIM, hot: HOT, bg: BG, accent: BLUE } = t) }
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

// Apps come from the game modules (modules/*/apps.js) plus the core ones below.
// Each app class has static title, description, optional static live (redraw
// every few seconds) and is built with the shared services it needs.
const REGISTRY = {} // app id -> { App, module }

export function registerApps(module, apps) {
    for (const [id, App] of Object.entries(apps)) REGISTRY[id] = { App, module }
}

// Apps from the given modules ('core' is always included)
export const appList = (modules = null) => Object.entries(REGISTRY)
    .filter(([, r]) => r.module === 'core' || !modules || modules.includes(r.module))
    .map(([id, r]) => ({ id, title: r.App.title, description: r.App.description, module: r.module }))
export const isLive = app => Boolean(app?.constructor.live)

// Which module an app comes from ('core', 'elite', 'eve')
export const appModule = id => REGISTRY[id]?.module ?? null

export function createApp(id, shared) {
    const r = REGISTRY[id]
    return r ? new r.App(shared) : null
}

export { fmt, pretty, ago, fit }

// ---- core apps (no game needed) ----

class ClockApp {
    static title = 'Clock'
    static description = 'Local time and date'
    static live = true
    index = 0
    views = []
    async update() {
        const d = new Date()
        this.views = [{ title: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), subtitle: d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), rows: [], short: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }]
    }
    tap() {}
}
// Which way a phone or tablet is turned, as the device reports it: angle,
// portrait or landscape, upside down, screen size, and which profile it's on
class OrientationApp {
    static title = 'Device orientation'
    static description = 'Which way a phone or tablet is turned (angle, screen size, profile in use)'
    static live = true
    index = 0
    views = []
    constructor(shared) { this.shared = shared }
    async update() {
        const d = this.shared.device?.()
        if (!d?.screen) {
            this.views = [{ title: 'ORIENTATION', subtitle: d?.web ? 'waiting for the device' : 'only phones and tablets report this', rows: [], short: '—' }]
            return
        }
        const { w, h, angle = 0, dpr = 1 } = d.screen
        const way = w > h ? 'Landscape' : 'Portrait'
        const flipped = angle === 180 || angle === 270
        const arrow = { 0: '↑', 90: '←', 180: '↓', 270: '→' }[angle] ?? '?'
        this.views = [{
            title: `${arrow} ${way.toUpperCase()}${flipped ? ' (FLIPPED)' : ''}`, subtitle: d.name, short: `${angle}°`,
            rows: [
                { label: 'Angle', value: `${angle}°`, short: `${angle}°`, note: 'from the natural way up' },
                { label: 'Screen', value: `${Math.round(w)} × ${Math.round(h)}`, note: `${Math.round(w * dpr)} × ${Math.round(h * dpr)} pixels` },
                { label: 'Profile', value: d.orientation ?? '?', note: 'each orientation has its own pages' },
            ],
        }]
    }
    tap() {}
}

registerApps('core', { clock: ClockApp, orientation: OrientationApp })
// A short pop-up over a surface: { text, sub, level: 'alert' | 'good' | 'info' }
export function renderToast(toast, w, h, theme) {
    usePalette(theme)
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
export function renderApp(app, w, h, theme) {
    usePalette(theme)
    // An app can draw its own surface instead of filling in a view (mods/apps/bars)
    if (typeof app.draw === 'function') {
        const c = createCanvas(w, h)
        app.draw(c.getContext('2d'), w, h, theme)
        return c
    }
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
