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

export const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'
export const TAU = Math.PI * 2
export const TOP = -Math.PI / 2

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

export function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}

// ---- Clock: an analogue face ----

