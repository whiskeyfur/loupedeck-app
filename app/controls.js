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

// Touch keys belong to pages; every other control is shared by all pages
export const isPaged = id => /^key\d+$/.test(id)
export const PAGED_IDS = CONTROLS.filter(c => isPaged(c.id)).map(c => c.id)

export function newPage(name) {
    return { name, keys: Object.fromEntries(PAGED_IDS.map(id => [id, { current: 0, states: [defaultState(CONTROL_BY_ID[id])] }])) }
}

// The stored data ({ current, states }) for a control, on the given page
export function controlData(profile, id, page = profile.page) {
    return isPaged(id) ? profile.pages[page]?.keys[id] : profile.controls[id]
}

export function defaultProfile() {
    return {
        version: 2,
        brightness: 0.8,
        page: 0,
        pages: [newPage('Page 1')],
        controls: Object.fromEntries(CONTROLS.filter(c => !isPaged(c.id)).map(c => [c.id, { current: 0, states: [defaultState(c)] }])),
    }
}

// Bring an older or partial profile up to the current shape
export function upgradeProfile(saved) {
    const fresh = defaultProfile()
    saved.controls ??= {}
    if (!saved.pages?.length) {
        // Version 1 kept the touch keys with the other controls: they become page 1
        const page = newPage('Page 1')
        for (const id of PAGED_IDS) if (saved.controls[id]?.states?.length) page.keys[id] = saved.controls[id]
        saved.pages = [page]
    }
    for (const id of PAGED_IDS) delete saved.controls[id]
    for (const page of saved.pages) for (const id of PAGED_IDS) if (!page.keys?.[id]?.states?.length) (page.keys ??= {})[id] = newPage('').keys[id]
    for (const c of CONTROLS) if (!isPaged(c.id) && !saved.controls[c.id]?.states?.length) saved.controls[c.id] = fresh.controls[c.id]
    saved.page = Math.min(Math.max(0, saved.page ?? 0), saved.pages.length - 1)
    saved.version = 2
    return saved
}
