// What every stat app is made of: the gauge, the numbers under it, and the
// helpers for printing bytes and rates. The apps themselves are one mod each
// (mods/apps/cpu, .../memory and so on); this is the part they share, and the
// leading underscore keeps the loader from treating it as a mod of its own.
import { systemStats } from '../../../system-stats.js'

const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'
export function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}
export const bytes = n => n == null ? '–' : n >= 1e12 ? `${(n / 1e12).toFixed(1)}T` : n >= 1e9 ? `${(n / 1e9).toFixed(1)}G` : n >= 1e6 ? `${(n / 1e6).toFixed(0)}M` : `${(n / 1e3).toFixed(0)}K`
export const rate = n => n == null ? '–' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB/s` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} KB/s` : `${Math.round(n)} B/s`
// Gauge colour: the theme's until it runs hot
export const level = (pct, t) => pct == null ? t.dim : pct >= 90 ? '#ff3030' : pct >= 70 ? '#ffb000' : t.main

export class StatApp {
    static live = true
    static display = true
    static min = [1, 1]
    static max = [3, 3]
    static size = [1, 1]
    constructor(record) { this.record = record; systemStats.use() }
    get d() { return systemStats.data }
    // [label, percent for the arc (or null), big value, small line]
    read() { return ['', null, '–', ''] }
    state() { return { display: true, sig: JSON.stringify(this.read()) } }
    press() { return {} }
    // Drawn inside a margin: on Loupedeck-style touch screens the dividers
    // between keys cover the edges of each key's picture
    draw(ctx, w, h, t) {
        const [label, pct, value, sub] = this.read()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        const m = Math.min(w, h) * 0.13, iw = w - 2 * m, ih = h - 2 * m
        const cx = w / 2, cy = m + ih * 0.52, r = Math.min(iw, ih) * 0.33
        ctx.lineCap = 'round'; ctx.lineWidth = Math.max(3, r * 0.16)
        ctx.strokeStyle = t.dim; ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke()
        if (pct != null) { ctx.strokeStyle = level(pct, t); ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * Math.max(0.01, Math.min(1, pct / 100)))); ctx.stroke() }
        ctx.lineCap = 'butt'
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillStyle = t.main; fit(ctx, label, HUD, ih * 0.15, iw * 0.9); ctx.fillText(label, cx, m + ih * 0.08)
        ctx.fillStyle = t.hot; fit(ctx, value, HUD, r * 0.66, r * 1.55); ctx.fillText(value, cx, cy)
        if (sub) { ctx.fillStyle = t.accent ?? t.hot; fit(ctx, sub, MONO, ih * 0.12, iw * 0.98, 'normal'); ctx.fillText(sub, cx, m + ih * 0.93) }
    }
}

// What a press opens by default (changeable per app in the editor)
export const MONITOR = proc => [{ type: 'command', command: `gnome-system-monitor ${proc}` }]
