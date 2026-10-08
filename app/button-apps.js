// Button apps: apps that take over a block of buttons on a page (rather than
// a screen strip). Dragged onto the device picture in the editor; stored on
// the page as { id, type, cols, rows, keys: [key ids, row by row] }.
//
// Each app class has static title, description, min and max [cols, rows],
// optional static live (redrawn when its game's state changes), optional
// static touchActions = false (a press is only the app's own: the keyboard;
// otherwise a press also runs the actions set on it in the editor); instances
// get (record, shared) and answer state(i) (the look of slot i, a key state)
// and press(i) -> { send: key combo, action: a game action, redraw }.
// Game modules register their own (modules/<game>/button-apps.js); the
// keyboard here works everywhere.
//
// An app can declare `static config` (a list of { key, label, placeholder })
// for settings the editor collects into record.config, and `static holdMs` to
// act on the tap and on being held rather than the moment the key goes down.
//
// Keyboard: types into whatever has focus, through the virtual keyboard.
// Letters, then numbers and symbols, spread over as many layers as the block
// needs; the bottom row has Shift (one letter), the layer key, Space,
// Backspace and Enter.

const REGISTRY = {} // type -> { App, module }
export function registerButtonApps(module, apps) {
    for (const [type, App] of Object.entries(apps)) REGISTRY[type] = { App, module }
}
// The ones for a game ('core' ones always), as the editor lists them
export const buttonAppList = (modules = null) => Object.fromEntries(Object.entries(REGISTRY)
    .filter(([, r]) => r.module === 'core' || !modules || modules.includes(r.module))
    .map(([type, r]) => [type, { title: r.App.title, description: r.App.description, min: r.App.min, max: r.App.max, size: r.App.size ?? r.App.min, display: Boolean(r.App.display), touchActions: r.App.touchActions !== false, config: r.App.config ?? null, holdMs: r.App.holdMs ?? 0, module: r.module }]))
// (read each static by name: subclasses inherit them, which spreading would miss)
export const buttonAppDef = type => {
    const r = REGISTRY[type]
    if (!r) return null
    const A = r.App
    return { App: A, module: r.module, title: A.title, description: A.description, min: A.min, max: A.max, size: A.size ?? A.min, live: Boolean(A.live), display: Boolean(A.display), touchActions: A.touchActions !== false, config: A.config ?? null, holdMs: A.holdMs ?? 0, defaultActions: A.defaultActions ?? [] }
}

// Character -> key combo for the virtual keyboard (US layout)
const SHIFTED = { '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', '_': 'minus', '+': 'equal', '?': 'slash', ':': 'semicolon', '"': 'apostrophe', '<': 'comma', '>': 'dot', '{': 'leftbrace', '}': 'rightbrace', '|': 'backslash', '~': 'grave' }
const PLAIN = { '.': 'dot', ',': 'comma', '-': 'minus', '/': 'slash', ';': 'semicolon', "'": 'apostrophe', '=': 'equal', '[': 'leftbrace', ']': 'rightbrace', '\\': 'backslash', '`': 'grave' }
export function comboFor(ch) {
    if (/^[a-z0-9]$/.test(ch)) return ch
    if (/^[A-Z]$/.test(ch)) return `shift+${ch.toLowerCase()}`
    if (PLAIN[ch]) return PLAIN[ch]
    if (SHIFTED[ch]) return `shift+${SHIFTED[ch]}`
    return null
}

const CONTROLS = ['shift', 'layer', 'space', 'back', 'enter']
const LABELS = { shift: '⇧', space: 'Space', back: '⌫', enter: '⏎' }
const QWERTY = 'qwertyuiopasdfghjklzxcvbnm', ABC = 'abcdefghijklmnopqrstuvwxyz'
const NUMBERS = '1234567890', SYMBOLS = ".,?!'\"-/:;()@&=+_*#%$<>[]{}|~^`\\"

export class KeyboardApp {
    static title = 'Keyboard'
    static description = 'Types letters, numbers and symbols into the app in focus'
    static min = [8, 3]
    static max = [14, 6]
    static touchActions = false // every press is a letter
    layer = 0
    shift = false

    constructor(record) {
        this.record = record
        const n = record.cols * record.rows
        const per = n - CONTROLS.length
        // Wide enough for QWERTY rows: keep the familiar order
        const chunk = s => { const out = []; for (let i = 0; i < s.length; i += per) out.push([...s.slice(i, i + per)]); return out }
        const qwerty = this.qwertyRows(record.cols, per)
        const letters = qwerty ? [qwerty] : chunk(record.cols >= 10 ? QWERTY : ABC)
        this.layers = [...letters.map((c, i, all) => ({ name: all.length > 1 ? `abc${i + 1}` : 'abc', chars: c })), ...chunk(NUMBERS + SYMBOLS).map((c, i, all) => ({ name: all.length > 1 ? `123 ${i + 1}` : '123', chars: c }))]
    }

    // QWERTY in its three rows, one per key row, when the block is wide enough
    // and the rows don't run into the control keys
    qwertyRows(cols, per) {
        if (cols < 10) return null
        const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm']
        const out = new Array(per).fill(null)
        for (let r = 0; r < rows.length; r++) {
            const start = r * cols + Math.floor((cols - rows[r].length) / 2)
            if (start + rows[r].length > per) return null
            ;[...rows[r]].forEach((ch, k) => { out[start + k] = ch })
        }
        return out
    }

    // What sits on slot i (0 .. cols*rows-1): a character or a control.
    // Controls take the last slots.
    slot(i) {
        const n = this.record.cols * this.record.rows
        const ci = i - (n - CONTROLS.length)
        if (ci >= 0) return { control: CONTROLS[ci] }
        const ch = this.layers[this.layer].chars[i]
        return ch ? { ch: this.shift && /[a-z]/.test(ch) ? ch.toUpperCase() : ch } : {}
    }

    // How slot i looks, as a key state for the renderer, in the game's
    // colours (themes.js): bordered in its main colour
    state(i, t = { main: '#3ad7b0', dim: '#103c31', hot: '#e8fff8', bg: '#030606' }) {
        const s = this.slot(i)
        const base = { bg: '#14181d', fg: '#e8eef3', font: 'sans', bold: true, align: 'center', valign: 'middle', radius: 6, borderWidth: 2, borderColor: t.dim }
        if (s.control) {
            const next = this.layers[(this.layer + 1) % this.layers.length].name
            const on = s.control === 'shift' && this.shift
            return { ...base, text: s.control === 'layer' ? next : LABELS[s.control], fontSize: s.control === 'space' ? 16 : 22, bg: on ? t.dim : '#1c232a', fg: on ? '#ffffff' : t.main, borderColor: t.main }
        }
        return { ...base, text: s.ch ?? '', fontSize: 30, fg: t.hot }
    }

    // A press: { send: combo | null, redraw: true when the keys' looks change }
    press(i) {
        const s = this.slot(i)
        if (s.control === 'shift') { this.shift = !this.shift; return { redraw: true } }
        if (s.control === 'layer') { this.layer = (this.layer + 1) % this.layers.length; this.shift = false; return { redraw: true } }
        if (s.control === 'space') return { send: 'space' }
        if (s.control === 'back') return { send: 'backspace' }
        if (s.control === 'enter') return { send: 'enter' }
        if (!s.ch) return {}
        const wasShift = this.shift
        this.shift = false // one letter
        return { send: comboFor(s.ch), redraw: wasShift }
    }
}

registerButtonApps('core', { keyboard: KeyboardApp })

export function createButtonApp(record, shared = {}) {
    const r = REGISTRY[record.type]
    return r ? new r.App(record, shared) : null
}
