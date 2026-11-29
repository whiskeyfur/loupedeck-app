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
// cells are as big as fit 600px across and 560px down. An LCD strip spans the
// full width of its columns at its own aspect ratio, so its row is as tall as
// the strip needs (e.g. the Galleon's big screen right above its keys).
// With a calibration ({ left, right, colLeft, colRight }: the screen pixels
// that line up with the centres of two key columns), the strip is sized and
// placed from those instead of filling its columns.
function sdLayout(model, m, calibration) {
    const controls = controlsFor(model)
    const lcd = controls.find(c => c.kind === 'lcd')
    const gapOf = cell => cell * 0.12
    const cal = lcd && calibration?.right > calibration?.left ? calibration : null
    // Picture pixels per screen pixel
    const lcdScale = cell => cal ? ((cal.colRight - cal.colLeft) * cell) / (cal.right - cal.left) : (lcd.at.columnSpan * cell - gapOf(cell)) / lcd.display.w
    const lcdRowH = cell => lcd ? lcd.display.h * lcdScale(cell) + gapOf(cell) : 0
    // Pick the cell size so the whole device (with the strip's row) fits
    let cell = Math.min(110, 600 / m.cols)
    const rowsH = c => (m.rows - (lcd ? lcd.at.rowSpan : 0)) * c + lcdRowH(c)
    if (rowsH(cell) > 560) cell *= 560 / rowsH(cell)
    const gap = gapOf(cell)
    const rowH = r => lcd && r >= lcd.at.row && r < lcd.at.row + lcd.at.rowSpan ? lcdRowH(cell) / lcd.at.rowSpan : cell
    const rowY = r => { let y = 34; for (let i = 0; i < r; i++) y += rowH(i); return y }
    const left = 320 - (m.cols * cell) / 2
    const pos = {}
    for (const c of controls) {
        const x = left + c.at.column * cell + gap / 2, y = rowY(c.at.row) + gap / 2
        const w = c.at.columnSpan * cell - gap
        let h = 0
        for (let r = c.at.row; r < c.at.row + c.at.rowSpan; r++) h += rowH(r)
        h -= gap
        if (c.kind === 'lcd' && cal) {
            const k = lcdScale(cell), centre = col => left + col * cell + cell / 2
            pos[c.id] = { x: centre(cal.colLeft) - cal.left * k, y, w: c.display.w * k, h }
        } else if (c.kind === 'lcd') pos[c.id] = { x, y, w, h }
        else if (c.kind === 'knob' || c.kind === 'round') { const sz = Math.min(w, h) * (c.kind === 'round' ? 0.6 : 0.8); pos[c.id] = { x: x + (w - sz) / 2, y: y + (h - sz) / 2, w: sz, h: sz } }
        else pos[c.id] = { x, y, w, h }
    }
    return { height: Math.round(rowY(m.rows) + 30), screen: null, scale: 1, pos, strips: {} }
}

// Loupedeck+: laid out like the product photo (each control's `at` is its
// centre there), scaled up to a 920px-wide picture
function plusLayout() {
    const k = 1.35, X = x => (x - 40) * k + 20, Y = y => (y - 125) * k + 20
    const pos = {}
    for (const c of controlsFor('plus')) {
        const [cx, cy] = c.at
        const [w, h] = c.fader ? [20, 72] : c.kind === 'knob' ? (c.big ? [78, 78] : [36, 36]) : c.kind === 'round' ? [22, 22] : [44, 28]
        pos[c.id] = { x: X(cx) - w / 2, y: Y(cy) - h / 2, w, h }
    }
    return { width: 920, height: 360, screen: null, scale: 1, pos, strips: {} }
}

// calibration: a device's measured screen alignment (see Controller.calibrate)
export function layoutFor(model, calibration) {
    if (calibration) return sdLayout(model, modelInfo(model), calibration)
    if (cache[model]) return cache[model]
    const m = modelInfo(model)
    if (m.plus) return (cache[model] = plusLayout())
    if (m.sd) return (cache[model] = sdLayout(model, m))
    // A deck whose mod isn't loaded has no screen and no keys. Draw the empty
    // frame rather than throwing: the device is still in the registry, and the
    // editor has to be able to show it to say there's nothing there.
    if (!m.screen) return (cache[model] = { screen: { x: SCREEN_X, y: SCREEN_Y, w: SCREEN_W, h: 270 }, pos: {}, strips: {}, height: SCREEN_Y + 270 + 40 })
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

// A phone or tablet as set up on the device (web/page.html): its cell grid
// for the screen size it's at now, buttons on the cells chosen, the biggest
// block of the rest as screen space (where an app shows), filler elsewhere.
// Without a set-up for that size, the plain grid.
// The set-up for the screen's size and angle (see confNow in web/page.html)
export function webConf(web) {
    if (!web?.screen) return null
    const b = web.buttons ?? {}, size = `${Math.round(web.screen.w)}x${Math.round(web.screen.h)}`
    // Tilted (not turned) upside down: the right-way-up set-up, as the page turns its picture back
    const raw = web.screen.angle ?? 0, a = web.flipMode === 'tilt' && (raw === 180 || raw === 270) ? (raw + 180) % 360 : raw
    const flip = c => c && { ...c, cells: c.cells.map(i => c.cols * c.rows - 1 - i) }
    if (b[`${size}@${a}`]) return b[`${size}@${a}`]
    if (b[`${size}@${(a + 180) % 360}`]) return flip(b[`${size}@${(a + 180) % 360}`])
    const old = b[size], oldAngle = web.screen.w > web.screen.h ? 90 : 0
    return old ? (a === oldAngle || a === 0 ? old : a === (oldAngle + 180) % 360 ? flip(old) : null) : null
}

// widgets: display apps placed on screen cells ({ keys, cells }); their keys
// sit on those cells and buttons take the other keys, lowest first
// allButtons: the page ignores the set-up; every cell of the plain grid is a
// button, though apps can still take cells
export function webLayout(model, web, widgets = [], allButtons = false) {
    const m = modelInfo(model)
    const conf = allButtons ? null : webConf(web)
    if (!conf) {
        // The plain grid, turned the way the device is
        const landscape = web?.screen && web.screen.w > web.screen.h
        const c = landscape ? Math.max(m.cols, m.rows) : Math.min(m.cols, m.rows), r = (m.cols * m.rows) / c
        return cellLayout(c, r, [...Array(m.cols * m.rows).keys()], m.keys, allButtons ? widgets : [])
    }
    return cellLayout(conf.cols, conf.rows, [...conf.cells].sort((a, b) => a - b), m.keys, widgets)
}

function cellLayout(c, r, buttons, keys, widgets = []) {
    const s = Math.min(600 / c, 520 / r)
    const x0 = 20 + (600 - c * s) / 2, y0 = 20
    const cell = i => ({ x: x0 + (i % c) * s, y: y0 + Math.floor(i / c) * s, w: s, h: s })
    const pos = {}
    const widgetKeys = new Set(widgets.flatMap(w => w.keys)), widgetCells = new Set(widgets.flatMap(w => w.cells))
    const buttonKeys = [...Array(keys).keys()].map(k => `key${k}`).filter(k => !widgetKeys.has(k))
    // A button cell under an app keeps its key (hidden), so the others don't move
    const keyOfCell = {}
    buttons.slice(0, buttonKeys.length).forEach((cellIndex, k) => { if (!widgetCells.has(cellIndex)) { pos[buttonKeys[k]] = cell(cellIndex); keyOfCell[cellIndex] = buttonKeys[k] } })
    for (const w of widgets) w.keys.forEach((k, i) => { if (w.cells[i] != null && w.cells[i] < c * r) pos[k] = cell(w.cells[i]) })
    const isScreen = i => !buttons.includes(i) && !widgetCells.has(i)
    // Biggest rectangle of screen cells
    let best = null
    const hts = new Array(c).fill(0)
    for (let y = 0; y < r; y++) {
        for (let x = 0; x < c; x++) hts[x] = isScreen(y * c + x) ? hts[x] + 1 : 0
        for (let x = 0; x < c; x++) {
            let h = Infinity
            for (let x2 = x; x2 < c && hts[x2]; x2++) {
                h = Math.min(h, hts[x2])
                const area = h * (x2 - x + 1)
                if (!best || area > best.area) best = { area, x, y: y - h + 1, w: x2 - x + 1, h }
            }
        }
    }
    const inBest = i => best && i % c >= best.x && i % c < best.x + best.w && Math.floor(i / c) >= best.y && Math.floor(i / c) < best.y + best.h
    const fillers = []
    for (let i = 0; i < c * r; i++) if (isScreen(i) && !inBest(i)) fillers.push(cell(i))
    const app = best ? { x: x0 + best.x * s, y: y0 + best.y * s, w: best.w * s, h: best.h * s } : null
    const free = [...Array(c * r).keys()].filter(i => !buttons.includes(i) && !widgetCells.has(i))
    return { width: 640, height: Math.round(y0 + r * s + 20), screen: { x: x0, y: y0, w: c * s, h: r * s }, scale: 1, pos, strips: {}, web: { fillers, app, grid: { c, r, s, x0, y0, free, buttons, keyOfCell } } }
}
