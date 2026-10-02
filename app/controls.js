// Every physical control on the Loupedeck CT, with what it can do.
//  - triggers: events that can run actions
//  - display: size of the screen area that shows its current state (if any)
//  - led: whether it has a color LED
const PRESS = ['press', 'release']
const TURN = ['press', 'release', 'cw', 'ccw']

const keys = Array.from({ length: 12 }, (_, i) => ({
    id: `key${i}`, kind: 'key', label: `Touch key ${i + 1}`, triggers: PRESS, display: { w: 90, h: 90 },
}))

const knobs = [
    ['knobTL', 'Knob top left'], ['knobCL', 'Knob middle left'], ['knobBL', 'Knob bottom left'],
    ['knobTR', 'Knob top right'], ['knobCR', 'Knob middle right'], ['knobBR', 'Knob bottom right'],
].map(([id, label]) => ({ id, kind: 'knob', label, triggers: TURN, display: { w: 60, h: 90 } }))

const dial = [{ id: 'knobCT', kind: 'dial', label: 'Big dial', triggers: TURN, display: { w: 240, h: 240 } }]

const round = Array.from({ length: 8 }, (_, i) => ({
    id: `btn${i}`, kind: 'round', label: `Round button ${i + 1}`, triggers: PRESS, led: true,
}))

const square = [
    ['home', 'Circle'], ['enter', 'Enter'], ['undo', 'Undo'], ['save', 'Save'], ['keyboard', 'Keyboard'], ['fnL', 'Fn (left)'],
    ['a', 'A ▲'], ['b', 'B ▼'], ['c', 'C ◀'], ['d', 'D ▶'], ['fnR', 'Fn (right)'], ['e', 'E'],
].map(([id, label]) => ({ id, kind: 'square', label, triggers: PRESS }))

export const CONTROLS = [...keys, ...knobs, ...dial, ...round, ...square]
export const CONTROL_BY_ID = Object.fromEntries(CONTROLS.map(c => [c.id, c]))

// Which strip and row each knob's label is drawn on
export const STRIP_SLOTS = {
    knobTL: ['left', 0], knobCL: ['left', 1], knobBL: ['left', 2],
    knobTR: ['right', 0], knobCR: ['right', 1], knobBR: ['right', 2],
}

export function defaultState(control, n = 1) {
    const s = { name: n === 1 ? 'Default' : `State ${n}`, bg: '#101418', fg: '#e8eef5', text: '', fontSize: 20, image: null, fit: 'contain', actions: {} }
    if (control.kind === 'key') s.text = String(Number(control.id.slice(3)) + 1)
    if (control.kind === 'knob') { s.text = control.id.slice(4); s.fontSize = 16 }
    if (control.kind === 'dial') { s.text = 'Dial'; s.fontSize = 40 }
    if (control.led) s.led = '#000000'
    return s
}

export function defaultProfile() {
    return {
        version: 1,
        brightness: 0.8,
        controls: Object.fromEntries(CONTROLS.map(c => [c.id, { current: 0, states: [defaultState(c)] }])),
    }
}
