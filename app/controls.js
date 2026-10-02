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

// Which controls each device has. The Razer Stream Controller is a Loupedeck
// Live: same keys, knobs and round buttons as the CT, without the dial and
// square buttons.
export const MODEL_CONTROLS = {
    ct: CONTROLS,
    rsc: CONTROLS.filter(c => ['key', 'knob', 'round'].includes(c.kind)),
}
export const controlsFor = model => MODEL_CONTROLS[model] ?? CONTROLS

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

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// A page only stores the keys it defines; the rest come from its parent page,
// that page's parent, and so on, ending at a hidden master page of blank keys.
export function newPage(name, parent = null) {
    return { id: newId(), name, parent, keys: {} }
}

// A page with every key defined (numbered), as the first page starts out
function fullPage(name) {
    const page = newPage(name)
    for (const id of PAGED_IDS) page.keys[id] = { current: 0, states: [defaultState(CONTROL_BY_ID[id])] }
    return page
}

const masterKeys = {}
function masterKey(id) {
    return (masterKeys[id] ??= { current: 0, states: [{ ...defaultState(CONTROL_BY_ID[id]), name: 'Blank', text: '' }] })
}

// Where a key on a page comes from: { data, owner } with owner the index of
// the page that defines it, or -1 for the hidden master page
export function resolveKey(profile, page, id) {
    const seen = new Set()
    let index = page
    while (index >= 0 && profile.pages[index] && !seen.has(index)) {
        seen.add(index)
        const pg = profile.pages[index]
        if (pg.keys?.[id]?.states?.length) return { data: pg.keys[id], owner: index }
        index = pg.parent ? profile.pages.findIndex(p => p.id === pg.parent) : -1
    }
    return { data: masterKey(id), owner: -1 }
}

// Pages that may be chosen as the parent of `page` (not itself or its descendants)
export function parentChoices(profile, page) {
    const pg = profile.pages[page]
    const isDescendant = candidate => {
        const seen = new Set()
        for (let p = candidate; p && !seen.has(p.id); p = profile.pages.find(x => x.id === p.parent)) {
            if (p.id === pg.id) return true
            seen.add(p.id)
        }
        return false
    }
    return profile.pages.map((p, i) => i).filter(i => !isDescendant(profile.pages[i]))
}

// The stored data ({ current, states }) for a control, on the given page
export function controlData(profile, id, page = profile.page) {
    return isPaged(id) ? resolveKey(profile, page, id).data : profile.controls[id]
}

export function defaultProfile(model = 'ct') {
    return {
        version: 3,
        brightness: 0.8,
        page: 0,
        pages: [fullPage('Page 1')],
        controls: Object.fromEntries(controlsFor(model).filter(c => !isPaged(c.id)).map(c => [c.id, { current: 0, states: [defaultState(c)] }])),
    }
}

// Bring an older or partial profile up to the current shape
export function upgradeProfile(saved, model = 'ct') {
    const fresh = defaultProfile(model)
    saved.controls ??= {}
    if (!saved.pages?.length) {
        // Version 1 kept the touch keys with the other controls: they become page 1
        const page = fullPage('Page 1')
        for (const id of PAGED_IDS) if (saved.controls[id]?.states?.length) page.keys[id] = saved.controls[id]
        saved.pages = [page]
    }
    for (const id of PAGED_IDS) delete saved.controls[id]
    for (const page of saved.pages) {
        page.id ??= newId()
        page.parent ??= null
        page.keys ??= {}
    }
    for (const c of controlsFor(model)) if (!isPaged(c.id) && !saved.controls[c.id]?.states?.length) saved.controls[c.id] = fresh.controls[c.id]
    saved.page = Math.min(Math.max(0, saved.page ?? 0), saved.pages.length - 1)
    saved.version = 3
    return saved
}
