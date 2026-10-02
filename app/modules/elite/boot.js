// Boot animation, after galleon-deck's (CRT power-on, typed boot log over
// keys full of ciphertext, a glitching logo, keys decrypting one by one),
// re-themed as an Elite Dangerous cockpit: HUD orange on black, ship systems
// coming online, and a welcome for the commander from the game's journal.
//
// Plays on whatever screens the device has: a Stream Deck strip (the
// Galleon's top screen), or a Loupedeck's touch screen; keys decrypt to
// their real images at the end. Any press or turn skips it.
import { createCanvas } from 'canvas'
import { modeFrames, MODE_NAMES } from './boot-modes.js'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const ORANGE = '#ff7700', DIM = '#5a2a00', HOT = '#ffd9a8', BG = '#050302', BLUE = '#5fc8ff'
const MONO = '"JetBrains Mono"', HUD = '"Nimbus Sans Narrow"'
const FPS = 20
const CIPHER = '0123456789ABCDEF#$%&*+=/<>?!'
const sleep = ms => new Promise(r => setTimeout(r, ms))

// What the journals say about the player: commander, ship (type, name,
// ident), and the last SRV and suit used. Newest journals first.
async function pilot() {
    const dir = path.join(os.homedir(), '.steam/debian-installation/steamapps/compatdata/359320/pfx/drive_c/users/steamuser/Saved Games/Frontier Developments/Elite Dangerous')
    const out = {}
    try {
        const logs = (await readdir(dir)).filter(f => /^Journal\..*\.log$/.test(f)).sort().reverse()
        for (const f of logs.slice(0, 10)) {
            for (const line of (await readFile(path.join(dir, f), 'utf8')).split('\n').reverse()) {
                if (!line.includes('"event"')) continue
                let e
                try { e = JSON.parse(line) } catch { continue }
                if (e.event === 'LoadGame' && !out.cmdr) {
                    out.cmdr = e.Commander
                    out.ship ??= (e.ShipName?.trim() || e.Ship_Localised || e.Ship)
                }
                if (e.event === 'Loadout' && !out.ship) out.ship = e.ShipName?.trim() || undefined
                if (e.event === 'Loadout' && !out.ident) out.ident = e.ShipIdent?.trim() || undefined
                if (e.event === 'LaunchSRV' && !out.srv) out.srv = e.SRVType_Localised || e.SRVType
                if (e.event === 'SuitLoadout' && !out.suit) out.suit = e.SuitName_Localised || e.SuitName
            }
            if (out.cmdr) break
        }
    } catch {}
    return out
}

// The boot log and emblem for what the player just got into
function bootScript(vehicle, p, deckName) {
    const deck = ['DECK ' + deckName.toUpperCase(), 'LINKED']
    if (vehicle === 'srv') return {
        title: 'SRV LINK ESTABLISHED', emblem: 'SRV', sub: (p.srv ?? 'SCARAB').toUpperCase(),
        lines: [['DRIVE TRAIN', 'ONLINE'], ['WHEEL ASSEMBLY', 'NOMINAL'], ['TURRET', 'READY'], ['LIFE SUPPORT', 'NOMINAL'], ['SENSORS', 'ACTIVE'], deck],
        extra: [['FUEL CELLS', 'CHARGED'], ['HEADLIGHTS', 'READY'], ['WAVE SCANNER', 'ONLINE'], ['HULL', 'INTACT'], ['COMMS', 'OPEN'], ['NAV', 'LOCKED']],
    }
    if (vehicle === 'foot') return {
        title: 'SUIT LINK ESTABLISHED', emblem: 'SUIT', sub: (p.suit ?? 'FLIGHT SUIT').toUpperCase(),
        lines: [['SUIT SEALS', 'ENGAGED'], ['OXYGEN', 'NOMINAL'], ['SHIELD', 'CHARGED'], ['BATTERY', '100%'], ['HELMET HUD', 'ONLINE'], deck],
        extra: [['PROFILE ANALYSER', 'READY'], ['ENERGYLINK', 'READY'], ['COMMS', 'OPEN'], ['NIGHT VISION', 'STANDBY'], ['TORCH', 'READY'], ['NAV', 'LOCKED']],
    }
    if (vehicle === 'fighter') return {
        title: 'FIGHTER LINK ESTABLISHED', emblem: 'SLF', sub: 'SHIP-LAUNCHED FIGHTER',
        lines: [['TELEPRESENCE', 'STABLE'], ['THRUSTERS', 'ONLINE'], ['WEAPONS', 'ARMED'], ['SENSORS', 'ACTIVE'], deck],
        extra: [['SHIELDS', 'ONLINE'], ['MOTHERSHIP LINK', 'OK'], ['COMMS', 'OPEN'], ['ORDERS', 'READY'], ['FUEL', 'NOMINAL'], ['NAV', 'LOCKED'], ['HULL', 'INTACT']],
    }
    const ship = p.ship ? p.ship.toUpperCase() : null
    return {
        title: 'COCKPIT LINK ESTABLISHED', emblem: 'ELITE', sub: ship ? `${ship}${p.ident ? '  ' + p.ident.toUpperCase() : ''}` : 'DANGEROUS',
        lines: [['POWER PLANT', 'ONLINE'], ['LIFE SUPPORT', 'NOMINAL'], ['SENSORS', 'ACTIVE'], [ship ? `VESSEL ${ship}` : 'VESSEL', ship ? 'READY' : 'STANDBY'], deck],
        extra: [['THRUSTERS', 'NOMINAL'], ['FRAME SHIFT DRIVE', 'READY'], ['SHIELDS', 'ONLINE'], ['POWER DIST.', 'BALANCED'], ['COMMS', 'OPEN'], ['NAV', 'LOCKED'], ['CARGO', 'SECURED']],
    }
}

function scanlines(ctx, w, h) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1)
}

// Digital interference: horizontal bands slide sideways, with a red/blue ghost
function glitch(src, amount) {
    const { width: w, height: h } = src
    const out = createCanvas(w, h)
    const ctx = out.getContext('2d')
    ctx.fillStyle = BG
    ctx.fillRect(0, 0, w, h)
    if (amount <= 0.02) { ctx.drawImage(src, 0, 0); return out }
    for (let y = 0; y < h;) {
        const band = Math.max(2, Math.round(h * (0.04 + Math.random() * 0.14)))
        const dx = Math.random() < 0.55 ? (Math.random() - 0.5) * w * 0.4 * amount : 0
        ctx.drawImage(src, 0, y, w, band, dx, y, w, band)
        y += band
    }
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = 0.35 * amount
    ctx.drawImage(tinted(src, '#ff2000'), -w * 0.04 * amount, 0)
    ctx.drawImage(tinted(src, '#0060ff'), w * 0.03 * amount, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    return out
}

function copy(src) {
    const c = createCanvas(src.width, src.height)
    c.getContext('2d').drawImage(src, 0, 0)
    return c
}

// The lock-in flash: the real key, washed with hot orange light
function flash(src) {
    const c = createCanvas(src.width, src.height)
    const ctx = c.getContext('2d')
    ctx.drawImage(src, 0, 0)
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = 'rgba(255,140,40,0.55)'
    ctx.fillRect(0, 0, c.width, c.height)
    return c
}

function tinted(src, color) {
    const c = createCanvas(src.width, src.height)
    const ctx = c.getContext('2d')
    ctx.drawImage(src, 0, 0)
    ctx.globalCompositeOperation = 'source-in'
    ctx.fillStyle = color
    ctx.fillRect(0, 0, c.width, c.height)
    return c
}

// Fit text to a width: the largest size up to `max`
function fitFont(ctx, text, family, max, width, weight = 'bold') {
    let size = max
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 2 } while (ctx.measureText(text).width > width && size > 8)
}

// The Elite-style emblem: a HUD ring and chevrons around a wordmark
function emblem(w, h, title, sub) {
    const c = createCanvas(w, h)
    const ctx = c.getContext('2d')
    const cx = w / 2, cy = h * 0.42, r = Math.min(w, h) * 0.3
    ctx.strokeStyle = ORANGE
    ctx.lineWidth = Math.max(2, r * 0.05)
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke()
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.1, Math.PI * 0.9); ctx.stroke()
    ctx.lineWidth = Math.max(1, r * 0.02)
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2); ctx.stroke()
    for (const s of [-1, 1]) {
        ctx.beginPath()
        ctx.moveTo(cx + s * r * 1.15, cy - r * 0.25); ctx.lineTo(cx + s * r * 1.35, cy); ctx.lineTo(cx + s * r * 1.15, cy + r * 0.25)
        ctx.stroke()
    }
    ctx.fillStyle = ORANGE
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    fitFont(ctx, title, HUD, r * 0.55, r * 1.5)
    ctx.fillText(title, cx, cy)
    if (sub) {
        ctx.fillStyle = HOT
        fitFont(ctx, sub, HUD, h * 0.09, w * 0.9, 'normal')
        ctx.fillText(sub, cx, cy + r + h * 0.1)
    }
    return c
}

// Keys show scrolling ciphertext, then decrypt one by one in random order,
// block by block, the newest blocks glowing, then a lock-in flash
class KeyDecrypt {
    constructor(keys, real) {
        this.keys = keys // [{ index, size }]
        this.real = real // index -> canvas of the key as it will look
        this.order = [...keys].sort(() => Math.random() - 0.5).map(k => k.index)
        this.gap = 2
        this.length = 8
        this.start = null
        this.done = new Set()
        this.reveal = {}
    }

    cipher(size) {
        const c = createCanvas(size, size)
        const ctx = c.getContext('2d')
        ctx.fillStyle = BG
        ctx.fillRect(0, 0, size, size)
        ctx.strokeStyle = DIM
        ctx.lineWidth = Math.max(1, size / 40)
        ctx.strokeRect(size * 0.04, size * 0.04, size * 0.92, size * 0.92)
        ctx.font = `bold ${Math.round(size / 6)}px ${MONO}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
            ctx.fillStyle = Math.random() < 0.2 ? ORANGE : DIM
            ctx.fillText(CIPHER[Math.floor(Math.random() * CIPHER.length)], size * (0.17 + col * 0.22), size * (0.17 + row * 0.22))
        }
        return c
    }

    resolving(k, frac) {
        const { index, size } = k
        const grid = 6, cell = size / grid
        this.reveal[index] ??= [...Array(grid * grid).keys()].sort(() => Math.random() - 0.5)
        const n = Math.floor(grid * grid * frac), fresh = Math.max(1, Math.round(grid * grid / this.length))
        const c = this.base ? copy(this.base(index)) : this.cipher(size)
        const ctx = c.getContext('2d')
        this.reveal[index].slice(0, n).forEach((cellIndex, i) => {
            const x = (cellIndex % grid) * cell, y = Math.floor(cellIndex / grid) * cell
            ctx.drawImage(this.real(index), x, y, cell, cell, x, y, cell, cell)
            if (i >= n - fresh) { ctx.fillStyle = 'rgba(255,140,30,0.6)'; ctx.fillRect(x, y, cell, cell) }
        })
        return c
    }

    // Updates for frame f: { index: canvas | 'real' }
    frame(f) {
        const out = {}
        for (const k of this.keys) {
            if (this.done.has(k.index)) continue
            const startAt = this.start === null ? Infinity : this.start + this.order.indexOf(k.index) * this.gap
            // Waiting keys scroll ciphertext, unless they start from a tile (Loupedecks)
            if (f < startAt) { if (f % 2 === 0 && !this.base) out[k.index] = this.cipher(k.size); continue }
            const t = f - startAt
            if (t < this.length) out[k.index] = this.resolving(k, (t + 1) / this.length)
            else if (t === this.length) out[k.index] = flash(this.real(k.index))
            else { out[k.index] = 'real'; this.done.add(k.index) }
        }
        return out
    }
}

// Frames for the "panel" (the big screen): yields canvases of size w x h.
// keys.frame() is advanced alongside so keys and panel move together.
export function* panelFrames(w, h, keys, info) {
    let kf = 0
    // 1. CRT power-on: a line snaps across, then opens vertically
    for (let f = 0; f < 10; f++) {
        const t = (f + 1) / 10
        const c = createCanvas(w, h), ctx = c.getContext('2d')
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h)
        const lw = w * Math.min(1, t * 2), lh = t <= 0.5 ? 2 : Math.max(2, h * (t - 0.5) * 2)
        ctx.fillStyle = t <= 0.5 ? '#ffffff' : t < 0.8 ? HOT : BG
        ctx.fillRect((w - lw) / 2, (h - lh) / 2, lw, lh)
        yield [c, keys.frame(kf++)]
    }
    // 2. Systems coming online, typed out
    const title = info.title
    const longest = Math.max(...info.lines.map(([label]) => label.length))
    const rows = info.lines.map(([label, status]) => [`> ${label} `.padEnd(longest + 6, '.') + ' ', status])
    const total = title.length + rows.reduce((n, [a, b]) => n + a.length + b.length, 0)
    const step = total / 36
    const lineH = h / (rows.length + 3)
    for (let shown = 0, f = 0; shown < total + step * 6; shown += step, f++) {
        const c = createCanvas(w, h), ctx = c.getContext('2d')
        ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h)
        ctx.strokeStyle = ORANGE; ctx.lineWidth = Math.max(2, h / 120)
        // HUD frame with cut corners
        const m = ctx.lineWidth * 2, cut = h * 0.08
        ctx.beginPath()
        ctx.moveTo(m + cut, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, h - m - cut); ctx.lineTo(w - m - cut, h - m); ctx.lineTo(m, h - m); ctx.lineTo(m, m + cut); ctx.closePath()
        ctx.stroke()
        let left = Math.floor(shown)
        const x0 = w * 0.05
        ctx.textBaseline = 'middle'
        fitFont(ctx, title, HUD, Math.round(lineH * 0.75), w * 0.9)
        ctx.fillStyle = ORANGE
        ctx.fillText(title.slice(0, left), x0, lineH)
        let cursor = [x0 + ctx.measureText(title.slice(0, left)).width, lineH]
        left -= title.length
        // One size for every log line: the longest must fit
        fitFont(ctx, rows.reduce((a, [t, st]) => (t + st).length > a.length ? t + st : a, ''), MONO, Math.round(lineH * 0.55), w * 0.9, 'normal')
        rows.forEach(([text, status], i) => {
            if (left <= 0) return
            const y = lineH * (i + 2.3)
            ctx.fillStyle = HOT
            ctx.fillText(text.slice(0, left), x0, y)
            let x = x0 + ctx.measureText(text.slice(0, left)).width
            const part = status.slice(0, Math.max(0, left - text.length))
            if (part) { ctx.fillStyle = status === 'OFFLINE' ? '#ff4040' : BLUE; ctx.fillText(part, x, y); x += ctx.measureText(part).width }
            cursor = [x, y]
            left -= text.length + status.length
        })
        if (f % 16 < 10) { ctx.fillStyle = ORANGE; ctx.fillRect(cursor[0] + 4, cursor[1] - lineH * 0.25, lineH * 0.3, lineH * 0.5) }
        scanlines(ctx, w, h)
        yield [c, keys.frame(kf++)]
    }
    // 3. The emblem glitches in; keys start decrypting
    const logo = emblem(w, h, info.emblem, info.sub)
    keys.start = kf
    let last
    for (let f = 0; f < 30; f++) {
        const p = (f + 1) / 30, g = (1 - p) ** 2
        const c = glitch(logo, g), ctx = c.getContext('2d')
        if (Math.random() < 0.5 * g) { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgba(255,120,0,0.25)'; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = 'source-over' }
        scanlines(ctx, w, h)
        last = c
        yield [c, keys.frame(kf++)]
    }
    // 4. Hold, typing the welcome, until every key is decrypted
    const footer = info.cmdr ? `WELCOME, CMDR ${info.cmdr.toUpperCase()}` : 'ALL SYSTEMS ONLINE'
    for (let f = 0; f < footer.length + 14 || keys.done.size < keys.keys.length; f++) {
        const c = createCanvas(w, h), ctx = c.getContext('2d')
        ctx.drawImage(last, 0, 0)
        ctx.fillStyle = ORANGE
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        fitFont(ctx, footer, HUD, h * 0.1, w * 0.9)
        ctx.fillText(footer.slice(0, f + 1), w / 2, h * 0.9)
        yield [c, keys.frame(kf++)]
        if (f > 400) break
    }
}

// A system tile for one key: an orange HUD frame, the system's name and,
// once it reports in, its status in blue
function tile(size, label, status, cursor) {
    const c = createCanvas(size, size), ctx = c.getContext('2d')
    ctx.fillStyle = BG
    ctx.fillRect(0, 0, size, size)
    ctx.strokeStyle = ORANGE
    ctx.lineWidth = Math.max(1.5, size / 45)
    const m = size * 0.06, cut = size * 0.14
    ctx.beginPath()
    ctx.moveTo(m + cut, m); ctx.lineTo(size - m, m); ctx.lineTo(size - m, size - m - cut); ctx.lineTo(size - m - cut, size - m); ctx.lineTo(m, size - m); ctx.lineTo(m, m + cut); ctx.closePath()
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const words = label.split(' ')
    const lines = words.length > 1 && label.length > 9 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [label]
    ctx.fillStyle = HOT
    lines.forEach((l, i) => { fitFont(ctx, l, HUD, size * 0.17, size * 0.8); ctx.fillText(l, size / 2, size * (0.36 + i * 0.18) - (lines.length - 1) * size * 0.05) })
    if (status) { ctx.fillStyle = status === 'OFFLINE' ? '#ff4040' : BLUE; fitFont(ctx, status, MONO, size * 0.13, size * 0.8, 'normal'); ctx.fillText(status, size / 2, size * 0.76) }
    else if (cursor) { ctx.fillStyle = ORANGE; ctx.fillRect(size / 2 - size * 0.04, size * 0.7, size * 0.08, size * 0.12) }
    scanlines(ctx, size, size)
    return c
}

// A side strip (60 px wide): a power bar filling up, or a word written up it
function strip(w, h, level, text) {
    const c = createCanvas(w, h), ctx = c.getContext('2d')
    ctx.fillStyle = BG
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = DIM
    ctx.lineWidth = 2
    ctx.strokeRect(w * 0.3, h * 0.05, w * 0.4, h * 0.9)
    const segs = 12
    for (let i = 0; i < segs; i++) {
        if (i / segs >= level) break
        ctx.fillStyle = i > segs * 0.8 ? HOT : ORANGE
        const sh = (h * 0.9) / segs
        ctx.fillRect(w * 0.33, h * 0.95 - (i + 1) * sh + 2, w * 0.34, sh - 4)
    }
    if (text) {
        ctx.save()
        ctx.translate(w / 2, h / 2)
        ctx.rotate(-Math.PI / 2)
        ctx.fillStyle = BG
        ctx.fillRect(-h * 0.45, -w * 0.32, h * 0.9, w * 0.64)
        ctx.fillStyle = ORANGE
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        fitFont(ctx, text, HUD, w * 0.5, h * 0.85)
        ctx.fillText(text, 0, 0)
        ctx.restore()
    }
    return c
}

// Touch-screen devices (Loupedecks, Razers): the screen is split into keys by
// physical dividers, so instead of one panel each key boots as its own tile:
// power on, report in one by one, then decrypt to its real image. The side
// strips show power bars then the welcome; the CT's dial screen shows the emblem.
function* tileFrames(keys, info, opts) {
    const n = keys.keys.length
    const systems = [...info.lines, ...info.extra].slice(0, n)
    while (systems.length < n) systems.push(['SUBSYSTEM ' + (systems.length + 1), 'OK'])
    const order = keys.keys.map(k => k.index)
    const tiles = {}
    // 1. Each key powers on like a CRT
    for (let f = 0; f < 8; f++) {
        const t = (f + 1) / 8, out = {}
        for (const k of keys.keys) {
            const c = createCanvas(k.size, k.size), ctx = c.getContext('2d')
            ctx.fillStyle = '#000'; ctx.fillRect(0, 0, k.size, k.size)
            const lw = k.size * Math.min(1, t * 2), lh = t <= 0.5 ? 2 : Math.max(2, k.size * (t - 0.5) * 2)
            ctx.fillStyle = t <= 0.5 ? '#fff' : t < 0.85 ? HOT : BG
            ctx.fillRect((k.size - lw) / 2, (k.size - lh) / 2, lw, lh)
            out[k.index] = c
        }
        yield { keys: out, strips: { level: 0 }, dial: { phase: 'off' } }
    }
    // 2. The systems report in, one key at a time
    const per = 2, settle = 3
    for (let f = 0; f < n * per + settle + 4; f++) {
        const out = {}
        order.forEach((index, i) => {
            const k = keys.keys[i], [label, status] = systems[i]
            const age = f - i * per
            if (age < 0) return
            if (age === 0 || age === settle) out[index] = tiles[index] = tile(k.size, label, age >= settle ? status : '', age < settle)
        })
        yield { keys: out, strips: { level: Math.min(1, f / (n * per)) }, dial: { phase: 'ring', t: f } }
    }
    // 3. Decrypt from the tiles to the real keys; the emblem and welcome appear
    keys.base = index => tiles[index]
    keys.start = 0
    const welcome = info.cmdr ? `CMDR ${info.cmdr.toUpperCase()}` : 'ONLINE'
    for (let f = 0; keys.done.size < n && f < 200; f++) {
        yield { keys: keys.frame(f), strips: { level: 1, left: 'WELCOME', right: welcome }, dial: { phase: 'emblem', g: Math.max(0, 1 - f / 20) } }
    }
    for (let f = 0; f < 12; f++) yield { keys: {}, strips: { level: 1, left: 'WELCOME', right: welcome }, dial: { phase: 'emblem', g: 0 } }
}

// Play on a controller's device. vehicle: 'ship' | 'srv' | 'foot' | 'fighter'
// (what the player just got into) or undefined (the device just connected).
// Resolves when done or skipped (controller.bootSkip, set by any input).
export async function playBoot(controller, vehicle) {
    const device = controller.device
    if (!device) return
    const p = await pilot()
    const info = { ...bootScript(vehicle ?? 'ship', p, controller.name), cmdr: p.cmdr }
    // Keys on the page showing now, and how they'll look when it's done
    const keyControls = controller.controls.filter(c => c.kind === 'key' && c.display)
    const finals = {}
    const { renderState } = await import('../../render.js')
    for (const c of keyControls) finals[c.index ?? Number(c.id.slice(3))] = await renderState(controller.currentState(c.id), c.display.w, c.display.h)
    const keys = new KeyDecrypt(keyControls.map(c => ({ index: c.index ?? Number(c.id.slice(3)), size: c.display.w })), i => finals[i])
    const drawKeys = async updates => {
        for (const [i, img] of Object.entries(updates)) {
            const pic = img === 'real' ? finals[i] : img
            await device.drawKey(Number(i), ctx => ctx.drawImage(pic, 0, 0))
        }
    }

    const lcd = controller.controls.find(c => c.kind === 'lcd')
    const m = controller.info
    controller.booting = true
    controller.bootSkip = false
    try {
        if (MODE_NAMES.includes(vehicle)) {
            // The SRV, on-foot and fighter sequences (boot-modes.js)
            const keyList = keyControls.map(c => {
                const index = c.index ?? Number(c.id.slice(3))
                return { index, size: c.display.w, col: c.at?.column ?? index % (m.cols || 4), row: c.at?.row ?? Math.floor(index / (m.cols || 4)) }
            })
            const frames = modeFrames(vehicle, {
                keys: keyList, finals, info,
                panel: lcd ? { w: lcd.display.w, h: lcd.display.h } : null,
                strips: !lcd && m.strips ? { h: m.screen?.[1] ?? 270 } : null,
                dial: Boolean(m.ct),
            })
            for (const frame of frames) {
                if (controller.bootSkip || controller.device !== device) break
                const due = Date.now() + 1000 / FPS
                if (frame.panel) await device.drawScreen('lcd', ctx => ctx.drawImage(frame.panel, 0, 0))
                await drawKeys(frame.keys)
                if (frame.strips) {
                    await device.drawScreen('left', ctx => ctx.drawImage(frame.strips.left, 0, 0))
                    await device.drawScreen('right', ctx => ctx.drawImage(frame.strips.right, 0, 0))
                }
                if (frame.dial) await device.drawScreen('knob', ctx => ctx.drawImage(frame.dial, 0, 0))
                const wait = due - Date.now()
                if (wait > 0) await sleep(wait)
            }
        } else if (lcd) {
            // A deck with its own screen (the Galleon's): boot log there, keys alongside
            for (const [frame, keyUpdates] of panelFrames(lcd.display.w, lcd.display.h, keys, info)) {
                if (controller.bootSkip || controller.device !== device) break
                const due = Date.now() + 1000 / FPS
                await device.drawScreen('lcd', ctx => ctx.drawImage(frame, 0, 0))
                await drawKeys(keyUpdates)
                const wait = due - Date.now()
                if (wait > 0) await sleep(wait)
            }
        } else if (keyControls.length) {
            const stripH = m.screen?.[1] ?? 270
            const dialEmblem = m.ct ? emblem(240, 240, info.emblem, '') : null
            let lastStrips = ''
            for (const frame of tileFrames(keys, info)) {
                if (controller.bootSkip || controller.device !== device) break
                const due = Date.now() + 1000 / FPS
                await drawKeys(frame.keys)
                if (m.strips) {
                    const key = JSON.stringify(frame.strips)
                    if (key !== lastStrips) {
                        lastStrips = key
                        await device.drawScreen('left', ctx => ctx.drawImage(strip(60, stripH, frame.strips.level, frame.strips.left), 0, 0))
                        await device.drawScreen('right', ctx => ctx.drawImage(strip(60, stripH, frame.strips.level, frame.strips.right), 0, 0))
                    }
                }
                if (dialEmblem && frame.dial.phase !== 'off') {
                    const c = createCanvas(240, 240), ctx = c.getContext('2d')
                    if (frame.dial.phase === 'ring') {
                        ctx.fillStyle = BG; ctx.fillRect(0, 0, 240, 240)
                        ctx.strokeStyle = ORANGE; ctx.lineWidth = 6
                        const a = frame.dial.t * 0.35
                        ctx.beginPath(); ctx.arc(120, 120, 90, a, a + Math.PI * 1.2); ctx.stroke()
                        ctx.strokeStyle = DIM; ctx.beginPath(); ctx.arc(120, 120, 70, -a, -a + Math.PI); ctx.stroke()
                    } else ctx.drawImage(glitch(dialEmblem, frame.dial.g), 0, 0)
                    scanlines(ctx, 240, 240)
                    await device.drawScreen('knob', g => g.drawImage(c, 0, 0))
                }
                const wait = due - Date.now()
                if (wait > 0) await sleep(wait)
            }
        }
    } catch (err) {
        controller.log(`Boot animation stopped: ${err.message}`)
    } finally {
        controller.booting = false
    }
}
