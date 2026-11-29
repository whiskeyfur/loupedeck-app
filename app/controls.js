// Every physical control across the supported devices, with what it can do.
import { SD_MODELS } from './sd-models.js'

//  - triggers: events that can run actions
//  - display: size of the screen area that shows its current state (if any)
//  - led: whether it has a color LED
// 'hold' fires when a control is held past its threshold, and takes the place
// of the 'release' that follows (see startHold in controller.js)
const PRESS = ['press', 'release', 'hold']
const TURN = ['press', 'release', 'hold', 'cw', 'ccw']

const keys = Array.from({ length: 15 }, (_, i) => ({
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

// Loupedeck+: no screens or LEDs; a USB MIDI device. Buttons send notes and
// dials send relative CCs. Loupedeck never published the map; the CCs and the
// notes marked with a label below come from darktable's Loupedeck shortcuts
// (note names there count C-1 as 0). The rest of the buttons are on the panel
// but their notes are unknown: they get placeholder notes (unverified: true),
// and anything the device sends that isn't mapped is reported in the log.
// `at` is each control's centre on the product photo the layout follows.
const PLUS_FADERS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'].map((name, i) => ({
    id: `wheel${i}`, kind: 'knob', fader: true, label: `${name} fader`, short: '', color: ['#e04040', '#f08a30', '#e8d040', '#50c060', '#40c0c0', '#4070e0', '#9050d0', '#d050a0'][i],
    triggers: TURN, display: null, midi: { note: 9 + i, cc: [1 + i, 9 + i, 17 + i] }, at: [268 + i * 35.9, 195],
}))
const PLUS_DIAL_LIST = [
    [48, 'Control Dial', 146, 230, true], [41, 'D1', 224, 253], [42, 'D2', 532, 337],
    [46, 'Contrast', 286, 277], [45, 'Clarity', 347, 277], [44, 'Shadows', 441, 277], [40, 'Highlights', 502, 277],
    [33, 'Exposure', 316, 337], [34, 'Blacks', 409, 337], [35, 'Whites', 471, 337],
    [38, 'Temperature', 594, 196], [39, 'Tint', 655, 196], [37, 'Vibrance', 562, 257], [36, 'Saturation', 623, 257],
]
const PLUS_DIALS = PLUS_DIAL_LIST.map(([cc, name, x, y, big]) => ({
    id: `dial${cc}`, kind: 'knob', label: name, short: name, big: Boolean(big), triggers: TURN, display: null, midi: { cc: [cc] }, at: [x, y],
}))
// [note, label, x, y, small round button?, unverified note?]
const PLUS_BUTTON_LIST = [
    [95, 'Undo', 68, 147], [96, 'Redo', 68, 177], [103, 'L1', 68, 205, 1, 1], [104, 'L2', 68, 228, 1, 1], [105, 'L3', 68, 253, 1, 1],
    [65, 'Col', 68, 281, 0, 1], [106, 'Shift', 68, 310, 0, 1], [107, 'Ctrl', 107, 310, 0, 1], [108, '⌘', 146, 310, 0, 1], [109, 'Alt', 186, 310, 0, 1], [111, 'Tab', 224, 310, 0, 1],
    [92, 'Copy', 68, 339], [93, 'Paste', 107, 339], [112, 'Fn', 146, 339, 1, 1], [113, 'C1', 186, 339, 0, 1], [114, 'C2', 224, 339, 0, 1],
    [115, 'Custom Mode', 146, 147, 0, 1], [101, 'Clr/BW', 186, 147, 0, 1], [98, 'Hue', 224, 147], [99, 'Sat', 224, 176], [100, 'Lum', 224, 205],
    [80, 'P1', 268, 142, 1], [81, 'P2', 304, 142, 1], [82, 'P3', 340, 142, 1], [83, 'P4', 376, 142, 1], [84, 'P5', 411, 142, 1], [85, 'P6', 447, 142, 1], [86, 'P7', 483, 142, 1], [87, 'P8', 519, 142, 1],
    [116, 'C3', 376, 246, 1, 1], [117, 'C4', 411, 246, 1, 1],
    [94, 'Before After', 582, 147], [97, 'Screen Mode', 621, 147], [88, 'Export', 659, 147],
    [118, 'C5', 582, 309, 1, 1], [76, '▲', 621, 309], [119, 'C6', 659, 309, 1, 1], [78, '◀', 582, 338], [77, '▼', 621, 338], [79, '▶', 659, 338],
]
const PLUS_BUTTONS = PLUS_BUTTON_LIST.map(([note, name, x, y, small, unverified]) => ({
    id: `n${note}`, kind: small ? 'round' : 'square', label: name, short: name, triggers: PRESS, midi: { note }, at: [x, y], unverified: Boolean(unverified),
}))
export const PLUS_CONTROLS = [...PLUS_FADERS, ...PLUS_DIALS, ...PLUS_BUTTONS]

export const CONTROL_BY_ID = Object.fromEntries([...CONTROLS, ...PLUS_CONTROLS].map(c => [c.id, c]))

// The devices: their key grid on the touch screen (keyX = where the first
// column starts, in screen pixels), knobs, round LED buttons, and whether they
// have the side strips (which show knob labels), the CT's dial and square
// buttons. The Razer Stream Controller is a rebadged Loupedeck Live.
export const SIX_KNOBS = ['knobTL', 'knobCL', 'knobBL', 'knobTR', 'knobCR', 'knobBR']
// Filled by the deck mods (mods/decks/<id>), each of which registers the
// shape of one model. Empty until they load, so nothing here names a deck:
// a deck that's switched off is a deck the rest of the app never hears of.
export const MODEL_INFO = {}
export function registerDeck(id, info) { MODEL_INFO[id] = info }

// The renderer can't read the mods directory (it's sandboxed behind the
// preload), so the main process sends it what it loaded and this puts it in
// place before anything asks for a model.
export function setDecks({ info, sd, web } = {}) {
    webDeck = Boolean(web)
    for (const key of Object.keys(MODEL_INFO)) delete MODEL_INFO[key]
    for (const [id, i] of Object.entries(info ?? {})) MODEL_INFO[id] = i
    SD_MODEL_IDS.length = 0
    for (const id of sd ?? []) SD_MODEL_IDS.push(id)
}

// What a model answers to when its deck mod isn't loaded: a deck with
// nothing on it, so the editor draws an empty device rather than throwing
const NO_DECK = { name: 'Unknown deck', keys: 0, cols: 0, keySize: 90, screen: null, keyX: 0, strips: false, knobs: [], round: 0 }

// A virtual "button grid" of any size: model id "grid:<cols>x<rows>"
export const GRID_MAX = { cols: 100, rows: 100 }
export function gridModel(cols, rows) {
    return `grid:${Math.min(GRID_MAX.cols, Math.max(1, cols | 0))}x${Math.min(GRID_MAX.rows, Math.max(1, rows | 0))}`
}

// Stream Decks (Elgato, and the Corsair Galleon's built-in one): model id
// "sd:<library model id>". Their controls come from the library: LCD keys,
// plain or RGB-lit buttons (pedal, Neo's touch points), dials ("encoders")
// and LCD strips, each at a row/column on the device.
// Filled by the Stream Deck mods (mods/decks/sd-<id>), the same way the
// Loupedeck-family ones fill MODEL_INFO. The shape of each still comes from
// the library (SD_MODELS); the mod decides whether this app offers it at all.
// Kept as one array throughout, so importers see what is registered.
export const SD_MODEL_IDS = []
export function registerSdDeck(id) {
    if (!SD_MODELS[id]) return false
    if (!SD_MODEL_IDS.includes(`sd:${id}`)) SD_MODEL_IDS.push(`sd:${id}`)
    return true
}

// Is this model one the app has a deck mod for? Detection asks before it
// adopts a unit, and the editor before it offers one.
export function deckKnown(model) {
    return String(model ?? '').startsWith('sd:') ? SD_MODEL_IDS.includes(model) : Boolean(MODEL_INFO[model])
}

// Phones and tablets are a deck too, but their models are made up on the spot
// ("web:4x3:90"), so there's nothing to list -- just whether the mod is on.
let webDeck = false
export function registerWebDeck() { webDeck = true }
export const webDeckOn = () => webDeck

// The same question for something already in the registry. Button grids and
// phones aren't deck mods and are always usable; everything else needs its
// deck mod loaded, or the app would keep a tab for a deck it can no longer
// describe and go on trying to connect to it.
export function deckUsable(model) {
    const id = String(model ?? '')
    if (id.startsWith('web:')) return webDeck
    // A button grid is the app's own doing, not a deck mod
    return id.startsWith('grid:') || deckKnown(id)
}
const sdControlsCache = {}
function sdControls(model) {
    const spec = SD_MODELS[model.slice(3)]
    if (!spec) return []
    return (sdControlsCache[model] ??= spec.controls.map(c => {
        const at = { row: c.row, column: c.column, rowSpan: c.rowSpan ?? 1, columnSpan: c.columnSpan ?? 1 }
        if (c.type === 'button' && c.feedbackType === 'lcd') return { id: `key${c.index}`, kind: 'key', label: `Key ${c.index + 1}`, triggers: PRESS, display: { w: c.pixelSize.width, h: c.pixelSize.height }, at, index: c.index }
        if (c.type === 'button') return { id: `btn${c.index}`, kind: c.feedbackType === 'rgb' ? 'round' : 'square', label: c.feedbackType === 'rgb' ? `Touch point ${c.index + 1}` : `Button ${c.index + 1}`, triggers: PRESS, led: c.feedbackType === 'rgb', at, index: c.index }
        if (c.type === 'encoder') return { id: `enc${c.index}`, kind: 'knob', label: `Dial ${c.index + 1}`, triggers: TURN, display: null, at, index: c.index }
        return { id: 'lcd', kind: 'lcd', label: 'Screen', triggers: PRESS, display: { w: c.pixelSize.width, h: c.pixelSize.height }, at }
    }))
}

export function modelInfo(model) {
    if (model?.startsWith('sd:')) {
        // A Stream Deck whose mod isn't loaded answers as an empty deck, the
        // same as any other: the library still knows its shape, but this app
        // has been told not to offer it
        if (!SD_MODEL_IDS.includes(model)) return NO_DECK
        const spec = SD_MODELS[model.slice(3)]
        const controls = sdControls(model)
        return { name: spec?.name ?? model, sd: true, keys: controls.filter(c => c.kind === 'key').length, screen: null, knobs: [], round: 0,
            cols: Math.max(1, ...controls.map(c => c.at.column + c.at.columnSpan)), rows: Math.max(1, ...controls.map(c => c.at.row + c.at.rowSpan)) }
    }
    // A phone or tablet in its browser: "web:<cols>x<rows>:<key pixels>[:<keys>]"
    // (cols x rows is the plain grid; a set-up can use more keys than that,
    // up to <keys>, which grows to fit the set-ups)
    const w = /^web:(\d+)x(\d+):(\d+)(?::(\d+))?$/.exec(model ?? '')
    if (w) {
        const cols = Number(w[1]), rows = Number(w[2]), keySize = Number(w[3])
        return { name: 'Phone or tablet', keys: Math.max(cols * rows, Number(w[4]) || 0), cols, rows, keySize, screen: [cols * keySize, rows * keySize], keyX: 0, strips: false, knobs: [], round: 0, grid: true, web: true }
    }
    const g = /^grid:(\d+)x(\d+)$/.exec(model ?? '')
    // A model with no deck mod loaded answers as an empty deck. Never another
    // deck's shape: a CT profile must not quietly be drawn as a Live.
    if (!g) return MODEL_INFO[model] ?? NO_DECK
    const cols = Number(g[1]), rows = Number(g[2])
    // Smaller keys for big grids so the whole thing stays a sensible size
    const keySize = Math.max(16, Math.min(90, Math.floor(1600 / cols), Math.floor(1200 / rows)))
    return { name: `Button Grid ${cols}×${rows}`, keys: cols * rows, cols, rows, keySize, screen: [cols * keySize, rows * keySize], keyX: 0, strips: false, knobs: [], round: 0, grid: true }
}

// A control by id; keys beyond the 15 the hardware has exist on grids
export function controlById(id) {
    if (CONTROL_BY_ID[id]) return CONTROL_BY_ID[id]
    const n = /^key(\d+)$/.exec(id)
    return n ? { id, kind: 'key', label: `Touch key ${Number(n[1]) + 1}`, triggers: PRESS, display: { w: 90, h: 90 } } : undefined
}

const modelControls = {}
export function controlsFor(model) {
    const m = modelInfo(model)
    if (m.plus) return PLUS_CONTROLS
    if (m.sd) return sdControls(model)
    const keyCount = Math.max(m.keys, 15)
    const all = [...Array.from({ length: keyCount }, (_, i) => controlById(`key${i}`)), ...CONTROLS.filter(c => c.kind !== 'key')]
    return (modelControls[model] ??= all.flatMap(c => {
        if (c.kind === 'key') return Number(c.id.slice(3)) < m.keys ? [{ ...c, display: { w: m.keySize, h: m.keySize }, label: m.keySize === 96 ? c.label.replace('Touch key', 'Key') : c.label }] : []
        // Without side strips a knob has nowhere to show a label
        if (c.kind === 'knob') return m.knobs.includes(c.id) ? [m.strips ? c : { ...c, display: null }] : []
        if (c.kind === 'round') return Number(c.id.slice(3)) < m.round ? [c] : []
        return m.ct ? [c] : [] // dial and square buttons
    }))
}

// Which strip and row each knob's label is drawn on
export const STRIP_SLOTS = {
    knobTL: ['left', 0], knobCL: ['left', 1], knobBL: ['left', 2],
    knobTR: ['right', 0], knobCR: ['right', 1], knobBR: ['right', 2],
}

export function defaultState(control, n = 1) {
    const s = { name: n === 1 ? 'Default' : `State ${n}`, bg: '#101418', fg: '#e8eef5', text: '', fontSize: 20, image: null, fit: 'contain', actions: {} }
    if (control.kind === 'key') {
        s.text = String(Number(control.id.slice(3)) + 1)
        // Text sized to the key: small grid keys and big Stream Deck keys
        if (control.display?.w < 60) s.fontSize = Math.round(control.display.w * 0.38)
        else if (control.display?.w > 100) s.fontSize = Math.round(control.display.w * 0.3)
    }
    if (control.kind === 'knob') { s.text = control.id.slice(4); s.fontSize = 16 }
    if (control.kind === 'dial') { s.text = 'Dial'; s.fontSize = 40 }
    if (control.kind === 'lcd') { s.text = 'Screen'; s.fontSize = Math.round(control.display.h / 3) }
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

// Which game a page belongs to: 'none', or the id of a loaded game mod
export const pageModule = page => page?.module ?? 'none'

// A page with every key of the model defined (numbered), as the first page starts out
export function fullPage(name, model = 'ct') {
    const page = newPage(name)
    for (const c of controlsFor(model)) if (isPaged(c.id)) page.keys[c.id] = { current: 0, states: [defaultState(c)] }
    return page
}

const masterKeys = {}
function masterKey(id) {
    return (masterKeys[id] ??= { current: 0, states: [{ ...defaultState(controlById(id)), name: 'Blank', text: '' }] })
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

// A phone or tablet page laid out as all buttons (no screen space, its buttons
// set-up ignored): picked as its parent ("All buttons"), and passed on to its
// child pages
export const ALL_BUTTONS = '__all_buttons'
export function pageAllButtons(profile, page) {
    const seen = new Set()
    for (let p = profile.pages[page]; p && !seen.has(p.id); p = profile.pages.find(x => x.id === p.parent)) {
        if (p.layout === 'buttons') return true
        seen.add(p.id)
    }
    return false
}

// The stored data ({ current, states }) for a control, on the given page
export function controlData(profile, id, page = profile.page) {
    return isPaged(id) ? resolveKey(profile, page, id).data : profile.controls[id]
}

export function defaultProfile(model = 'ct') {
    return {
        version: 4,
        brightness: 0.8,
        page: 0,
        pages: [{ ...fullPage('Page 1', model), module: 'none' }],
        controls: Object.fromEntries(controlsFor(model).filter(c => !isPaged(c.id)).map(c => [c.id, { current: 0, states: [defaultState(c)] }])),
    }
}

// Bring an older or partial profile up to the current shape
export function upgradeProfile(saved, model = 'ct') {
    const fresh = defaultProfile(model)
    saved.controls ??= {}
    if (!saved.pages?.length) {
        // Version 1 kept the touch keys with the other controls: they become page 1
        const page = fullPage('Page 1', model)
        for (const id of PAGED_IDS) if (saved.controls[id]?.states?.length) page.keys[id] = saved.controls[id]
        saved.pages = [page]
    }
    for (const id of PAGED_IDS) delete saved.controls[id]
    for (const page of saved.pages) {
        page.id ??= newId()
        page.parent ??= null
        page.keys ??= {}
        // A fact about old files, not about this app knowing the game:
        // profiles from before game modules existed were all Elite's, so
        // that is what their pages are. If no Elite mod is installed the
        // pages simply belong to a game that isn't there.
        if ((saved.version ?? 1) < 4) page.module ??= 'elite'
        page.module ??= 'none'
    }
    for (const c of controlsFor(model)) if (!isPaged(c.id) && !saved.controls[c.id]?.states?.length) saved.controls[c.id] = fresh.controls[c.id]
    // Likewise: apps are chosen per game, and in those old files they
    // were all Elite's
    if (saved.apps && !saved.gameApps) saved.gameApps = { elite: saved.apps }
    delete saved.apps
    saved.page = Math.min(Math.max(0, saved.page ?? 0), saved.pages.length - 1)
    saved.version = 4
    return saved
}
