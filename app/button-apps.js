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


export function createButtonApp(record, shared = {}) {
    const r = REGISTRY[record.type]
    return r ? new r.App(record, shared) : null
}
