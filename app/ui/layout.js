// Where every control sits on the device pictures (640px wide, traced from
// the real hardware). Shared by the editor and the virtual device windows.
// Positions on the 640x650 device picture (traced from the real CT layout)
export const KEY_W = 424 * 90 / 480, STRIP_W = 424 * 60 / 480, ROW_H = 239 / 3
export const LAYOUT = {
    knobTL: { x: 28, y: 52, w: 56, h: 56 }, knobCL: { x: 28, y: 128, w: 56, h: 56 }, knobBL: { x: 28, y: 204, w: 56, h: 56 },
    knobTR: { x: 556, y: 52, w: 56, h: 56 }, knobCR: { x: 556, y: 128, w: 56, h: 56 }, knobBR: { x: 556, y: 204, w: 56, h: 56 },
    knobCT: { x: 212, y: 392, w: 216, h: 216 },
}
for (let i = 0; i < 12; i++) LAYOUT[`key${i}`] = { x: 108 + STRIP_W + (i % 4) * KEY_W, y: 36 + Math.floor(i / 4) * ROW_H, w: KEY_W, h: ROW_H }
for (let i = 0; i < 8; i++) LAYOUT[`btn${i}`] = { x: 46 + i * 72, y: 300, w: 42, h: 42 }
export const SQUARES = { home: [0, 0], enter: [1, 0], undo: [0, 1], save: [1, 1], keyboard: [0, 2], fnL: [1, 2], a: [0, 0], b: [1, 0], c: [0, 1], d: [1, 1], fnR: [0, 2], e: [1, 2] }
for (const [id, [col, row]] of Object.entries(SQUARES)) {
    const left = ['home', 'enter', 'undo', 'save', 'keyboard', 'fnL'].includes(id)
    LAYOUT[id] = { x: (left ? 30 : 470) + col * 74, y: 392 + row * 76, w: 66, h: 66 }
}
export const STRIP_SLOTS = { knobTL: [0, 0], knobCL: [0, 1], knobBL: [0, 2], knobTR: [1, 0], knobCR: [1, 1], knobBR: [1, 2] }
export const ROUND_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8']

export const DEVICE_HEIGHT = { ct: 650, rsc: 372 }
// The touch screen area (480x270 device pixels) on the picture
export const SCREEN = { x: 108, y: 36, w: 424, h: 239 }
