// Bars on a side strip: up to three gauges, each mapped to a named value
// (values.js for the desktop's own, or a game module's), with its own limits
// and its own direction.
//
// A strip is already three 60x90 slots, one per knob, so a bar takes a knob's
// place. Tapping the strip switches between the two: in knob mode the app
// yields the strip and the controller draws the knob labels exactly as it
// always has (sendCanvas), rather than this copying that drawing.
import { registerApps } from '../../../microapps.js'

export const MAX_BARS = 3
const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'

// A bar as the profile keeps it. `value` is a value id (mods.values); empty
// means the slot is unused.
export const emptyBar = () => ({ value: '', label: '', min: 0, max: 100, dir: 'v' })

function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}

// Shrink to fit, and when even the smallest size is too wide for a 60px strip
// (NETWORK DOWN (B/S) is), cut it short rather than let it run off the edge
function fitClip(ctx, text, family, max, width, weight = 'bold') {
    fit(ctx, text, family, max, width, weight)
    if (ctx.measureText(text).width <= width) return text
    let cut = text
    while (cut.length > 1 && ctx.measureText(`${cut}\u2026`).width > width) cut = cut.slice(0, -1)
    return `${cut}\u2026`
}

// What to print in the little space a slot has: percentages and small numbers
// whole, big ones shortened, so 12500000 B/s doesn't run off the strip
function short(n) {
    if (n == null) return '--'
    const a = Math.abs(n)
    if (a >= 1e9) return `${(n / 1e9).toFixed(1)}G`
    if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`
    if (a >= 1e4) return `${Math.round(n / 1e3)}K`
    if (a >= 100) return String(Math.round(n))
    if (a >= 10) return n.toFixed(a % 1 ? 1 : 0)
    return n.toFixed(a % 1 ? 1 : 0)
}

class BarsApp {
    static title = 'Bars'
    static description = 'Up to three gauges on the strip, each showing a value between limits you set. Tap the strip to switch between the knobs and the bars.'
    static live = true
    // The generic view machinery still wants these; this app draws itself
    index = 0
    views = [{ title: 'BARS', subtitle: '', rows: [], short: 'BARS' }]
    mode = 'bars'
    readings = []

    constructor(shared) { this.shared = shared }

    // The slots the user has filled in, in order
    bars() {
        return (this.shared.bars?.() ?? []).slice(0, MAX_BARS).filter(b => b?.value)
    }

    // Knob mode hands the strip back; the controller then draws the knobs
    yieldsStrip() { return this.mode === 'knobs' }
    tap() { this.mode = this.mode === 'knobs' ? 'bars' : 'knobs' }

    async update() {
        this.readings = this.bars().map(b => {
            const raw = this.shared.valueOf?.(b.value) ?? null
            const min = Number(b.min) || 0
            const max = Number(b.max)
            const span = (Number.isFinite(max) ? max : 100) - min
            return {
                bar: b,
                raw,
                label: (b.label || this.shared.labelOf?.(b.value) || b.value).toUpperCase(),
                // Where the bar sits between its limits, 0..1; null when the
                // value isn't there (the game isn't running, say)
                fill: raw == null || span <= 0 ? null : Math.max(0, Math.min(1, (raw - min) / span)),
            }
        })
        this.views = [{ title: 'BARS', subtitle: this.readings.map(r => r.label).join(' · '), rows: [], short: 'BARS' }]
    }

    draw(ctx, w, h, theme) {
        const t = theme ?? {}
        const main = t.main ?? '#ff7700', dim = t.dim ?? '#5a2a00', hot = t.hot ?? '#ffd9a8', bg = t.bg ?? '#050302'
        ctx.fillStyle = bg
        ctx.fillRect(0, 0, w, h)
        if (!this.readings.length) {
            ctx.fillStyle = dim
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            fit(ctx, 'NO BARS SET', HUD, h * 0.035, w * 0.9)
            ctx.fillText('NO BARS SET', w / 2, h / 2)
            return
        }
        const slot = h / this.readings.length
        this.readings.forEach((r, i) => {
            ctx.save()
            ctx.translate(0, i * slot)
            this.drawSlot(ctx, w, slot, r, { main, dim, hot })
            ctx.restore()
            if (i) { ctx.fillStyle = dim; ctx.fillRect(w * 0.15, i * slot, w * 0.7, 1) }
        })
    }

    // One gauge in its slot: name, the bar, the reading
    drawSlot(ctx, w, h, r, c) {
        const pad = Math.max(3, w * 0.1)
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        // Name along the top
        ctx.fillStyle = c.main
        ctx.fillText(fitClip(ctx, r.label, HUD, h * 0.17, w - 2 * pad), w / 2, pad + h * 0.08)
        // Reading along the bottom
        ctx.fillStyle = r.fill == null ? c.dim : c.hot
        fit(ctx, short(r.raw), MONO, h * 0.2, w - 2 * pad, 'normal')
        ctx.fillText(short(r.raw), w / 2, h - pad - h * 0.09)

        const top = pad + h * 0.2, bottom = h - pad - h * 0.22
        if (r.bar.dir === 'h') {
            const bh = Math.max(6, (bottom - top) * 0.42)
            const y = (top + bottom) / 2 - bh / 2, bw = w - 2 * pad
            ctx.fillStyle = c.dim
            ctx.fillRect(pad, y, bw, bh)
            if (r.fill != null) { ctx.fillStyle = c.main; ctx.fillRect(pad, y, bw * r.fill, bh) }
            ctx.strokeStyle = c.main
            ctx.lineWidth = 1
            ctx.strokeRect(pad + 0.5, y + 0.5, bw - 1, bh - 1)
        } else {
            const bw = Math.max(8, w * 0.34)
            const x = w / 2 - bw / 2, bh = bottom - top
            ctx.fillStyle = c.dim
            ctx.fillRect(x, top, bw, bh)
            // Fills upwards, the way a tank or a meter reads
            if (r.fill != null) { ctx.fillStyle = c.main; ctx.fillRect(x, top + bh * (1 - r.fill), bw, bh * r.fill) }
            ctx.strokeStyle = c.main
            ctx.lineWidth = 1
            ctx.strokeRect(x + 0.5, top + 0.5, bw - 1, bh - 1)
        }
    }
}

registerApps('core', { bars: BarsApp })

export { BarsApp }
