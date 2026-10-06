// Elite Dangerous button apps (see app/button-apps.js).
//
// Power distribution: SYS, ENG and WEP columns showing the pips from
// Status.json (a taller block shows each as a bar across its rows); pressing
// a column diverts power there, the fourth column resets to balanced.

const COLS = [
    { name: 'SYS', action: 'IncreaseSystemsPower', color: '#3a8cff' },
    { name: 'ENG', action: 'IncreaseEnginesPower', color: '#ffb000' },
    { name: 'WEP', action: 'IncreaseWeaponsPower', color: '#ff4040' },
    { name: 'RST', action: 'ResetPowerDistribution', color: '#9aa6b2' },
]

export class PowerApp {
    static title = 'Power distribution'
    static description = 'SYS / ENG / WEP pips from the game; press to divert power, RST to balance'
    static min = [4, 1]
    static max = [4, 4]
    static live = true
    static touchActions = false // each column already diverts power

    constructor(record, shared) {
        this.record = record
        this.shared = shared
    }

    pips() {
        const p = this.shared.status?.status?.Pips
        return Array.isArray(p) && p.length === 3 ? p : null
    }

    // Slot i: column i % 4, row floor(i / 4) (row 0 at the top)
    state(i) {
        const col = i % 4, row = Math.floor(i / 4), rows = this.record.rows
        const c = COLS[col], pips = this.pips()
        const base = { bg: '#0b0f13', fg: '#e8eef3', font: 'narrow', bold: true, align: 'center', valign: 'middle', radius: 6 }
        if (col === 3) return row === rows - 1 ? { ...base, text: 'RST', fontSize: 24, fg: c.color, bg: '#1a2026', borderWidth: 2, borderColor: '#ff7700' } : { ...base, text: row === 0 && pips ? pips.map(v => v / 2).join(' ') : '', fontSize: 16, fg: '#8f9aa6' }
        // This row's share of the 0-8 half-pip bar (bottom row = lowest part)
        const v = pips ? pips[col] : 0
        const lo = (rows - 1 - row) * 8 / rows, hi = (rows - row) * 8 / rows
        const fill = Math.max(0, Math.min(1, (v - lo) / (hi - lo)))
        const label = row === rows - 1 ? `${c.name}${pips ? `\n${v / 2}` : ''}` : ''
        return { ...base, text: label, fontSize: rows === 1 ? 20 : 24, fillLevel: fill, fillColor: c.color, borderWidth: 2, borderColor: c.color }
    }

    press(i) {
        return { action: { type: 'elite', action: COLS[i % 4].action, mode: 'tap', hold: 60 } }
    }
}

export const ELITE_BUTTON_APPS = { 'ed-power': PowerApp }

// ---- display-only apps: one picture across the whole block ----
//
// Each draws its picture at the block's full size (draw(ctx, w, h, theme));
// every key shows its slice. state() only reports a signature of what's
// shown, so the keys are redrawn when the game data behind it changes.

const flag = (s, bit) => Boolean((s?.Flags ?? 0) & (1 << bit))
const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'
function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}

class DisplayApp {
    static live = true
    static display = true
    constructor(record, shared) { this.record = record; this.shared = shared }
    get s() { return this.shared.status?.status ?? null }
    get g() { return this.shared.game ?? null }
    data() { return {} }
    state() { return { display: true, sig: JSON.stringify(this.data()) } }
    press() { return {} }
}

// The power triangle: corners SYS, ENG, WEP; the dot sits where the pips put
// it (balanced = the middle). Bars for each, and a ring for the shields.
export class PowerTriangleApp extends DisplayApp {
    static title = 'Power triangle'
    static description = 'Display: SYS / ENG / WEP as a triangle, the shields as a ring around it'
    static size = [3, 3] // dropped at this size; resize from min to max
    static min = [2, 2]
    static max = [8, 8]
    data() { return { pips: this.s?.Pips ?? null, shields: flag(this.s, 3), ship: flag(this.s, 24) } }
    draw(ctx, w, h, t) {
        const { pips, shields } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        const cx = w / 2, cy = h * 0.5, r = Math.min(w, h) * 0.3
        // Shields ring
        ctx.lineWidth = Math.max(2, r * 0.06)
        ctx.strokeStyle = shields ? '#5fc8ff' : '#5a1010'
        ctx.setLineDash(shields ? [] : [r * 0.12, r * 0.1])
        ctx.beginPath(); ctx.arc(cx, cy, r * 1.18, 0, Math.PI * 2); ctx.stroke()
        ctx.setLineDash([])
        // Triangle: ENG at the top, SYS bottom left, WEP bottom right
        const P = [[cx - r * 0.87, cy + r * 0.5], [cx, cy - r], [cx + r * 0.87, cy + r * 0.5]]
        ctx.strokeStyle = t.main; ctx.lineWidth = Math.max(1.5, r * 0.03)
        ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke()
        ctx.strokeStyle = t.dim; ctx.lineWidth = 1
        for (let k = 1; k < 4; k++) {
            const f = k / 4, m = (a, b) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
            ;[[0, 1, 2], [1, 2, 0], [2, 0, 1]].forEach(([a, b, c]) => { const p = m(P[a], P[b]), q = m(P[a], P[c]); ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q); ctx.stroke() })
        }
        const names = ['SYS', 'ENG', 'WEP'], colors = ['#3a8cff', '#ffb000', '#ff4040']
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        P.forEach(([x, y], i) => {
            ctx.fillStyle = colors[i]
            fit(ctx, `${names[i]} ${pips ? pips[i] / 2 : '–'}`, HUD, r * 0.26, r * 0.9)
            // A backing in the background colour, so the ring doesn't run through the text
            ctx.strokeStyle = t.bg; ctx.lineWidth = Math.max(3, r * 0.09); ctx.lineJoin = 'round'
            ctx.strokeText(`${names[i]} ${pips ? pips[i] / 2 : '–'}`, x + (i === 1 ? 0 : (i ? 1 : -1) * r * 0.05), y + (i === 1 ? -r * 0.2 : r * 0.24))
            ctx.fillText(`${names[i]} ${pips ? pips[i] / 2 : '–'}`, x + (i === 1 ? 0 : (i ? 1 : -1) * r * 0.05), y + (i === 1 ? -r * 0.2 : r * 0.24))
        })
        if (pips) {
            const tot = pips[0] + pips[1] + pips[2] || 1
            const x = (P[0][0] * pips[0] + P[1][0] * pips[1] + P[2][0] * pips[2]) / tot
            const y = (P[0][1] * pips[0] + P[1][1] * pips[1] + P[2][1] * pips[2]) / tot
            ctx.fillStyle = t.hot
            ctx.beginPath(); ctx.arc(x, y, Math.max(4, r * 0.08), 0, Math.PI * 2); ctx.fill()
            ctx.strokeStyle = t.main; ctx.lineWidth = 2; ctx.stroke()
        }
        ctx.fillStyle = shields ? '#5fc8ff' : '#ff4040'
        fit(ctx, shields ? 'SHIELDS UP' : 'SHIELDS DOWN', HUD, h * 0.07, w * 0.8)
        ctx.fillText(shields ? 'SHIELDS UP' : 'SHIELDS DOWN', cx, h * 0.95)
        if (!pips) { ctx.fillStyle = t.dim; fit(ctx, 'no ship data', MONO, h * 0.06, w * 0.6, 'normal'); ctx.fillText('no ship data', cx, cy) }
    }
}

// The route: the jumps ahead as a line of stars (colour by class; a ring on
// the ones you can scoop fuel from), with names for the first few
const STAR_COLORS = { O: '#9bb0ff', B: '#aabfff', A: '#cad7ff', F: '#f8f7ff', G: '#fff4ea', K: '#ffd2a1', M: '#ffad51', L: '#c86d3a', T: '#8b4a3a', Y: '#5a2e2e', N: '#d0d0ff', D: '#ffffff', H: '#000000' }
const SCOOPABLE = /^[KGBFOAM]/
export class RouteMapApp extends DisplayApp {
    static title = 'Route map'
    static description = 'Display: the jumps ahead, star classes, where you can scoop fuel, jumps left'
    static size = [6, 2] // dropped at this size; resize from min to max
    static min = [3, 1]
    static max = [14, 6]
    data() { return { system: this.g?.system ?? null, route: (this.g?.route ?? []).map(r => [r.system, r.starClass]) } }
    draw(ctx, w, h, t) {
        const { system, route } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        ctx.textBaseline = 'middle'
        // Header sized to the block's short side, so it's neither lost on a
        // big block nor crowding a small one
        const u = Math.min(w, h)
        const head = Math.max(14, Math.min(u * 0.22, 44))
        ctx.fillStyle = t.main
        const title = route.length ? `ROUTE · ${route.length} JUMP${route.length === 1 ? '' : 'S'}` : 'NO ROUTE PLOTTED'
        ctx.textAlign = 'left'; fit(ctx, title, HUD, head * 0.75, w * 0.6); ctx.fillText(title, w * 0.02, head / 2)
        if (route.length) { ctx.textAlign = 'right'; ctx.fillStyle = t.hot; const dest = route[route.length - 1][0]; fit(ctx, dest, HUD, head * 0.6, w * 0.38, 'normal'); ctx.fillText(dest, w * 0.98, head / 2) }
        const foot = Math.max(12, Math.min(u * 0.1, 26))
        const all = [[system ?? '?', null], ...route]
        // Tall blocks list the jumps down the side; wide ones run left to right
        const tall = h > w * 0.75
        const room = (tall ? h - head - foot : w) 
        const pitch = tall ? Math.max(34, Math.min(90, w * 0.35)) : Math.max(70, Math.min(170, (h - head) * 0.9))
        const stops = all.slice(0, Math.max(2, Math.floor(room / pitch)))
        const step = room / stops.length
        const star = (x, y, cls, i, rad) => {
            ctx.fillStyle = i === 0 ? t.main : STAR_COLORS[cls?.[0]] ?? '#888'
            ctx.beginPath(); ctx.arc(x, y, i === 0 ? rad * 0.8 : rad, 0, Math.PI * 2); ctx.fill()
            if (cls && SCOOPABLE.test(cls)) { ctx.strokeStyle = '#30d060'; ctx.lineWidth = Math.max(2, rad * 0.25); ctx.beginPath(); ctx.arc(x, y, rad * 1.5, 0, Math.PI * 2); ctx.stroke() }
        }
        ctx.strokeStyle = t.dim; ctx.lineWidth = Math.max(2, u * 0.02)
        if (tall) {
            const x = Math.min(w * 0.16, 40), y0 = head + step / 2
            const rad = Math.max(4, Math.min(step * 0.2, w * 0.07, 24))
            ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + step * (stops.length - 1)); ctx.stroke()
            stops.forEach(([name, cls], i) => {
                const y = y0 + step * i
                star(x, y, cls, i, rad)
                const tx = x + rad * 2 + 6, tw = w - tx - 4, size = Math.min(step * 0.42, 30)
                ctx.textAlign = 'left'; ctx.fillStyle = i === 0 ? t.main : t.hot
                const label = i === 0 ? 'HERE' : name
                fit(ctx, label, HUD, size, tw * (cls ? 0.78 : 1), 'normal'); ctx.fillText(label, tx, y)
                if (cls) { ctx.textAlign = 'right'; fit(ctx, cls, MONO, size * 0.8, tw * 0.2, 'normal'); ctx.fillText(cls, w - 4, y) }
            })
        } else {
            const band = h - head - foot, y = head + band * 0.48
            const rad = Math.max(4, Math.min(step * 0.16, band * 0.14, 24))
            ctx.beginPath(); ctx.moveTo(step / 2, y); ctx.lineTo(step * (stops.length - 0.5), y); ctx.stroke()
            stops.forEach(([name, cls], i) => {
                const x = step * (i + 0.5)
                star(x, y, cls, i, rad)
                ctx.textAlign = 'center'
                ctx.fillStyle = i === 0 ? t.main : t.hot
                const size = Math.min(band * 0.2, step * 0.2, 30)
                if (cls) { fit(ctx, cls, MONO, size * 0.9, step * 0.9, 'normal'); ctx.fillText(cls, x, Math.min(y + rad * 1.5 + size, h - foot - size * 0.4)) }
                const label = i === 0 ? 'HERE' : name
                fit(ctx, label, HUD, size, step * 0.94, 'normal')
                ctx.fillText(label, x, Math.max(head + size * 0.6, y - rad * 1.5 - size * 0.7))
            })
        }
        ctx.textAlign = 'left'; ctx.fillStyle = '#30d060'
        fit(ctx, '◯ scoopable', MONO, foot * 0.7, w * 0.5, 'normal'); ctx.fillText('◯ scoopable', w * 0.02, h - foot / 2)
    }
}

// Fuel: the main tank as a column, the reservoir as a thin bar; red when low
export class FuelApp extends DisplayApp {
    static title = 'Fuel tank'
    static description = 'Display: main tank and reservoir, red when low, shows fuel scooping'
    static size = [1, 3] // dropped at this size; resize from min to max
    static min = [1, 2]
    static max = [4, 8]
    data() {
        const f = this.s?.Fuel, cap = this.g?.ship?.fuelCap
        return { main: f?.FuelMain ?? null, res: f?.FuelReservoir ?? null, cap: cap ?? null, low: flag(this.s, 19), scooping: flag(this.s, 11) }
    }
    draw(ctx, w, h, t) {
        const { main, res, cap, low, scooping } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        const pct = main != null && cap ? Math.max(0, Math.min(1, main / cap)) : null
        // Sizes from the short side; a wide block lays the tank on its side
        const u = Math.min(w, h), wide = w > h * 1.3
        const top = Math.max(14, u * 0.16), bottom = Math.max(14, u * 0.14), resH = Math.max(4, u * 0.05)
        const tx = wide ? w * 0.04 : w * 0.18, tw = wide ? w * 0.92 : w * 0.64
        const ty = top, th = h - top - bottom - resH * 2
        const fill = low ? '#ff3030' : scooping ? '#30d060' : t.main, lw = Math.max(2, Math.min(6, u * 0.03))
        ctx.strokeStyle = t.main; ctx.lineWidth = lw; ctx.strokeRect(tx, ty, tw, th)
        if (pct != null) {
            ctx.fillStyle = fill
            if (wide) ctx.fillRect(tx + lw, ty + lw, (tw - 2 * lw) * pct, th - 2 * lw)
            else ctx.fillRect(tx + lw, ty + lw + (th - 2 * lw) * (1 - pct), tw - 2 * lw, (th - 2 * lw) * pct)
        }
        // Reservoir (0.0-~1 t on most ships)
        const ry = ty + th + resH * 0.7
        ctx.fillStyle = t.dim; ctx.fillRect(tx, ry, tw, resH)
        if (res != null) { ctx.fillStyle = t.hot; ctx.fillRect(tx, ry, tw * Math.max(0, Math.min(1, res / 1.0)), resH) }
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillStyle = low ? '#ff3030' : t.hot
        const text = pct != null ? `${Math.round(pct * 100)}%` : '–'
        fit(ctx, text, HUD, Math.min(th * 0.5, tw * 0.4, 90), tw * 0.9); ctx.fillText(text, w / 2, ty + th / 2)
        ctx.fillStyle = t.main
        const sub = scooping ? 'SCOOPING' : low ? 'LOW FUEL' : main != null ? `${main.toFixed(1)} t` : 'FUEL'
        fit(ctx, sub, HUD, top * 0.75, w * 0.95, 'normal'); ctx.fillText(sub, w / 2, top / 2)
        fit(ctx, 'res 0.00', MONO, bottom * 0.7, w * 0.9, 'normal'); ctx.fillText(res != null ? `res ${res.toFixed(2)}` : 'res', w / 2, h - bottom / 2)
    }
}

// Ship status lights: a panel of lamps from Status.json's flags
const LAMPS = [
    ['GEAR', 2, '#30d060'], ['HARDPOINTS', 6, '#ff4040'], ['SCOOP', 9, '#ffb000'], ['LIGHTS', 8, '#fff4ea'],
    ['SILENT', 10, '#5fc8ff'], ['FA OFF', 5, '#ff7700'], ['MASS LOCK', 16, '#ff7700'], ['FSD CHARGE', 17, '#5fc8ff'],
    ['COOLDOWN', 18, '#9aa6b2'], ['OVERHEAT', 20, '#ff3030'], ['DANGER', 22, '#ff3030'], ['INTERDICT', 23, '#ff3030'],
]
export class StatusLightsApp extends DisplayApp {
    static title = 'Status lights'
    static description = 'Display: gear, hardpoints, scoop, lights, silent running, FA off, mass lock, FSD, heat, danger…'
    static size = [4, 3] // dropped at this size; resize from min to max
    static min = [2, 2]
    static max = [8, 8]
    data() { return { on: LAMPS.map(([, bit]) => flag(this.s, bit)), any: Boolean(this.s?.Flags) } }
    draw(ctx, w, h, t) {
        const { on } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        // The lamp grid that best suits the block: lamps about twice as wide as tall
        let cols = 1, best = Infinity
        for (let c = 1; c <= LAMPS.length; c++) {
            const r = Math.ceil(LAMPS.length / c), bad = Math.abs(Math.log((w / c) / (h / r) / 2)) + (c * r - LAMPS.length) * 0.05
            if (bad < best) { best = bad; cols = c }
        }
        const rows = Math.ceil(LAMPS.length / cols)
        const cw = w / cols, ch = h / rows
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        LAMPS.forEach(([label, , color], i) => {
            const x = (i % cols) * cw, y = Math.floor(i / cols) * ch, lit = on[i]
            ctx.fillStyle = lit ? color : '#11161b'
            ctx.globalAlpha = lit ? 0.85 : 1
            ctx.fillRect(x + cw * 0.06, y + ch * 0.1, cw * 0.88, ch * 0.8)
            ctx.globalAlpha = 1
            ctx.strokeStyle = lit ? color : t.dim; ctx.lineWidth = 2
            ctx.strokeRect(x + cw * 0.06, y + ch * 0.1, cw * 0.88, ch * 0.8)
            ctx.fillStyle = lit ? '#05070a' : t.dim
            fit(ctx, label, HUD, Math.min(ch * 0.32, cw * 0.22, 44), cw * 0.8)
            ctx.fillText(label, x + cw / 2, y + ch / 2)
        })
    }
}

// Hull and shields: hull as an arc gauge, shields as the ring's colour
export class HullApp extends DisplayApp {
    static title = 'Hull & shields'
    static description = 'Display: hull integrity gauge, shields up or down'
    static size = [2, 2] // dropped at this size; resize from min to max
    static min = [1, 1]
    static max = [6, 6]
    data() { return { hull: this.g?.hullPercent?.() ?? null, shields: flag(this.s, 3) } }
    draw(ctx, w, h, t) {
        const { hull, shields } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.38
        ctx.lineWidth = Math.max(3, r * 0.1)
        ctx.strokeStyle = t.dim; ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke()
        if (hull != null) {
            ctx.strokeStyle = hull < 30 ? '#ff3030' : hull < 60 ? '#ffb000' : t.main
            ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * hull / 100)); ctx.stroke()
        }
        ctx.lineWidth = Math.max(2, r * 0.05)
        ctx.strokeStyle = shields ? '#5fc8ff' : '#5a1010'
        ctx.beginPath(); ctx.arc(cx, cy, r * 1.22, 0, Math.PI * 2); ctx.stroke()
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = t.hot
        const text = hull != null ? `${Math.round(hull)}%` : '–'
        fit(ctx, text, HUD, r * 0.6, r * 1.4); ctx.fillText(text, cx, cy)
        ctx.fillStyle = shields ? '#5fc8ff' : '#ff4040'
        fit(ctx, shields ? 'SHIELDS' : 'NO SHIELDS', HUD, r * 0.22, r * 1.6); ctx.fillText(shields ? 'SHIELDS' : 'NO SHIELDS', cx, cy + r * 0.62)
        ctx.fillStyle = t.main; fit(ctx, 'HULL', HUD, r * 0.22, r); ctx.fillText('HULL', cx, cy - r * 0.55)
    }
}

Object.assign(ELITE_BUTTON_APPS, { 'ed-triangle': PowerTriangleApp, 'ed-route': RouteMapApp, 'ed-fuel': FuelApp, 'ed-lights': StatusLightsApp, 'ed-hull': HullApp })
