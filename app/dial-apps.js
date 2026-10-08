// Dial apps: apps that own the CT's round screen under the big dial, the way
// microapps own the side strips and button apps own a block of keys.
//
// The dial is one round 240 x 240 screen with a touch surface, so these apps
// draw themselves rather than filling in rows of a table like a microapp does.
// An app answers:
//   draw(ctx, size, theme)   paint the round screen (size x size)
//   update()                 optional, refresh whatever it shows
//   tap(x, y)                optional, a touch at those screen coordinates ->
//                            { label, actions } to run, or null
// and declares static title, description, optional live (redrawn on a timer),
// optional seconds (redrawn every second rather than every fifteen), and
// optional config (settings the editor collects, like a button app's).
//
// Games add their own in modules/<game>/dial-apps.js.

const REGISTRY = {} // type -> { App, module }

export function registerDialApps(module, apps) {
    for (const [type, App] of Object.entries(apps)) REGISTRY[type] = { App, module }
}

// The apps available for a game ('core' ones always)
export const dialAppList = (modules = null) => Object.entries(REGISTRY)
    .filter(([, r]) => r.module === 'core' || !modules || modules.includes(r.module))
    .map(([type, r]) => ({ type, title: r.App.title, description: r.App.description, config: r.App.config ?? null, wedges: Boolean(r.App.wedges), module: r.module }))

export const dialAppDef = type => {
    const r = REGISTRY[type]
    if (!r) return null
    const A = r.App
    return { App: A, module: r.module, title: A.title, description: A.description, live: Boolean(A.live), seconds: Boolean(A.seconds), wedges: Boolean(A.wedges), config: A.config ?? null }
}

export function createDialApp(record, shared = {}) {
    const r = REGISTRY[record?.type]
    return r ? new r.App(record, shared) : null
}

const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'
const TAU = Math.PI * 2
const TOP = -Math.PI / 2

// Where a touch landed on the round screen: the angle clockwise from the top
// (0 .. 1 of the way round) and how far out it was (0 at the centre, 1 at the
// rim). Returns null for a touch outside the face.
export function dialPoint(x, y, size) {
    const r = size / 2
    const dx = x - r, dy = y - r
    const dist = Math.hypot(dx, dy) / r
    if (dist > 1.08) return null
    let angle = (Math.atan2(dy, dx) - TOP) / TAU
    angle -= Math.floor(angle)
    return { angle, dist }
}

// A round face with a rim, as every dial app starts
export function face(ctx, size, theme, { rim = true } = {}) {
    const r = size / 2
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, size, size)
    ctx.fillStyle = theme.bg ?? '#050302'
    ctx.beginPath()
    ctx.arc(r, r, r, 0, TAU)
    ctx.fill()
    if (!rim) return
    ctx.strokeStyle = theme.dim ?? '#5a2a00'
    ctx.lineWidth = Math.max(2, size * 0.012)
    ctx.beginPath()
    ctx.arc(r, r, r - ctx.lineWidth, 0, TAU)
    ctx.stroke()
}

function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}

// ---- Clock: an analogue face ----

class ClockDial {
    static title = 'Clock (analogue)'
    static description = 'An analogue clock on the dial, with the date under the hands'
    static live = true
    static config = [
        { key: 'seconds', label: 'Second hand', type: 'checkbox' },
        { key: 'date', label: 'Show the date', type: 'checkbox', default: true },
    ]

    constructor(record) { this.record = record }
    get cfg() { return this.record?.config ?? {} }
    // A second hand has to be redrawn every second; without one, every fifteen
    get wantsSeconds() { return Boolean(this.cfg.seconds) }

    draw(ctx, size, theme) {
        const r = size / 2
        const now = new Date()
        face(ctx, size, theme)
        // Hour ticks, longer at the quarters
        for (let i = 0; i < 12; i++) {
            const a = TOP + (i / 12) * TAU
            const quarter = i % 3 === 0
            const outer = r * 0.9, inner = r * (quarter ? 0.78 : 0.84)
            ctx.strokeStyle = quarter ? (theme.main ?? '#ff7700') : (theme.dim ?? '#5a2a00')
            ctx.lineWidth = Math.max(1, size * (quarter ? 0.018 : 0.01))
            ctx.beginPath()
            ctx.moveTo(r + Math.cos(a) * inner, r + Math.sin(a) * inner)
            ctx.lineTo(r + Math.cos(a) * outer, r + Math.sin(a) * outer)
            ctx.stroke()
        }
        if (this.cfg.date !== false) {
            ctx.fillStyle = theme.hot ?? '#ffd9a8'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            fit(ctx, now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), MONO, size * 0.075, size * 0.5, 'normal')
            ctx.fillText(now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), r, r + size * 0.22)
        }
        const hand = (turns, length, width, color) => {
            const a = TOP + turns * TAU
            ctx.strokeStyle = color
            ctx.lineWidth = Math.max(2, size * width)
            ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(r - Math.cos(a) * r * 0.1, r - Math.sin(a) * r * 0.1)
            ctx.lineTo(r + Math.cos(a) * r * length, r + Math.sin(a) * r * length)
            ctx.stroke()
        }
        const h = now.getHours() % 12, m = now.getMinutes(), s = now.getSeconds()
        hand((h + m / 60) / 12, 0.5, 0.035, theme.hot ?? '#ffd9a8')
        hand((m + s / 60) / 60, 0.72, 0.025, theme.hot ?? '#ffd9a8')
        if (this.wantsSeconds) hand(s / 60, 0.8, 0.012, theme.accent ?? '#5fc8ff')
        ctx.fillStyle = theme.main ?? '#ff7700'
        ctx.beginPath()
        ctx.arc(r, r, Math.max(2, size * 0.022), 0, TAU)
        ctx.fill()
    }
}

// ---- Wedges: the dial as one to four buttons ----

export const MAX_WEDGES = 4

class WedgeDial {
    static title = 'Wedges (buttons)'
    static description = 'Splits the dial into one, two, three or four wedges, each with its own label and actions'
    static wedges = true // the editor offers a wedge editor for it
    static config = [{ key: 'holdMs', label: 'Hold after', type: 'ms', default: 600 }]

    constructor(record) { this.record = record }
    get list() {
        const wedges = this.record?.config?.wedges ?? []
        const count = Math.max(1, Math.min(MAX_WEDGES, Number(this.record?.config?.count) || wedges.length || 2))
        return Array.from({ length: count }, (_, i) => wedges[i] ?? {})
    }

    // Which wedge a point falls in: they start at the top and go clockwise
    wedgeAt(x, y, size) {
        const point = dialPoint(x, y, size)
        if (!point) return -1
        const count = this.list.length
        // With more than one, the first wedge is centred on the top, so its
        // divider lines don't land where a label wants to be
        const turned = count > 1 ? point.angle + 0.5 / count : point.angle
        return Math.floor((turned - Math.floor(turned)) * count)
    }

    draw(ctx, size, theme) {
        const r = size / 2
        face(ctx, size, theme)
        const list = this.list
        const count = list.length
        const offset = count > 1 ? -0.5 / count : 0
        list.forEach((wedge, i) => {
            const from = TOP + (i / count + offset) * TAU
            const to = TOP + ((i + 1) / count + offset) * TAU
            const mid = (from + to) / 2
            const color = /^#[0-9a-f]{6}$/i.test(wedge.color ?? '') ? wedge.color : (theme.main ?? '#ff7700')
            // A tinted slice, so each wedge reads as its own button
            ctx.save()
            ctx.globalAlpha = 0.22
            ctx.fillStyle = color
            ctx.beginPath()
            ctx.moveTo(r, r)
            ctx.arc(r, r, r * 0.94, from, to)
            ctx.closePath()
            ctx.fill()
            ctx.restore()
            // Its label, out towards the rim
            const label = String(wedge.label ?? `${i + 1}`)
            ctx.save()
            ctx.translate(r + Math.cos(mid) * r * (count === 1 ? 0 : 0.52), r + Math.sin(mid) * r * (count === 1 ? 0 : 0.52))
            ctx.fillStyle = theme.hot ?? '#ffd9a8'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            fit(ctx, label, HUD, size * (count > 2 ? 0.1 : 0.12), size * 0.38)
            ctx.fillText(label, 0, 0)
            ctx.restore()
        })
        // Divider lines between them
        if (count > 1) {
            ctx.strokeStyle = theme.main ?? '#ff7700'
            ctx.lineWidth = Math.max(1, size * 0.008)
            for (let i = 0; i < count; i++) {
                const a = TOP + (i / count + offset) * TAU
                ctx.beginPath()
                ctx.moveTo(r, r)
                ctx.lineTo(r + Math.cos(a) * r * 0.94, r + Math.sin(a) * r * 0.94)
                ctx.stroke()
            }
        }
    }

    // Which wedge was touched, and what it does on a tap and on being held
    tap(x, y, size) {
        const i = this.wedgeAt(x, y, size)
        if (i < 0) return null
        const wedge = this.list[i] ?? {}
        return {
            index: i,
            label: String(wedge.label ?? `Wedge ${i + 1}`),
            press: wedge.actions?.press ?? [],
            hold: wedge.actions?.hold ?? [],
            holdMs: Math.max(200, Number(this.record?.config?.holdMs) || 600),
        }
    }
}

registerDialApps('core', { clock: ClockDial, wedges: WedgeDial })
