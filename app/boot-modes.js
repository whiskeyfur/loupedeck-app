// The boot sequences for the SRV, on foot and the fighter, each with its own
// look (the ship's cockpit boot is in boot.js):
//   SRV      radar sweep and terrain grid in amber; keys are uncovered by a scan
//            line sweeping left to right across the deck
//   on foot  suit visor: an iris opens on a hex grid in suit blue, vitals fill
//            up; keys open from the centre of the deck outwards
//   fighter  telepresence: static, "ACQUIRING SIGNAL", a rolling picture that
//            locks in; keys resolve out of the noise
//
// modeFrames() yields one frame at a time:
//   { panel: canvas | null, keys: { index: canvas }, strips: { left, right } | null, dial: canvas | null }
import { createCanvas } from 'canvas'

const MONO = '"JetBrains Mono"', HUD = '"Nimbus Sans Narrow"'
const THEMES = {
    srv: { main: '#ffae00', dim: '#4a3200', hot: '#fff0c0', bg: '#060400', accent: '#9cff5a' },
    foot: { main: '#7fd8ff', dim: '#123848', hot: '#e8f8ff', bg: '#02070a', accent: '#ffffff' },
    fighter: { main: '#ff7700', dim: '#3a1c00', hot: '#ffd9a8', bg: '#050302', accent: '#5fc8ff' },
}

const canvas = (w, h, bg) => {
    const c = createCanvas(w, h), ctx = c.getContext('2d')
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h) }
    return [c, ctx]
}

function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = max
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 7)
}

function scan(ctx, w, h, alpha = 0.25) {
    ctx.fillStyle = `rgba(0,0,0,${alpha})`
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1)
}

function noise(w, h, amount = 1, tint = [255, 255, 255]) {
    const [c, ctx] = canvas(w, h)
    const img = ctx.createImageData(w, h)
    for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255 * amount
        img.data[i] = v * tint[0] / 255; img.data[i + 1] = v * tint[1] / 255; img.data[i + 2] = v * tint[2] / 255; img.data[i + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
    return c
}

// ---- what a waiting key shows, per mode ----

function radarKey(size, f, t) {
    const [c, ctx] = canvas(size, size, t.bg)
    const cx = size / 2, cy = size / 2
    ctx.strokeStyle = t.dim; ctx.lineWidth = 1
    for (const r of [0.15, 0.3, 0.45]) { ctx.beginPath(); ctx.arc(cx, cy, size * r, 0, Math.PI * 2); ctx.stroke() }
    ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(size, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, size); ctx.stroke()
    const a = f * 0.4
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.48)
    g.addColorStop(0, t.main); g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.globalAlpha = 0.55
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, size * 0.48, a - 0.6, a); ctx.closePath(); ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = t.main; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * size * 0.48, cy + Math.sin(a) * size * 0.48); ctx.stroke()
    return c
}

function hexKey(size, f, t, phase) {
    const [c, ctx] = canvas(size, size, t.bg)
    const r = size / 7, h = r * Math.sqrt(3)
    ctx.lineWidth = 1
    for (let row = -1; row < size / h + 1; row++) for (let col = -1; col < size / (r * 1.5) + 1; col++) {
        const x = col * r * 1.5, y = row * h + (col % 2 ? h / 2 : 0)
        const pulse = (Math.sin(f * 0.3 + col * 0.7 + row * 0.5 + phase) + 1) / 2
        ctx.strokeStyle = pulse > 0.85 ? t.main : t.dim
        ctx.beginPath()
        for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k; ctx[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92) }
        ctx.closePath(); ctx.stroke()
    }
    return c
}

function staticKey(size, f, t) {
    const c = noise(size, size, 0.55 + Math.random() * 0.3, [255, 190, 120])
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    const y = (f * 7) % size
    ctx.fillRect(0, y, size, size * 0.12)
    return c
}

// ---- how a key turns into its real image, per mode (t from 0 to 1) ----

function sweepReveal(real, pre, t, theme) {
    const s = real.width, x = s * t
    const [c, ctx] = canvas(s, s)
    ctx.drawImage(pre, 0, 0)
    ctx.drawImage(real, 0, 0, x, s, 0, 0, x, s)
    ctx.fillStyle = theme.accent
    ctx.fillRect(x - 2, 0, 3, s)
    ctx.globalAlpha = 0.35
    ctx.fillRect(x - 10, 0, 8, s)
    ctx.globalAlpha = 1
    return c
}

function irisReveal(real, pre, t, theme) {
    const s = real.width, r = s * 0.75 * t
    const [c, ctx] = canvas(s, s)
    ctx.drawImage(pre, 0, 0)
    ctx.save()
    ctx.beginPath(); ctx.arc(s / 2, s / 2, r, 0, Math.PI * 2); ctx.clip()
    ctx.drawImage(real, 0, 0)
    ctx.restore()
    ctx.strokeStyle = theme.main; ctx.lineWidth = 3
    ctx.beginPath(); ctx.arc(s / 2, s / 2, r, 0, Math.PI * 2); ctx.stroke()
    return c
}

function signalReveal(real, pre, t) {
    const s = real.width
    const [c, ctx] = canvas(s, s, '#000')
    // The picture rolls and steadies as the signal locks
    const roll = (1 - t) ** 2 * s * 0.6
    ctx.drawImage(real, 0, roll); ctx.drawImage(real, 0, roll - s)
    ctx.globalAlpha = (1 - t) * 0.9
    ctx.drawImage(pre, 0, 0)
    ctx.globalAlpha = 1
    return c
}

// ---- the big screen, per mode ----

function* srvPanel(w, h, info, t) {
    const lines = info.lines
    const total = 60
    for (let f = 0; f < total; f++) {
        const [c, ctx] = canvas(w, h, t.bg)
        // Terrain grid receding to the horizon
        ctx.strokeStyle = t.dim; ctx.lineWidth = 1
        const horizon = h * 0.45
        for (let i = 0; i < 12; i++) { const y = horizon + (h - horizon) * ((i + (f % 6) / 6) / 12) ** 2; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke() }
        for (let i = -10; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(w / 2 + i * w * 0.02, horizon); ctx.lineTo(w / 2 + i * w * 0.15, h); ctx.stroke() }
        // Radar on the right
        const r = Math.min(w, h) * 0.32, cx = w - r - w * 0.05, cy = h * 0.42
        ctx.fillStyle = t.bg; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = t.dim
        for (const k of [0.33, 0.66, 1]) { ctx.beginPath(); ctx.arc(cx, cy, r * k, 0, Math.PI * 2); ctx.stroke() }
        const a = f * 0.22
        ctx.strokeStyle = t.main; ctx.lineWidth = 3
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); ctx.stroke()
        for (let b = 0; b < 4; b++) { const ba = b * 1.7 + 0.5, br = r * (0.3 + b * 0.15); if (((a - ba) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) < 2) { ctx.fillStyle = t.accent; ctx.beginPath(); ctx.arc(cx + Math.cos(ba) * br, cy + Math.sin(ba) * br, 4, 0, Math.PI * 2); ctx.fill() } }
        // Title and the log, a line per sweep
        ctx.fillStyle = t.main
        ctx.textBaseline = 'middle'
        fit(ctx, info.title, HUD, h * 0.09, w * 0.5)
        ctx.fillText(info.title, w * 0.04, h * 0.1)
        const shown = Math.min(lines.length, Math.floor(f / 7))
        const lh = h * 0.075
        fit(ctx, 'WHEEL ASSEMBLY .. NOMINAL', MONO, lh * 0.75, w * 0.48, 'normal')
        lines.slice(0, shown).forEach(([label, status], i) => {
            ctx.fillStyle = t.hot; ctx.fillText(`${label}`, w * 0.04, h * 0.22 + i * lh)
            ctx.fillStyle = t.accent; ctx.fillText(status, w * 0.04 + ctx.measureText(label + '  ').width, h * 0.22 + i * lh)
        })
        if (f > 44) {
            ctx.fillStyle = t.main
            fit(ctx, `${info.sub} DEPLOYED`, HUD, h * 0.11, w * 0.9)
            ctx.textAlign = 'center'
            ctx.fillText(`${info.sub} DEPLOYED`, w / 2, h * 0.86)
            ctx.textAlign = 'left'
        }
        scan(ctx, w, h)
        yield [c, f >= 30]
    }
}

function* footPanel(w, h, info, t) {
    const total = 58
    const vitals = info.lines.slice(0, 4)
    for (let f = 0; f < total; f++) {
        const [c, ctx] = canvas(w, h, t.bg)
        const hex = hexKey(Math.max(w, h), f, t, 0)
        ctx.drawImage(hex, 0, 0)
        ctx.fillStyle = 'rgba(2,7,10,0.55)'; ctx.fillRect(0, 0, w, h)
        // Vitals as bars filling up
        const bw = w * 0.36, bh = h * 0.06
        vitals.forEach(([label, status], i) => {
            const y = h * 0.28 + i * bh * 2.2, fill = Math.min(1, Math.max(0, (f - 10 - i * 5) / 14))
            ctx.fillStyle = t.hot; ctx.textBaseline = 'bottom'
            fit(ctx, label, HUD, bh * 0.9, bw, 'normal')
            ctx.fillText(label, w * 0.06, y)
            ctx.strokeStyle = t.main; ctx.lineWidth = 1.5; ctx.strokeRect(w * 0.06, y + 2, bw, bh)
            ctx.fillStyle = t.main; ctx.fillRect(w * 0.06 + 2, y + 4, (bw - 4) * fill, bh - 4)
            if (fill >= 1) { ctx.fillStyle = t.accent; ctx.textBaseline = 'middle'; fit(ctx, status, MONO, bh * 0.8, w * 0.2, 'normal'); ctx.fillText(status, w * 0.06 + bw + 10, y + 2 + bh / 2) }
        })
        // Visor reticle
        const cx = w * 0.72, cy = h * 0.5, r = h * 0.3
        ctx.strokeStyle = t.main; ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(cx, cy, r, -0.3 + f * 0.05, 1.4 + f * 0.05); ctx.stroke()
        ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI - 0.3 + f * 0.05, Math.PI + 1.4 + f * 0.05); ctx.stroke()
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.12, 0, Math.PI * 2); ctx.stroke()
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = t.main
        fit(ctx, info.title, HUD, h * 0.09, w * 0.9)
        ctx.fillText(info.title, w / 2, h * 0.1)
        if (f > 40) { fit(ctx, info.sub, HUD, h * 0.08, r * 1.6); ctx.fillStyle = t.hot; ctx.fillText(info.sub, cx, cy + r + h * 0.08) }
        ctx.textAlign = 'left'
        // The visor iris opens at the start
        const iris = Math.min(1, f / 12)
        if (iris < 1) {
            ctx.fillStyle = '#000'
            ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.arc(w / 2, h / 2, Math.hypot(w, h) / 2 * iris, 0, Math.PI * 2, true); ctx.fill('evenodd')
        }
        scan(ctx, w, h, 0.15)
        yield [c, f >= 28]
    }
}

function* fighterPanel(w, h, info, t) {
    const total = 60
    for (let f = 0; f < total; f++) {
        let c, ctx
        if (f < 12) {
            c = noise(w, h, 0.8, [255, 200, 150]); ctx = c.getContext('2d')
        } else {
            ;[c, ctx] = canvas(w, h, t.bg)
            const lock = Math.min(1, (f - 12) / 30)
            // Signal bars
            const bars = 5, lit = Math.ceil(lock * bars)
            for (let i = 0; i < bars; i++) { ctx.fillStyle = i < lit ? t.main : t.dim; const bh = h * 0.08 * (i + 1); ctx.fillRect(w * 0.06 + i * w * 0.035, h * 0.55 - bh, w * 0.025, bh) }
            ctx.fillStyle = t.main; ctx.textBaseline = 'middle'
            const head = lock < 1 ? 'ACQUIRING SIGNAL' : info.title
            fit(ctx, head, HUD, h * 0.1, w * 0.6)
            ctx.fillText(head + (lock < 1 && f % 10 < 5 ? ' _' : ''), w * 0.3, h * 0.2)
            const shown = Math.floor(lock * info.lines.length)
            fit(ctx, 'MOTHERSHIP LINK ... OK', MONO, h * 0.06, w * 0.6, 'normal')
            info.lines.slice(0, shown).forEach(([label, status], i) => {
                ctx.fillStyle = t.hot; ctx.fillText(label, w * 0.3, h * 0.33 + i * h * 0.075)
                ctx.fillStyle = t.accent; ctx.fillText(status, w * 0.3 + ctx.measureText(label + '  ').width, h * 0.33 + i * h * 0.075)
            })
            if (f > 46) { ctx.textAlign = 'center'; ctx.fillStyle = t.main; fit(ctx, info.sub, HUD, h * 0.1, w * 0.9); ctx.fillText(info.sub, w / 2, h * 0.88); ctx.textAlign = 'left' }
            // Rolling, then steady
            if (lock < 1) {
                const roll = (1 - lock) * h
                const copy = createCanvas(w, h); copy.getContext('2d').drawImage(c, 0, 0)
                ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h)
                ctx.drawImage(copy, 0, roll % h); ctx.drawImage(copy, 0, (roll % h) - h)
                ctx.globalAlpha = (1 - lock) * 0.6; ctx.drawImage(noise(w, h, 0.7, [255, 200, 150]), 0, 0); ctx.globalAlpha = 1
            }
        }
        scan(ctx, w, h)
        yield [c, f >= 34]
    }
}

const MODES = {
    srv: { pre: radarKey, reveal: sweepReveal, order: k => k.col * 10 + k.row, panel: srvPanel, gap: 3, length: 8, strips: ['FUEL', 'HULL'] },
    foot: { pre: (s, f, t, k) => hexKey(s, f, t, k.index), reveal: irisReveal, order: (k, centre) => Math.hypot(k.col - centre[0], k.row - centre[1]), panel: footPanel, gap: 3, length: 8, strips: ['O2', 'SHIELD'] },
    fighter: { pre: staticKey, reveal: signalReveal, order: () => Math.random(), panel: fighterPanel, gap: 1, length: 10, strips: ['SIGNAL', 'LINK'] },
}

export const MODE_NAMES = Object.keys(MODES)

// A labelled bar for a side strip
function stripBar(w, h, level, label, t) {
    const [c, ctx] = canvas(w, h, t.bg)
    ctx.strokeStyle = t.dim; ctx.lineWidth = 2
    ctx.strokeRect(w * 0.3, h * 0.12, w * 0.4, h * 0.83)
    ctx.fillStyle = t.main
    const fill = h * 0.83 * level
    ctx.fillRect(w * 0.34, h * 0.95 - fill + 2, w * 0.32, Math.max(0, fill - 4))
    ctx.fillStyle = t.hot; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    fit(ctx, label, HUD, w * 0.3, w * 0.95)
    ctx.fillText(label, w / 2, h * 0.06)
    return c
}

// keys: [{ index, size, col, row }]; finals: index -> canvas of the real key
// panel: { w, h } for a separate screen, or null; strips: { h } or null; dial: true for the CT
export function* modeFrames(mode, { keys, finals, info, panel, strips, dial }) {
    const m = MODES[mode], t = THEMES[mode]
    const centre = [(Math.max(0, ...keys.map(k => k.col))) / 2, (Math.max(0, ...keys.map(k => k.row))) / 2]
    const order = [...keys].sort((a, b) => m.order(a, centre) - m.order(b, centre)).map(k => k.index)
    const pre = {}
    let start = null
    const panelGen = panel ? m.panel(panel.w, panel.h, info, t) : null
    // Without a separate screen, the keys show the mode's look for a while first
    const ownFrames = panel ? 0 : 26
    for (let f = 0; f < 400; f++) {
        let panelFrame = null, revealNow = f >= ownFrames
        if (panelGen) {
            const next = panelGen.next()
            if (!next.done) { [panelFrame, revealNow] = next.value }
        }
        if (revealNow && start === null) start = f
        const out = {}
        let done = 0
        for (const k of keys) {
            const slot = order.indexOf(k.index)
            const t0 = start === null ? Infinity : start + slot * m.gap
            if (f < t0) { if (f % 2 === 0) out[k.index] = pre[k.index] = m.pre(k.size, f, t, k); continue }
            const p = (f - t0 + 1) / m.length
            pre[k.index] ??= m.pre(k.size, f, t, k)
            if (p <= 1) out[k.index] = m.reveal(finals[k.index], pre[k.index], p, t)
            else if (p <= 1 + 1 / m.length) out[k.index] = finals[k.index]
            else done++
        }
        const level = start === null ? Math.min(1, f / Math.max(ownFrames, 30)) : 1
        const stripFrames = strips ? { left: stripBar(60, strips.h, level, m.strips[0], t), right: stripBar(60, strips.h, level * 0.9 + 0.1 * Math.random(), m.strips[1], t) } : null
        let dialFrame = null
        if (dial) {
            const [c, ctx] = canvas(240, 240, t.bg)
            ctx.drawImage(m.pre(240, f, t, { index: 0, col: 0, row: 0 }), 0, 0)
            ctx.fillStyle = t.main; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
            fit(ctx, info.emblem, HUD, 60, 200)
            if (start !== null) ctx.fillText(info.emblem, 120, 120)
            dialFrame = c
        }
        yield { panel: panelFrame, keys: out, strips: stripFrames, dial: dialFrame }
        if (done === keys.length && (!panelGen || panelFrame === null)) break
    }
}
