// Where every control sits on each device picture (640px wide, proportions
// traced from the real hardware). Shared by the editor and the virtual
// device windows.
import { modelInfo, controlsFor } from '../controls.js'

export const ROUND_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8']
const SQUARES = { home: [0, 0], enter: [1, 0], undo: [0, 1], save: [1, 1], keyboard: [0, 2], fnL: [1, 2], a: [0, 0], b: [1, 0], c: [0, 1], d: [1, 1], fnR: [0, 2], e: [1, 2] }
const KNOB_SPOTS = { knobTL: [0, 0], knobCL: [0, 1], knobBL: [0, 2], knobTR: [1, 0], knobCR: [1, 1], knobBR: [1, 2] }
const SCREEN_X = 108, SCREEN_Y = 36, SCREEN_W = 424

const cache = {}

// Stream Decks: every control sits on the device's row/column grid; the
// cells are as big as fit 600px across and 560px down
function sdLayout(model, m) {
    const cell = Math.min(110, 600 / m.cols, 560 / m.rows), gap = cell * 0.12
    const left = 320 - (m.cols * cell) / 2
    const pos = {}
    for (const c of controlsFor(model)) {
        const x = left + c.at.column * cell + gap / 2, y = 34 + c.at.row * cell + gap / 2
        const w = c.at.columnSpan * cell - gap, h = c.at.rowSpan * cell - gap
        // Keep keys square and the LCD strip at its own aspect ratio
        if (c.kind === 'lcd') {
            const k = Math.min(w / c.display.w, h / c.display.h), ww = c.display.w * k, hh = c.display.h * k
            pos[c.id] = { x: x + (w - ww) / 2, y: y + (h - hh) / 2, w: ww, h: hh }
        }
        else if (c.kind === 'knob' || c.kind === 'round') { const s = Math.min(w, h) * (c.kind === 'round' ? 0.6 : 0.8); pos[c.id] = { x: x + (w - s) / 2, y: y + (h - s) / 2, w: s, h: s } }
        else pos[c.id] = { x, y, w, h }
    }
    return { height: Math.round(34 + m.rows * cell + 30), screen: null, scale: 1, pos, strips: {} }
}

// Loupedeck+: rows of controls, roughly as on the panel: colour wheels and
// their mode buttons, two rows of adjustment dials, then the button groups
function plusLayout() {
    const pos = {}
    const row = (ids, y, w, h, gap = 8) => {
        const total = ids.length * w + (ids.length - 1) * gap
        ids.forEach((id, i) => { pos[id] = { x: 320 - total / 2 + i * (w + gap), y, w, h } })
    }
    row(Array.from({ length: 8 }, (_, i) => `wheel${i}`), 34, 52, 52, 20)
    row(['n98', 'n99', 'n100', 'n65', 'n48', 'n47', 'n101', 'n102'], 112, 64, 34)
    row([33, 34, 35, 36, 37, 38, 39, 40].map(n => `dial${n}`), 170, 48, 48, 24)
    row([41, 42, 43, 44, 45, 46, 47, 48].map(n => `dial${n}`), 246, 48, 48, 24)
    row(['n80', 'n81', 'n82', 'n83', 'n84', 'n85', 'n86', 'n87'], 322, 64, 34)
    row(['n66', 'n67', 'n68', 'n69', 'n70', 'n110', 'n91', 'n88'], 366, 64, 34)
    row(['n95', 'n96', 'n92', 'n93', 'n94', 'n89', 'n90', 'n97'], 410, 64, 34)
    row(['n78', 'n76', 'n77', 'n79'], 454, 64, 34)
    return { height: 520, screen: null, scale: 1, pos, strips: {} }
}

// { height, screen: { x, y, w, h }, scale, pos: { controlId: { x, y, w, h } },
//   strips: { knobId: { x, y, w, h } } }
export function layoutFor(model) {
    if (cache[model]) return cache[model]
    const m = modelInfo(model)
    if (m.plus) return (cache[model] = plusLayout())
    if (m.sd) return (cache[model] = sdLayout(model, m))
    // Button grids use most of the picture's width
    const sx = m.grid ? 20 : SCREEN_X, sw = m.grid ? 600 : SCREEN_W
    const scale = sw / m.screen[0]
    const screen = { x: sx, y: SCREEN_Y, w: sw, h: m.screen[1] * scale }
    const pos = {}, strips = {}
    const ks = m.keySize * scale
    for (let i = 0; i < m.keys; i++) pos[`key${i}`] = { x: screen.x + m.keyX * scale + (i % m.cols) * ks, y: screen.y + Math.floor(i / m.cols) * ks, w: ks, h: ks }
    // Knobs in columns either side of the screen, one per key row
    const rowH = screen.h / 3
    for (const id of m.knobs) {
        const [side, row] = KNOB_SPOTS[id]
        pos[id] = { x: side ? 556 : 28, y: screen.y + row * rowH + rowH / 2 - 28, w: 56, h: 56 }
        if (m.strips) strips[id] = { x: side ? screen.x + 420 * scale : screen.x, y: screen.y + row * rowH, w: 60 * scale, h: rowH }
    }
    // Round buttons spread under the screen, 72px apart, centered
    let bottom = screen.y + screen.h
    if (m.round) {
        const y = bottom + 25, first = 320 - ((m.round - 1) * 72) / 2 - 21
        for (let i = 0; i < m.round; i++) pos[`btn${i}`] = { x: first + i * 72, y, w: 42, h: 42 }
        bottom = y + 42
    }
    if (m.ct) {
        pos.knobCT = { x: 212, y: 392, w: 216, h: 216 }
        for (const [id, [col, row]] of Object.entries(SQUARES)) {
            const left = ['home', 'enter', 'undo', 'save', 'keyboard', 'fnL'].includes(id)
            pos[id] = { x: (left ? 30 : 470) + col * 74, y: 392 + row * 76, w: 66, h: 66 }
        }
        bottom = 608
    }
    return (cache[model] = { height: Math.round(bottom + 30), screen, scale, pos, strips })
}
