// Where every control sits on each device picture (640px wide, proportions
// traced from the real hardware). Shared by the editor and the virtual
// device windows.
import { modelInfo } from '../controls.js'

export const ROUND_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8']
const SQUARES = { home: [0, 0], enter: [1, 0], undo: [0, 1], save: [1, 1], keyboard: [0, 2], fnL: [1, 2], a: [0, 0], b: [1, 0], c: [0, 1], d: [1, 1], fnR: [0, 2], e: [1, 2] }
const KNOB_SPOTS = { knobTL: [0, 0], knobCL: [0, 1], knobBL: [0, 2], knobTR: [1, 0], knobCR: [1, 1], knobBR: [1, 2] }
const SCREEN_X = 108, SCREEN_Y = 36, SCREEN_W = 424

const cache = {}

// { height, screen: { x, y, w, h }, scale, pos: { controlId: { x, y, w, h } },
//   strips: { knobId: { x, y, w, h } } }
export function layoutFor(model) {
    if (cache[model]) return cache[model]
    const m = modelInfo(model)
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
