// Editor UI: draws the CT, and edits each control's states and actions.
import { resolveKey, parentChoices, defaultState, pageModule, ALL_BUTTONS, pageAllButtons } from '../controls.js'
import { layoutFor, webLayout, ROUND_LABELS } from './layout.js'
import { MODEL_INFO, GRID_MAX, SD_MODEL_IDS, modelInfo, controlsFor, setDecks } from '../controls.js'
import { UNICODE_SYMBOLS } from './unicode-symbols.js'

const api = window.api

// Symbols for key text: Unicode characters, drawn by the system fonts. The row
// under Text shows the 26 used most recently (kept in settings); "Search…"
// finds any of ~4,700 by Unicode name ("warning sign", "arrow", "fuel").
const DEFAULT_SYMBOLS = ['▲', '▼', '◀', '▶', '●', '○', '■', '★', '⚠', '⚡', '⚙', '✈', '⛽', '☢', '⊕', '↺', '⇄', '⏻', '✓', '✕', '◆', '✦', '⚑', '⛔', '☰', '⌖']
const SYMBOL_NAMES = Object.fromEntries(UNICODE_SYMBOLS.map(([ch, name]) => [ch, name]))
const RECENT_MAX = 26
let recentSymbols = [...DEFAULT_SYMBOLS]
let backlightAvailable = false // the Galleon keyboard's backlight can be dimmed
const codePoint = ch => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`
const symbolTitle = ch => `${SYMBOL_NAMES[ch] ?? 'Symbol'} (${codePoint(ch)})`
function useSymbol(ch) {
    recentSymbols = [ch, ...recentSymbols.filter(x => x !== ch)].slice(0, RECENT_MAX)
    api.setSetting('recentSymbols', recentSymbols)
}
const TRIGGER_NAMES = { press: 'Press', release: 'Release', hold: 'Hold', cw: 'Turn right', ccw: 'Turn left' }
// The haptic motor's patterns, as the loupedeck library names them. Short ones
// for feedback, the rumbles and rise/fall for warnings.
const HAPTICS = ['SHORT', 'MEDIUM', 'LONG', 'VERY_LONG', 'LOW', 'LOWER', 'LOWEST', 'SHORT_LOW', 'SHORT_LOWER',
    'BUZZ', 'RISE_FALL', 'RUMBLE1', 'RUMBLE2', 'RUMBLE3', 'RUMBLE4', 'RUMBLE5',
    'ASCEND_SLOW', 'ASCEND_MED', 'ASCEND_FAST', 'DESCEND_SLOW', 'DESCEND_MED', 'DESCEND_FAST',
    'REV_SLOWEST', 'REV_SLOW', 'REV_MED', 'REV_FAST', 'REV_FASTER', 'REV_FASTEST']
const CORE_ACTIONS = { key: 'Send keys', vibrate: 'Vibrate', if: 'If game state…', ifvalue: 'If value…', stop: 'Stop', app: 'Switch app', brightness: 'Brightness', delay: 'Wait', page: 'Switch page', state: 'Change state', command: 'Run command' }

let controls = [], byId = {}, profile, previews = {}
let selected = null, editing = 0
let elite = { source: '', actions: {} }
let triggers = [], triggerById = {}, recentEvents = []
// The game modules (from main): which are on, the active game, and what each
// offers (situations, triggers, lamp bindings, values, action types)
let mods = { active: 'none', choice: 'auto', modules: [], contexts: {}, current: {}, triggers: [], bindings: [], values: [], actionTypes: {} }
let BINDINGS = [], BINDING_BY_ID = {}, ACTION_TYPES = { ...CORE_ACTIONS }
const RULES = '__rules', APPS = '__apps', MODULES = '__modules', SETTINGS = '__settings', SCREEN = '__screen', PAGE = '__page', GROUP = '__group'
let editingGroup = null // the app group whose panel is open
// The screen picked in the picture (SCREEN view): 'lcd', 'left' or 'right'
let screenSurface = 'lcd'
const pickScreen = surface => { screenSurface = surface; select(SCREEN) }
// 'none' (no game) is shown as Desktop
// App groups: a heading for an ordinary application, with no mod behind it
let appGroups = []
const groupOf = id => appGroups.find(g => `app:${g.id}` === id) ?? null
const moduleName = id => id === 'none' ? 'Desktop'
    : groupOf(id)?.name ?? (mods.modules.find(m => m.id === id)?.name ?? id)
// The game of the page showing: its tabs, auto-page situations
const pageGame = () => pageModule(profile.pages[profile.page])
const gameContexts = game => mods.contexts[game] ?? []
const nowContexts = game => mods.current[game] ?? []
// What the game of the page showing offers: its triggers, lamps, values and
// actions (the editor only lists those, so EVE pages don't offer Elite's)
const forGame = list => list.filter(x => x.module === pageGame())
const gameActions = () => Object.fromEntries(Object.entries(ACTION_TYPES).filter(([t]) => {
    const m = mods.actionModules?.[t]
    if (m) return m === pageGame()
    if (t === 'if') return forGame(BINDINGS).length > 0
    if (t === 'ifvalue') return forGame(mods.values).length > 0
    return true
}))
// Triggers made before they were tagged with a game: tell by the trigger
// Which game a rule belongs to. Old rules saved no module, so fall back to
// the module of a trigger whose id is prefixed with it ('eve.docked'), and
// then to whichever game is showing -- never to a game named here.
const ruleGame = rule => rule.module ?? triggerById[rule.trigger]?.module
    ?? mods.modules.find(m => rule.trigger?.startsWith(`${m.id}.`))?.id
    ?? mods.active ?? 'none'

function setModules(info) {
    mods = { ...mods, ...info }
    BINDINGS = mods.bindings
    BINDING_BY_ID = Object.fromEntries(BINDINGS.map(b => [b.id, b]))
    ACTION_TYPES = { ...mods.actionTypes, ...CORE_ACTIONS }
    triggers = mods.triggers
    triggerById = Object.fromEntries(triggers.map(t => [t.id, t]))
    refreshHeader()
}

// The editor is a separate process, and anything it throws dies with it --
// nothing of it reaches the app's log or the journal, so a dead editor looks
// from outside like an app that started fine. Pass them along.
const reportUiError = (what, err) => {
    try { api.uiError(`${what}: ${err?.stack || err?.message || err}`) } catch {}
}
window.addEventListener('error', e => reportUiError('editor', e.error ?? e.message))
window.addEventListener('unhandledrejection', e => reportUiError('editor (promise)', e.reason))

// ---------- menu bar ----------
//
// Click a title to open it, click away or press Escape to close, and moving
// along the bar while one is open follows the pointer, the way a menu bar
// behaves everywhere else.
const closeMenus = () => document.querySelectorAll('#menubar .mbar.open').forEach(m => m.classList.remove('open'))

// The popup is fixed to the viewport, so it has to be told where its title is.
// Done this way it can't be clipped by anything above it, and it can't make
// the page scroll -- which it was doing, hence the scrollbars that followed
// whichever menu was open.
function openMenu(menu) {
    closeMenus()
    menu.classList.add('open')
    const btn = menu.querySelector('.mbar-btn'), pop = menu.querySelector('.mbar-pop')
    const r = btn.getBoundingClientRect()
    pop.style.top = `${Math.round(r.bottom)}px`
    // Kept on screen if the title is near the right-hand edge
    const width = pop.offsetWidth || 236
    pop.style.left = `${Math.round(Math.min(r.left, window.innerWidth - width - 8))}px`
}

for (const menu of document.querySelectorAll('#menubar .mbar')) {
    const btn = menu.querySelector('.mbar-btn')
    btn.addEventListener('click', e => {
        e.stopPropagation()
        const wasOpen = menu.classList.contains('open')
        closeMenus()
        if (!wasOpen) openMenu(menu)
    })
    // Once one is open, moving along the bar follows the pointer, the way a
    // menu bar does everywhere else. Nothing opens on hover alone.
    menu.addEventListener('mouseenter', () => {
        if (document.querySelector('#menubar .mbar.open') && !menu.hidden && !menu.classList.contains('open')) openMenu(menu)
    })

    // Picking something closes the menu; a tick or the brightness slider
    // doesn't, so several can be set in one go
    menu.querySelectorAll('.mbar-pop button').forEach(b => b.addEventListener('click', () => closeMenus()))
}
document.addEventListener('click', closeMenus)
window.addEventListener('resize', closeMenus)
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus() })

// An item with nothing behind it is clutter: hide it rather than open an
// empty panel, and hide the whole menu when everything in it has gone.
function refreshHeader() {
    const show = (id, on) => { const el = document.getElementById(id); if (el) el.hidden = !on }
    // Triggers come from the game modules that are loaded and on
    show('rules-btn', (mods.triggers ?? []).length > 0)
    // Apps: somewhere to put one, and something to put there
    const surfaces = currentSurfaces.length > 0
    const anyApp = Object.keys(bappDefs ?? {}).length > 0 || (mods.apps ?? []).length > 0
    show('apps-btn', surfaces || anyApp)
    // The gallery lists the deck mods that are loaded
    show('gallery-btn', Object.keys(modelNames()).length > 0)
    // Games: the modules themselves, or anything a game mod wants to settle
    show('modules-btn', (mods.modules ?? []).length > 0)
    // A menu whose items have all gone hides too
    for (const menu of document.querySelectorAll('#menubar .mbar')) {
        const items = [...menu.querySelectorAll('.mbar-pop > button, .mbar-pop > .mbar-item')]
        menu.hidden = items.length > 0 && items.every(el => el.hidden)
    }
}
// The surfaces the device showing has (strips, its own screen), for the
// header: set when a device loads
let currentSurfaces = []
let appFrames = {} // surface -> data URL of the app running there
const knobRotation = {}

// Touch keys live on pages; everything else is shared
const isPaged = id => /^key\d+$/.test(id)
// A key a page doesn't define comes from its parent chain (owner = that page,
// or -1 for the hidden page of blank keys)
const data = id => isPaged(id) ? resolveKey(profile, profile.page, id).data : profile.controls[id]
const ownerOf = id => isPaged(id) ? resolveKey(profile, profile.page, id).owner : profile.page
const inherited = id => isPaged(id) && ownerOf(id) !== profile.page
const pageName = i => i < 0 ? 'blank' : (profile.pages[i].name || `Page ${i + 1}`)

const h = (tag, props = {}, ...children) => {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(props)) {
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
        else if (k === 'class') el.className = v
        else if (k === 'style') el.style.cssText = v
        else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v)
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c)
    return el
}

// ---------- device picture ----------

// This device's picture layout, using its screen calibration if it has one
// A phone or tablet's picture follows its set-up (webConf: its screen size and button cells)
let webConf = null
// What the dial's round screen shows (api.dialInfo), kept so the inspector can
// tell at once whether an app has taken the screen over
let dialConf = null
const pageWidgets = () => (profile?.pages[profile.page]?.buttonApps ?? []).filter(r => r.cells)
// A page set to "All buttons" ignores the phone or tablet's buttons set-up
const allButtonsNow = () => Boolean(profile && pageAllButtons(profile, profile.page))
const lay = () => currentModel?.startsWith('web:') ? webLayout(currentModel, webConf, pageWidgets(), allButtonsNow()) : layoutFor(currentModel, profile?.calibration)

function buildDevice() {
    const ct = document.getElementById('ct')
    ct.innerHTML = ''
    const sc = lay().screen
    if (sc) ct.append(h('div', { class: 'screen', style: `left:${sc.x}px;top:${sc.y}px;width:${sc.w}px;height:${sc.h}px` }))
    // Phones and tablets: screen space (its app shows here) and filler cells
    const web = lay().web
    for (const f of web?.fillers ?? []) ct.append(h('div', { class: 'web-filler', style: `left:${f.x + 2}px;top:${f.y + 2}px;width:${f.w - 4}px;height:${f.h - 4}px` }))
    if (web?.app) { const a = web.app; ct.append(h('div', { class: 'ctl lcd web-screen', 'data-id': 'lcd', title: 'Screen space: click for its app', style: `left:${a.x + 2}px;top:${a.y + 2}px;width:${a.w - 4}px;height:${a.h - 4}px`, onclick: () => pickScreen('lcd') }, h('img'))) }
    for (const c of controls) {
        const p = lay().pos[c.id]
        if (!p) continue // a key with no button cell on this set-up
        const el = h('div', { class: `ctl ${c.kind === 'knob' ? 'knob' : c.kind}`, 'data-id': c.id, title: c.label, style: `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px`, onclick: () => !movedApp && select(c.id) })
        if (c.kind === 'key') el.addEventListener('mousedown', e => dragButtonApp(e, c.id))
        if (c.kind === 'key' || c.kind === 'lcd') el.append(h('img'))
        if (c.kind === 'dial') el.append(h('div', { class: 'dialscreen' }, h('img')))
        if (c.kind === 'round') el.append(c.short ?? ROUND_LABELS[Number(c.id.slice(3))])
        if (c.fader) { el.classList.add('fader'); el.append(h('span', { class: 'fader-dot', style: `background:${c.color}` })) }
        if (c.kind === 'square') el.append(c.label)
        // Loupedeck+ dials and wheels are labelled underneath; wheels show their colour
        if (c.kind === 'knob' && c.short) el.append(h('span', { class: 'cap' }, c.short))
        if (c.color && !c.fader) el.style.boxShadow = `0 0 0 3px ${c.color}, 0 2px 6px #000c`
        if (c.kind === 'knob' || c.kind === 'dial') dragToTurn(el, c.id, Boolean(c.fader))
        ct.append(el)
        if (c.kind === 'knob') {
            const st = lay().strips[c.id]
            if (st) ct.append(h('div', { class: 'ctl strip', 'data-id': c.id, 'data-strip': '1', title: `${c.label} label`, style: `left:${st.x}px;top:${st.y}px;width:${st.w}px;height:${st.h}px`, onclick: () => select(c.id) }, h('img')))
        }
    }
    updateDevice()
}

// Dragging a knob or the dial sideways in the picture turns it, as if turned
// on the device (right = clockwise, one tick per 18px); a plain click still
// just selects it
// (faders drag up and down instead: up = clockwise)
function dragToTurn(el, id, vertical = false) {
    el.addEventListener('mousedown', e => {
        if (e.button !== 0) return
        e.preventDefault()
        const startX = e.clientX, startY = e.clientY, zoom = Number(document.getElementById('ct').style.zoom) || 1
        let sent = 0
        const move = ev => {
            const ticks = Math.trunc((vertical ? startY - ev.clientY : ev.clientX - startX) / zoom / 18)
            while (sent !== ticks) {
                const delta = ticks > sent ? 1 : -1
                api.test(id, delta > 0 ? 'cw' : 'ccw')
                sent += delta
            }
        }
        window.addEventListener('mousemove', move)
        window.addEventListener('mouseup', () => {
            window.removeEventListener('mousemove', move)
            // Swallow the click that follows a drag so it doesn't reselect
            if (sent !== 0) el.draggedAt = Date.now()
        }, { once: true })
    })
    el.addEventListener('click', ev => { if (Date.now() - (el.draggedAt ?? 0) < 300) ev.stopImmediatePropagation() }, { capture: true })
}

function updateDevice() {
    queueMicrotask(showAppFrames)
    document.querySelectorAll('#ct .web-screen').forEach(el => el.classList.toggle('selected', selected === SCREEN && screenSurface === 'lcd'))
    for (const c of controls) {
        const ctl = data(c.id)
        const inApp = (profile.pages[profile.page].buttonApps ?? []).some(r => r.keys.includes(c.id))
        for (const el of document.querySelectorAll(`#ct [data-id="${c.id}"]`)) {
            el.classList.toggle('selected', selected === c.id && !el.dataset.strip)
            el.classList.toggle('in-bapp', inApp)
            const img = el.querySelector('img')
            if (img) img.src = previews[c.id]?.[ctl.current] ?? ''
            if (c.led) {
                const led = ctl.states[ctl.current]?.led || '#000000'
                const off = led.toLowerCase() === '#000000'
                el.style.borderColor = off ? '#2e343a' : led
                el.style.boxShadow = off ? '' : `0 0 12px ${led}`
            }
            el.querySelector('.badge')?.remove()
            el.querySelector('.from')?.remove()
            // Game-bound controls already show their state, so skip the 1/2 badge
            if (ctl.states.length > 1 && !ctl.binding && !el.dataset.strip) el.append(h('span', { class: 'badge' }, `${ctl.current + 1}/${ctl.states.length}`))
            // Shown faded only when it comes from a parent page: a key set nowhere
            // is just blank, and a button app's keys are its own
            const shadow = !inApp && inherited(c.id) && ownerOf(c.id) >= 0
            el.classList.toggle('inherited', shadow)
            if (shadow) el.append(h('span', { class: 'from' }, `↑ ${pageName(ownerOf(c.id))}`))
        }
    }
}

function flash(id, trigger) {
    const els = [...document.querySelectorAll(`#ct [data-id="${id}"]:not([data-strip])`)]
    for (const el of els) {
        if (trigger === 'press') el.classList.add('held')
        else if (trigger === 'release') el.classList.remove('held')
        else {
            knobRotation[id] = (knobRotation[id] ?? 0) + (trigger === 'cw' ? 15 : -15)
            el.style.setProperty('--rot', `${knobRotation[id]}deg`)
            el.classList.add('hit')
            setTimeout(() => el.classList.remove('hit'), 150)
        }
    }
}

// In-page yes/no dialog. The browser's confirm() opens a native modal that,
// on Linux/X11, can grab the mouse for every app until it's dismissed.
function ask(message, yes = 'OK') {
    return new Promise(resolve => {
        const close = ok => { overlay.remove(); window.removeEventListener('keydown', onKey, true); resolve(ok) }
        const onKey = e => { if (e.key === 'Escape') close(false); if (e.key === 'Enter') close(true) }
        const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close(false) } },
            h('div', { class: 'dialog' }, h('p', {}, message),
                h('div', { class: 'row', style: 'justify-content:flex-end' },
                    h('button', { onclick: () => close(false) }, 'Cancel'),
                    h('button', { class: 'primary', onclick: () => close(true) }, yes))))
        window.addEventListener('keydown', onKey, true)
        document.body.append(overlay)
        overlay.querySelector('.primary').focus()
    })
}

// Ask for a button grid's size: resolves to [cols, rows] or null
function askGrid({ cols: c0 = 8, rows: r0 = 4, max = GRID_MAX, note = '' } = {}) {
    return new Promise(resolve => {
        const cols = h('input', { type: 'number', min: 1, max: max.cols, value: c0 })
        const rows = h('input', { type: 'number', min: 1, max: max.rows, value: r0 })
        const close = ok => { overlay.remove(); resolve(ok ? [Number(cols.value), Number(rows.value)] : null) }
        const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close(false) } },
            h('div', { class: 'dialog' }, h('p', {}, 'How big a grid of buttons?'),
                h('div', { class: 'row' }, cols, 'across by', rows, 'down'),
                h('p', { class: 'hint' }, note || `Up to ${max.cols} × ${max.rows}.`),
                h('div', { class: 'row', style: 'justify-content:flex-end' },
                    h('button', { onclick: () => close(false) }, 'Cancel'),
                    h('button', { class: 'primary', onclick: () => close(true) }, note ? 'Apply' : 'Create'))))
        overlay.addEventListener('keydown', e => { if (e.key === 'Enter') close(true); if (e.key === 'Escape') close(false) })
        document.body.append(overlay)
        cols.focus()
        cols.select()
    })
}

// A phone or tablet's button size: a slider in points (the device's own
// units), and the grid that gives, as many as fit; turned sideways the same
// grid lies the other way
function askButtonSize({ screen, cols: c0, rows: r0 }) {
    const short = Math.min(screen.w, screen.h), long = Math.max(screen.w, screen.h)
    const gridFor = pt => {
        const c = Math.max(1, Math.min(20, Math.floor(short / pt + 1e-6))), r = Math.max(1, Math.min(20, Math.floor(long / pt + 1e-6)))
        return { c, r, real: Math.min(short / c, long / r) }
    }
    const now = Math.floor(Math.min(short / Math.min(c0, r0), long / Math.max(c0, r0)))
    return new Promise(resolve => {
        const min = Math.max(24, Math.ceil(Math.max(short, long) / 20)), max = Math.floor(short)
        const slider = h('input', { type: 'range', min, max, step: 1, value: Math.min(max, Math.max(min, now)), style: 'width:100%' })
        const out = h('p', {})
        const show = () => {
            const g = gridFor(Number(slider.value))
            out.textContent = `${Math.round(g.real)} pt buttons: ${g.c} across by ${g.r} down, ${g.c * g.r} in all (upright)`
        }
        slider.addEventListener('input', show)
        show()
        const close = ok => { overlay.remove(); const g = gridFor(Number(slider.value)); resolve(ok ? [g.c, g.r] : null) }
        const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close(false) } },
            h('div', { class: 'dialog' }, h('p', {}, 'How big should the buttons be?'),
                h('div', { class: 'row' }, h('span', { class: 'hint' }, 'Smaller'), slider, h('span', { class: 'hint' }, 'Bigger')), out,
                h('p', { class: 'hint' }, `Its screen is ${Math.round(short)} × ${Math.round(long)} points (about 44 is a comfortable fingertip). Buttons fill the screen at the nearest size that fits. A buttons set-up already done keeps its own cells; do it again for the new size.`),
                h('div', { class: 'row', style: 'justify-content:flex-end' },
                    h('button', { onclick: () => close(false) }, 'Cancel'),
                    h('button', { class: 'primary', onclick: () => close(true) }, 'Apply'))))
        overlay.addEventListener('keydown', e => { if (e.key === 'Enter') close(true); if (e.key === 'Escape') close(false) })
        document.body.append(overlay)
        slider.focus()
    })
}

// Find a symbol by its Unicode name: every word typed must appear in the
// name or group ("warn", "up arrow", "fuel"), or type the character or U+26A0
function searchSymbols(pick) {
    const input = h('input', { type: 'text', placeholder: 'Search symbols by name, e.g. warning sign, arrow, fuel, star' })
    const results = h('div', { class: 'sym-results' })
    const count = h('p', { class: 'hint' })
    const close = () => { overlay.remove(); window.removeEventListener('keydown', onKey, true) }
    const onKey = e => { if (e.key === 'Escape') close() }
    const LIMIT = 400
    const show = () => {
        const q = input.value.trim().toLowerCase()
        const words = q.split(/\s+/).filter(Boolean)
        const cp = /^u\+([0-9a-f]{2,6})$/.exec(q)
        const list = !q ? recentSymbols.map(ch => [ch, SYMBOL_NAMES[ch] ?? '', 'Recent'])
            : UNICODE_SYMBOLS.filter(([ch, name, group]) => cp ? ch.codePointAt(0) === parseInt(cp[1], 16) : ch === q || words.every(w => `${name} ${group}`.toLowerCase().includes(w)))
        count.textContent = !q ? 'Recently used. Type to search all symbols.' : `${list.length} match${list.length === 1 ? '' : 'es'}${list.length > LIMIT ? `, showing the first ${LIMIT}` : ''}`
        results.replaceChildren(...list.slice(0, LIMIT).map(([ch, name, group]) => h('button', { class: 'sym', title: `${name} (${codePoint(ch)}) · ${group}`, onclick: () => { pick(ch); close() } }, ch)))
    }
    input.addEventListener('input', show)
    input.addEventListener('keydown', e => { if (e.key === 'Enter') results.querySelector('button')?.click() })
    const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close() } },
        h('div', { class: 'dialog sym-dialog' }, h('p', {}, 'Insert a symbol'), input, count, results,
            h('p', { class: 'hint' }, 'Hover a symbol for its name. Some may not draw on the device if no installed font has them.'),
            h('div', { class: 'row', style: 'justify-content:flex-end' }, h('button', { onclick: close }, 'Close'))))
    window.addEventListener('keydown', onKey, true)
    document.body.append(overlay)
    show()
    input.focus()
}

// ---------- pages ----------

// Which game sections are folded away. Kept in the app's settings, so it
// survives switching decks and restarts -- a fold you set is a preference,
// not something to be lost on the next render.
let pageFolds = new Set()
let pageFoldsLoaded = false

async function loadPageFolds() {
    if (pageFoldsLoaded) return
    pageFoldsLoaded = true
    const saved = await api.getSettings().catch(() => ({}))
    if (Array.isArray(saved?.pageFolds)) pageFolds = new Set(saved.pageFolds)
    renderTabs()
}

const savePageFolds = () => laterSave('pagefolds', () => api.setSetting('pageFolds', [...pageFolds]))

function renderTabs() {
    const bar = document.getElementById('pagelist')
    if (!bar) return
    loadPageFolds()
    bar.innerHTML = ''
    const s = webConf?.screen, flipped = s && (s.angle === 180 || s.angle === 270)
    const turned = s ? ` · ${s.w > s.h ? 'landscape' : 'portrait'}${flipped ? ' upside down' : ''}` : ''

    // Every game that's switched on, whether or not it has pages yet, plus
    // Desktop and any game a page still belongs to (one whose mod has gone).
    // In a fixed order: the list shouldn't rearrange itself under the pointer.
    const withPages = [...new Set(profile.pages.map(pageModule))]
    const enabled = (mods.modules ?? []).filter(m => m.enabled).map(m => m.id)
    const groups = appGroups.map(g => `app:${g.id}`)
    const games = [...new Set(['none', ...enabled, ...groups, ...withPages])]
    games.sort((a, b) => moduleName(a).localeCompare(moduleName(b)))

    for (const game of games) {
        const mine = profile.pages.map((pg, i) => [pg, i]).filter(([pg]) => pageModule(pg) === game)
        const folded = pageFolds.has(game)
        bar.append(gameHeader(game, mine.length, folded, game === pageGame() ? turned : ''))
        if (folded) continue
        if (!mine.length) {
            const add = h('button', { class: 'pg pg-none' }, h('span', { class: 'pg-name' }, 'No pages yet — add one'))
            add.addEventListener('click', () => newPageFor(game))
            bar.append(add)
            continue
        }
        const kids = parent => mine.filter(([pg]) => (pg.parent ?? null) === parent)
        const seen = new Set()
        const mark = parent => { for (const [pg] of kids(parent)) { seen.add(pg.id); mark(pg.id) } }
        mark(null)
        const draw = (parent, depth) => {
            for (const [pg, i] of kids(parent)) {
                bar.append(pageRow(pg, i, depth, mine.length))
                draw(pg.id, depth + 1)
            }
        }
        draw(null, 0)
        // A page whose parent is on another game's tree would vanish otherwise
        for (const [pg, i] of mine) if (!seen.has(pg.id)) bar.append(pageRow(pg, i, 0, mine.length))
    }

    bar.append(h('p', { class: 'hint pg-foot' }, 'Right-click a game or a page for what you can do with it.'))
}

// A page for a game, or for an app group -- which brings its window rule with
// it, so the page shows when that app does without being set up twice
const newPageFor = game => api.addPageFor(game, groupOf(game)?.match ? [groupOf(game).match] : null)

async function addGroup() {
    const id = Date.now().toString(36)
    await api.setGroups([...appGroups, { id, name: 'New app', match: { field: 'class', value: '' }, color: null }])
    editingGroup = id
    select(GROUP)
}

// A game's heading: folds its pages away, and right-clicks for a new one
function gameHeader(game, count, folded, turned) {
    const head = h('button', { class: 'pg-game', title: count ? 'Fold its pages away' : 'No pages yet' },
        h('span', { class: 'fold' }, count ? (folded ? '\u25b8' : '\u25be') : ''),
        h('span', { class: 'pg-name' }, moduleName(game) + turned),
        h('span', { class: 'pg-mark' }, count ? String(count) : ''))
    head.addEventListener('click', () => {
        if (!count) return newPageFor(game)
        folded ? pageFolds.delete(game) : pageFolds.add(game)
        savePageFolds()
        renderTabs()
    })
    head.addEventListener('contextmenu', e => {
        e.preventDefault()
        const group = groupOf(game)
        setTimeout(() => popup({ x: e.clientX, y: e.clientY }, [
            ['New page', () => newPageFor(game)],
            count ? [folded ? 'Unfold' : 'Fold', () => { folded ? pageFolds.delete(game) : pageFolds.add(game); savePageFolds(); renderTabs() }] : null,
            ['New app group…', () => addGroup()],
            group ? [`Settings for ${group.name}…`, () => { editingGroup = group.id; select(GROUP) }] : null,
            group ? ['Delete this group', async () => {
                if (!await ask(`Delete the "${group.name}" group? Its pages stay, under Desktop.`, 'Delete')) return
                await api.setGroups(appGroups.filter(g => g.id !== group.id))
            }] : null,
        ].filter(Boolean)), 0)
    })
    return head
}

// Right-clicking the list itself, rather than a page or a game in it
function pageListMenu(e) {
    if (e.target.closest('.pg') || e.target.closest('.pg-game')) return // those have their own
    e.preventDefault()
    setTimeout(() => popup({ x: e.clientX, y: e.clientY }, [
        ['New page', () => api.addPage('empty')],
        ['New app group…', () => addGroup()],
    ]), 0)
}

// One page in the tree: click to show it and open its panel, right-click for
// the rest, double-click to rename in place.
function pageRow(pg, i, depth, gamePages) {
    const name = pg.name || `Page ${i + 1}`
    const auto = (pg.auto?.length ?? 0) + (pg.focus?.length ?? 0)
    const row = h('button', { class: `pg${i === profile.page ? ' active' : ''}`, style: `padding-left:${12 + depth * 15}px`,
        title: `${name}${depth ? ' · inherits its parent\'s keys' : ''}${auto ? ' · shows automatically' : ''}` },
        h('span', { class: 'pg-name' }, name),
        auto ? h('span', { class: 'pg-mark', title: 'Shows automatically' }, '◷') : '')
    row.addEventListener('click', async () => {
        if (i !== profile.page) await api.setPage(i)
        select(PAGE)
    })
    row.addEventListener('contextmenu', e => {
        e.preventDefault()
        // Defer past the right-click so no native menu or grab is still active
        setTimeout(() => popup({ x: e.clientX, y: e.clientY }, [
            ['New page', () => api.addPage('empty')],
            ['Add child page', async () => { if (i !== profile.page) await api.setPage(i); api.addPage('child') }],
            ['Duplicate', () => api.duplicatePage(i)],
            ['Rename', () => renamePageInPlace(row, pg, i)],
            ['Show this page when…', async () => { if (i !== profile.page) await api.setPage(i); select(PAGE) }],
            gamePages > 1 ? ['Delete', async () => { if (await ask(`Delete "${name}" and its key settings?`, 'Delete')) api.deletePage(i) }] : null,
        ]), 0)
    })
    row.addEventListener('dblclick', () => renamePageInPlace(row, pg, i))
    return row
}

function renamePageInPlace(row, pg, i) {
    const input = h('input', { type: 'text', value: pg.name || '', class: 'tab-edit' })
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') renderTabs() })
    input.addEventListener('blur', () => api.renamePage(i, input.value))
    row.replaceWith(input)
    input.focus()
    input.select()
}

// Whether this session can read the focused window at all
function groupFocusNote() {
    const note = h('p', { class: 'hint' }, '')
    api.focusStatus().then(st => { if (!st?.works) note.textContent = `Note: ${st?.reason ?? 'window focus cannot be read here'}` }).catch(() => {})
    return note
}

// An app group's settings: its name, the window it means, its colour. No mod
// behind it -- the pages it holds come up through the focus rules they were
// given when they were made.
function renderGroup(box) {
    const group = appGroups.find(g => g.id === editingGroup)
    if (!group) return box.append(h('p', { class: 'hint' }, 'That app group has gone.'))
    const draft = structuredClone(group)
    const save = () => laterSave(`group:${group.id}`, () => api.setGroups(appGroups.map(g => g.id === group.id ? draft : g)))

    box.append(h('h2', {}, draft.name), h('div', { class: 'sub' }, 'A heading in the page list for an ordinary application. Its pages come up when that window is in focus. For reading something out of a game — fuel, shields — a game mod is the way; this is for "my pages for this app".'))

    const name = h('input', { type: 'text', value: draft.name, placeholder: 'e.g. Godot' })
    name.addEventListener('change', () => { draft.name = name.value.trim() || 'App'; save(); renderInspector() })
    box.append(h('h3', {}, 'Name'), h('div', { class: 'row' }, h('label', {}, 'Shown as'), name))

    const field = h('select', {}, [['class', 'App (window class)'], ['title', 'Window title']]
        .map(([v, t]) => h('option', { value: v, selected: (draft.match?.field ?? 'class') === v }, t)))
    const value = h('input', { type: 'text', value: draft.match?.value ?? '', placeholder: 'e.g. godot' })
    const putMatch = () => { draft.match = { field: field.value, value: value.value.trim() }; save() }
    field.addEventListener('change', putMatch)
    value.addEventListener('change', putMatch)
    box.append(h('h3', {}, 'The window it means'),
        h('p', { class: 'hint' }, 'Matched the same way a page is: the class or title of the window in focus has to contain this.'),
        h('div', { class: 'row' }, field, h('span', { class: 'hint' }, 'contains'), value),
        h('div', { class: 'row' }, h('button', { onclick: async () => {
            const w = await api.lastFocus()
            const name = w && (w.cls || w.instance)
            if (!name) {
                const st = await api.focusStatus().catch(() => null)
                return log(st?.works === false ? `Can't read the focused window: ${st.reason}` : 'No other app has been in focus yet')
            }
            value.value = name
            field.value = 'class'
            putMatch()
        } }, 'Use the app last in focus')), groupFocusNote())

    const colour = h('input', { type: 'color', value: draft.color ?? '#6fb3ff' })
    colour.addEventListener('change', () => { draft.color = colour.value; save() })
    const clear = h('button', {}, 'Default')
    clear.addEventListener('click', () => { draft.color = null; save(); renderInspector() })
    box.append(h('h3', {}, 'Colour'),
        h('p', { class: 'hint' }, 'What its pages, apps and alerts are drawn in, the way a game has its own.'),
        h('div', { class: 'row' }, colour, clear))

    box.append(h('p', { class: 'hint' }, 'Right-click its heading in the page list to add a page to it, or to delete the group. Deleting it leaves its pages; they go back to Desktop.'))
}

// The page showing: what it inherits, and what brings it up by itself. This
// was a dialog; it belongs beside the page you picked, not over it.
function renderPage(box) {
    const index = profile.page
    const pg = profile.pages[index]
    if (!pg) return box.append(h('p', { class: 'hint' }, 'No page.'))
    const game = pageModule(pg)
    const contexts = gameContexts(game), current = nowContexts(game)

    box.append(h('h2', {}, pageName(index)), h('div', { class: 'sub' }, `A page of ${moduleName(game)}. Knobs, the dial and the buttons are shared across pages; the touch keys belong to the page.`))

    // --- what it inherits ---
    // Grouped by game. A page can still inherit from another game's page --
    // a shared base of keys is a fair reason to -- but the group makes it a
    // thing you chose rather than something you picked out of a flat list by
    // accident, with the page's own game first.
    const choices = pageTree(parentChoices(profile, index).filter(i => i !== index))
    const byGame = {}
    for (const [i, depth] of choices) (byGame[pageModule(profile.pages[i])] ??= []).push([i, depth])
    const order = Object.keys(byGame).sort((a, b) => (a === game ? -1 : b === game ? 1 : moduleName(a).localeCompare(moduleName(b))))
    const parentSel = h('select', { onchange: e => api.setPageParent(index, e.target.value) },
        h('option', { value: '', selected: !pg.parent && pg.layout !== 'buttons' }, 'None (blank keys)'),
        currentModel?.startsWith('web:') ? h('option', { value: ALL_BUTTONS, selected: !pg.parent && pg.layout === 'buttons' }, 'All buttons (no screen space)') : '',
        order.map(g => h('optgroup', { label: moduleName(g) + (g === game ? '' : ' (another game)') },
            byGame[g].map(([i, depth]) => h('option', { value: profile.pages[i].id, selected: pg.parent === profile.pages[i].id },
                `${'\u00a0\u00a0\u00a0'.repeat(depth)}${depth ? '\u2514 ' : ''}${pageName(i)}`)))))
    const own = Object.keys(pg.keys ?? {}).filter(k => pg.keys[k]?.states?.length).length
    box.append(h('h3', {}, 'Inherits from'), h('div', { class: 'row' }, h('label', {}, 'Parent page'), parentSel),
        pg.parent ? h('p', { class: 'hint' }, `${own} keys set on this page; the rest show the parent's, shadowed.`) : '')

    // --- an app in focus brings it up ---
    const rules = structuredClone(pg.focus ?? [])
    // What the controller would keep: anything with a value, trimmed. A rule
    // still being typed into isn't saved, so adding a blank one doesn't
    // reload the page and delete the row out from under the typing.
    const meaningful = list => list.filter(r => String(r.value ?? '').trim())
        .map(r => ({ field: r.field === 'title' ? 'title' : 'class', value: String(r.value).trim() }))
    const saveRules = () => {
        if (JSON.stringify(meaningful(rules)) === JSON.stringify(meaningful(pg.focus ?? []))) return
        laterSave(`pagefocus:${index}`, () => api.setPageFocus(index, rules))
    }
    const list = h('div', { class: 'focus-rules' })
    const drawRules = () => list.replaceChildren(...(rules.length ? rules.map((r, k) => h('div', { class: 'row' },
        h('select', { onchange: e => { r.field = e.target.value; saveRules() } }, [['class', 'App (window class)'], ['title', 'Window title']].map(([v, t]) => h('option', { value: v, selected: (r.field ?? 'class') === v }, t))),
        h('span', { class: 'hint' }, 'contains'),
        // On blur or Enter, not as you type: saving a page reloads the device
        // and rebuilds this panel, which takes the box you're typing in with it
        h('input', { type: 'text', value: r.value ?? '', placeholder: r.field === 'title' ? 'part of the title' : 'e.g. firefox, code, steam_app_359320',
            onchange: e => { r.value = e.target.value; saveRules() } }),
        h('button', { class: 'danger', title: 'Remove', onclick: () => { rules.splice(k, 1); drawRules(); saveRules() } }, '\u2715'))) : [h('p', { class: 'hint' }, 'No apps yet.')]))
    drawRules()
    const focusNote = h('p', { class: 'hint' }, '')
    api.focusStatus().then(st => { if (!st?.works) focusNote.textContent = `This won't fire here: ${st?.reason ?? 'window focus cannot be read'}` }).catch(() => {})
    box.append(h('h3', {}, 'Show it when an app is in focus'),
        h('p', { class: 'hint' }, 'The page shows when one of these comes to the front, and the page from before comes back when you switch to an app no page wants.'),
        focusNote,
        list,
        h('div', { class: 'row' },
            h('button', { onclick: () => { rules.push({ field: 'class', value: '' }); drawRules(); saveRules() } }, '+ Add app'),
            h('button', { onclick: async () => {
                const w = await api.lastFocus()
                const name = w && (w.cls || w.instance)
                // Nothing usable: say why rather than adding an empty rule
                if (!name) {
                    const st = await api.focusStatus().catch(() => null)
                    return log(st?.works === false ? `Can't read the focused window: ${st.reason}` : 'No other app has been in focus yet')
                }
                rules.push({ field: 'class', value: name })
                drawRules()
                saveRules()
            } }, 'Add the app last in focus')))

    // --- the game says where you are ---
    if (contexts.length) {
        let auto = [...(pg.auto ?? [])]
        const grid = h('div', { class: 'auto-grid' })
        for (const ctx of contexts) {
            const owner = profile.pages.findIndex((p, i) => i !== index && pageModule(p) === game && p.auto?.includes(ctx.id))
            const cb = h('input', { type: 'checkbox' })
            cb.checked = auto.includes(ctx.id)
            cb.addEventListener('change', () => {
                auto = contexts.map(c => c.id).filter(id => id === ctx.id ? cb.checked : auto.includes(id))
                laterSave(`pageauto:${index}`, () => api.setPageAuto(index, auto))
            })
            grid.append(h('label', { class: `inline${current.includes(ctx.id) ? ' now' : ''}` }, cb, ctx.label,
                owner >= 0 && h('span', { class: 'hint' }, `(also ${profile.pages[owner].name})`)))
        }
        box.append(h('h3', {}, `Show it when ${moduleName(game)} says`), grid,
            h('p', { class: 'hint' }, 'When several match, the most specific wins. Highlighted = where you are now.'))
    }
    box.append(h('p', { class: 'hint' }, 'Pages only switch when something changes, so you can still flip pages by hand. "Auto pages" in the Device menu turns all of this off.'))
}

// Header: the game picker and where the active game says you are
function showGame() {
    const pick = document.getElementById('game-pick')
    const running = mods.modules.filter(m => m.running).map(m => m.name)
    pick.replaceChildren(
        h('option', { value: 'auto', selected: mods.choice === 'auto' }, `Auto${mods.choice === 'auto' ? ` (${moduleName(mods.active)})` : ''}`),
        h('option', { value: 'none', selected: mods.choice === 'none' }, 'Desktop'),
        ...mods.modules.filter(m => m.enabled).map(m => h('option', { value: m.id, selected: mods.choice === m.id }, m.name)))
    const pill = document.getElementById('game-status')
    const game = mods.active, contexts = gameContexts(game), current = nowContexts(game)
    const first = contexts.find(c => c.id === current[0])
    pill.textContent = game === 'none' ? (running.length ? `${running.join(', ')} running` : 'No game running') : `${moduleName(game)}: ${first ? first.label : 'no status yet'}`
    pill.title = current.map(id => contexts.find(c => c.id === id)?.label ?? id).join(' · ')
}

// ---------- inspector ----------

async function refreshElite() {
    // Never let this throw: select() awaits it before opening any panel, so a
    // failure here would make the whole editor unclickable
    // Still Elite's feature, but over the generic channel: main.js and
    // preload.cjs name no game
    elite = await api.modCall('elite', 'keybinds').catch(() => null) ?? { source: '', actions: {} }
    if (elite.error || !elite.actions) elite = { source: '', actions: {} }
}

async function select(id) {
    if (id !== selected) flushSaves()
    await refreshElite()
    selected = id
    if (id === RULES || id === APPS || id === MODULES || id === SETTINGS || id === SCREEN || id === PAGE || id === GROUP) { renderInspector(); updateDevice(); return }
    editing = data(id).current
    renderInspector()
    updateDevice()
}

const saveTimers = {}
// Pending debounced saves, so leaving a panel doesn't lose the last keystroke
const pendingSaves = {}

// Save a little after the typing stops rather than on every keystroke. The
// panel is never redrawn for this: redrawing mid-edit takes the focus and the
// caret with it, which is what made typing in these boxes so unpleasant.
function laterSave(key, fn, ms = 400) {
    clearTimeout(saveTimers[key])
    pendingSaves[key] = fn
    saveTimers[key] = setTimeout(() => { delete pendingSaves[key]; fn() }, ms)
}

// Everything still waiting, run now: called when the panel changes, so a save
// can't be left behind by switching away from it
function flushSaves() {
    for (const [key, fn] of Object.entries(pendingSaves)) {
        clearTimeout(saveTimers[key])
        delete pendingSaves[key]
        try { fn() } catch {}
    }
}
function save(rebuild = false) {
    if (selected === RULES) {
        clearTimeout(saveTimers[RULES])
        saveTimers[RULES] = setTimeout(() => api.updateRules(profile.rules), 150)
        if (rebuild) renderInspector()
        return
    }
    const id = selected
    clearTimeout(saveTimers[id])
    const page = profile.page
    // A key of a button app: its edits are the app's press actions
    const bapp = isPaged(id) && (profile.pages[page].buttonApps ?? []).find(r => r.keys.includes(id))
    if (bapp) {
        saveTimers[id] = setTimeout(() => api.setButtonAppActions(page, bapp.id, bapp.actions?.press ?? []), 150)
        if (rebuild) renderInspector()
        return
    }
    const payload = isPaged(id) ? profile.pages[page].keys[id] : data(id)
    if (!payload) return // inherited keys aren't edited in place
    saveTimers[id] = setTimeout(() => api.updateControl(id, payload, page), 150)
    if (rebuild) renderInspector()
}

// Bumped on every redraw. An async panel checks it is still the newest before
// it appends: two redraws in flight would otherwise both fill the same box
// and the page would appear twice.
let renderToken = 0
function renderInspector() {
    const box = document.getElementById('inspector')
    box.innerHTML = ''
    renderToken++
    if (!selected) return
    if (selected === RULES) return renderRules(box)
    if (selected === APPS) return renderApps(box)
    if (selected === MODULES) return renderModules(box)
    if (selected === SETTINGS) return renderSettings(box)
    if (selected === SCREEN) return renderScreen(box)
    if (selected === PAGE) return renderPage(box)
    if (selected === GROUP) return renderGroup(box)
    const c = byId[selected], ctl = data(selected)
    const bapp = isPaged(selected) && (profile.pages[profile.page].buttonApps ?? []).find(r => r.keys.includes(selected))
    if (bapp) {
        box.append(h('h2', {}, c.label), h('div', { class: 'sub' }, `On ${pageName(profile.page)}`),
            h('div', { class: 'inherit-note' },
                h('p', {}, `Part of the ${bapp.title ?? bapp.type} button app (${bapp.cols} × ${bapp.rows} buttons) on this page. Its keys are run by the app.`),
                // Only worth offering when the app can actually be other sizes
                bappDefs[bapp.type]?.min?.join() !== bappDefs[bapp.type]?.max?.join() && bappResize(bapp),
                h('div', { class: 'row' }, h('button', { class: 'danger', onclick: () => api.removeButtonApp(profile.page, bapp.id) }, `Remove ${bapp.title ?? bapp.type}`))),
            c.display && h('div', { class: 'preview-big' }, h('img', { src: previews[selected]?.[0] ?? '' })))
        // Settings the app asks for (the Program key's command, say)
        const fields = bappDefs[bapp.type]?.config
        if (fields?.length) {
            const cfg = (bapp.config ??= {})
            const push = () => laterSave(`cfg:${bapp.id}`, () => api.setButtonAppConfig(profile.page, bapp.id, cfg))
            box.append(h('h3', {}, 'Settings'), ...fields.map(f => h('div', { class: 'row' }, h('label', {}, f.label),
                h('input', { type: 'text', value: cfg[f.key] ?? '', placeholder: f.placeholder ?? '', oninput: e => { cfg[f.key] = e.target.value; push() } }))))
            if (bapp.type === 'launch') box.append(h('p', { class: 'hint' }, 'Tap to start it, tap again to ask it to close, hold to kill it. "Match" is how it recognises the program: it has to appear in the program\'s own name or its first argument, so a shell or editor that merely mentions it doesn\'t count. Stopping goes by process id, looked up as you press. The key shows the program\'s own icon, the one the desktop menus use; "Icon" takes a file or an icon name instead, or "none" to go back to text.'))
        }
        // What a press on it does (any of its keys), besides what the app itself
        // does; apps whose presses are all their own (the keyboard) don't offer it
        if (bappDefs[bapp.type]?.touchActions === false) return
        const list = ((bapp.actions ??= {}).press ??= [])
        box.append(h('h3', {}, 'When pressed'),
            h('div', { class: 'action' }, h('strong', { style: 'font-size:12px;width:92px' }, 'Do'),
                h('select', { onchange: e => { if (e.target.value) { list.push(newAction(e.target.value)); save(true) } } },
                    h('option', { value: '' }, '+ Add action'), Object.entries(gameActions()).map(([v, n]) => h('option', { value: v }, n)))),
            ...(list.length ? list.map((a, k) => actionRow(a, list, k)) : [h('div', { class: 'empty' }, 'Nothing extra')]))
        return
    }
    if (inherited(selected)) {
        const owner = ownerOf(selected)
        box.append(h('h2', {}, c.label), h('div', { class: 'sub' }, `On ${pageName(profile.page)}`),
            h('div', { class: 'inherit-note' },
                h('p', {}, owner < 0 ? 'This page doesn\'t set this key, and nothing it inherits from does, so it\'s blank.' : `Inherited from ${pageName(owner)}. It looks and works exactly like the key there.`),
                h('div', { class: 'row' },
                    h('button', { class: 'primary', onclick: () => api.overrideKey(profile.page, selected) }, owner < 0 ? 'Set up this key' : 'Customize on this page'),
                    owner >= 0 && h('button', { onclick: () => api.setPage(owner) }, `Go to ${pageName(owner)}`))),
            c.display && h('div', { class: 'preview-big' }, h('img', { src: previews[selected]?.[ctl.current] ?? '' })))
        return
    }
    const ownerPage = profile.pages[profile.page]
    if (isPaged(selected) && ownerPage.parent) box.append(h('div', { class: 'inherit-note small' },
        'Set on this page, replacing the parent\'s key. ', h('button', { onclick: () => api.inheritKey(profile.page, selected) }, 'Revert to parent\'s key')))
    editing = Math.min(editing, ctl.states.length - 1)
    const st = ctl.states[editing]
    const kindText = { key: `${c.label.startsWith('Touch') ? 'Touch key' : 'Key'} · ${c.display?.w}×${c.display?.h} image`, knob: c.display ? 'Knob · label shown on the side strip' : 'Knob', dial: 'Big dial · round 240×240 screen', round: 'Round button · color LED', lcd: `Screen strip · ${c.display?.w}×${c.display?.h} image`, square: 'Square button' }[c.kind]
    box.append(h('h2', {}, c.label), h('div', { class: 'sub' }, kindText))

    // The app this page shows on the screen
    if (c.kind === 'lcd') {
        const slot = h('div')
        box.append(slot)
        api.appsInfo().then(info => {
            if (info.surfaces.some(s => s.id === 'lcd')) slot.append(h('h3', {}, 'App on this screen'), pageAppRow('lcd', info),
                h('p', { class: 'hint' }, 'Pick one for this page only, or leave it on the game\'s (set under Apps).'))
        })
    }

    // The app the dial's round screen shows, and its wedges
    if (c.kind === 'dial') {
        const slot = h('div')
        box.append(slot)
        api.dialInfo().then(info => renderDialApp(slot, info))
    }

    // A deck's screen above its keys can be calibrated to line up with them
    if (c.kind === 'lcd' && controls.some(k => k.kind === 'key')) {
        const cal = profile.calibration
        box.append(h('h3', {}, 'Screen alignment'),
            h('p', { class: 'hint' }, cal ? `Calibrated: the key columns' centres are at ${cal.left} px and ${cal.right} px on the screen.` : 'Not calibrated: the picture assumes the screen is exactly as wide as the keys.'),
            h('div', { class: 'row' },
                h('button', { class: 'primary', onclick: async () => { const err = await api.startCalibration(); if (err) log(err) } }, 'Calibrate on the device…'),
                cal && h('button', { onclick: () => api.resetCalibration() }, 'Reset')))
    }

    // Game state this control follows
    box.append(h('h3', {}, 'Game state'))
    const eb = ctl.binding && BINDING_BY_ID[ctl.binding]
    const bindSel = h('select', { class: 'elite', onchange: e => bindElite(c, ctl, e.target.value, bindSel) },
        h('option', { value: '', selected: !eb }, 'None: states change only by actions'),
        Object.entries(Object.groupBy(forGame(BINDINGS), b => b.group)).map(([g, list]) => h('optgroup', { label: g },
            list.map(b => h('option', { value: b.id, selected: ctl.binding === b.id }, `${b.label}: ${b.states.join(' / ')}`)))),
        ctl.binding && BINDING_BY_ID[ctl.binding]?.module !== pageGame() && h('option', { value: ctl.binding, selected: true }, BINDING_BY_ID[ctl.binding] ? `${BINDING_BY_ID[ctl.binding].label} (${moduleName(BINDING_BY_ID[ctl.binding].module)})` : `${ctl.binding} (its game module is off)`))
    box.append(h('div', { class: 'row' }, bindSel))
    if (eb) {
        const act = eb.action && elite.actions[eb.action]
        box.append(h('p', { class: 'hint' }, `Follows the game: switches between ${eb.states[0]} and ${eb.states[1]} as ${eb.label.toLowerCase()} changes in ${moduleName(eb.module)}. `,
            eb.action ? `Press sends ${act?.name ?? eb.action}${act?.label ? ` [${act.label}]` : ''}.` : 'Display only; add an action to make it do something.'))
    }

    // States
    box.append(h('h3', {}, 'States', h('span', { class: 'spacer' }),
        h('button', { onclick: () => { ctl.states.push(structuredClone({ ...st, name: `State ${ctl.states.length + 1}` })); editing = ctl.states.length - 1; save(true) } }, '+ Add'),
        ctl.states.length > 1 && h('button', { class: 'danger', onclick: () => { ctl.states.splice(editing, 1); if (ctl.current >= ctl.states.length) ctl.current = ctl.states.length - 1; editing = Math.max(0, editing - 1); save(true) } }, 'Delete'),
        editing !== ctl.current && h('button', { class: 'primary', onclick: () => { ctl.current = editing; save(true); updateDevice() } }, 'Show on device'),
    ))
    box.append(h('div', { class: 'states' }, ctl.states.map((s, i) => h('div', { class: `chip${i === editing ? ' editing' : ''}`, onclick: () => { editing = i; renderInspector() } },
        c.display ? h('img', { 'data-thumb': i, src: previews[selected]?.[i] ?? '' }) : h('span', { class: 'sw', style: `background:${s.led || '#2a333d'}` }),
        s.name || `State ${i + 1}`,
        i === ctl.current && h('span', { class: 'live', title: 'Currently on the device' }, '● live'),
    ))))
    if (ctl.states.length > 1 && !ctl.binding) box.append(h('p', { class: 'hint' }, 'Each state has its own look and actions. Use a "Change state" action to switch between them.'))

    // State look
    const field = (label, input) => h('div', { class: 'row' }, h('label', {}, label), input)
    const bind = (key, el, cast = v => v) => { el.addEventListener('input', () => { st[key] = cast(el.value); save() }); return el }
    const check = (key, el, dflt) => { el.checked = st[key] ?? dflt; el.addEventListener('change', () => { st[key] = el.checked; save() }); return el }
    const opts = (key, pairs, dflt, rebuild = false) => {
        const el = h('select', {}, pairs.map(([v, t]) => h('option', { value: v, selected: (st[key] ?? dflt) === v }, t)))
        el.addEventListener('change', () => { st[key] = el.value; save(rebuild) })
        return el
    }
    const num = (key, dflt, min, max) => bind(key, h('input', { type: 'number', min, max, value: st[key] ?? dflt }), Number)
    const color = (key, dflt) => bind(key, h('input', { type: 'color', value: st[key] || dflt }))
    box.append(h('h3', {}, 'Look'))
    if (c.display) box.append(h('div', { class: 'preview-big' }, h('img', { 'data-preview': editing, src: previews[selected]?.[editing] ?? '', class: c.kind === 'dial' ? 'round' : '' })))
    // An app drawing the dial's screen makes the state's own look (text,
    // colours, image) moot: those fields go into a box that's never shown.
    const dialApp = c.kind === 'dial' ? dialConf?.apps?.find(a => a.type === dialConf?.current?.type) ?? null : null
    const look = dialApp ? h('div') : box
    if (dialApp) box.append(h('p', { class: 'hint' }, `The ${dialApp.title} app draws this screen, so this state's text, colours and image aren't used. Its name still identifies it for "Change state" actions.`),
        field('Name', bind('name', h('input', { type: 'text', value: st.name || '' }))))
    look.append(field('Name', bind('name', h('input', { type: 'text', value: st.name || '' }))))
    if (c.display) {
        const textArea = bind('text', h('textarea', { rows: 2 }, st.text || ''))
        look.append(field('Text', textArea))
        const insert = sym => {
            const pos = textArea.selectionStart ?? textArea.value.length
            textArea.value = textArea.value.slice(0, pos) + sym + textArea.value.slice(textArea.selectionEnd ?? pos)
            st.text = textArea.value
            save()
            useSymbol(sym)
            textArea.focus()
            textArea.selectionStart = textArea.selectionEnd = pos + sym.length
        }
        // The search button sits in the label column; the recent symbols fill two rows beside it
        const row = h('div', { class: 'row symbols' })
        const fillRow = () => row.replaceChildren(
            h('label', {}, h('button', { class: 'sym-search', title: 'Find any symbol by name', onclick: () => searchSymbols(sym => { insert(sym); fillRow() }) }, 'Symbols…')),
            h('div', { class: 'sym-grid' }, ...recentSymbols.map(sym => h('button', { class: 'sym', title: symbolTitle(sym), onclick: () => { insert(sym); fillRow() } }, sym))))
        fillRow()
        look.append(row)
        look.append(h('div', { class: 'row' }, h('label', {}, 'Font'),
            opts('font', [['sans', 'Sans'], ['narrow', 'Narrow'], ['serif', 'Serif'], ['mono', 'Mono']], 'sans'),
            num('fontSize', 20, 6, 120), 'px', color('fg', '#ffffff'),
            h('label', { class: 'inline' }, check('bold', h('input', { type: 'checkbox' }), true), 'Bold'),
            h('label', { class: 'inline' }, check('outline', h('input', { type: 'checkbox' }), Boolean(st.image)), 'Outline')))
        look.append(h('div', { class: 'row' }, h('label', {}, 'Text position'),
            opts('halign', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], 'center'),
            opts('valign', [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], 'middle')))
        const gradient = h('input', { type: 'checkbox' })
        gradient.checked = Boolean(st.bg2)
        gradient.addEventListener('change', () => { st.bg2 = gradient.checked ? (st.bg2 || '#000000') : null; save(true) })
        look.append(h('div', { class: 'row' }, h('label', {}, 'Background'), color('bg', '#000000'),
            h('label', { class: 'inline' }, gradient, 'Fade to'), st.bg2 && color('bg2', '#000000')))
        look.append(h('div', { class: 'row' }, h('label', {}, 'Border'), num('borderWidth', 0, 0, 20), 'px', color('borderColor', '#ffffff'),
            h('span', { class: 'hint' }, 'Corners'), num('radius', 0, 0, 120), 'px'))
        look.append(h('div', { class: 'row' }, h('label', {}, 'Indicator'),
            opts('barPos', [['none', 'None'], ['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']], 'none', true),
            (st.barPos ?? 'none') !== 'none' && color('barColor', '#00ff66'),
            (st.barPos ?? 'none') !== 'none' && h('span', { class: 'hint' }, 'size'),
            (st.barPos ?? 'none') !== 'none' && num('barSize', Math.round(c.display.h / 10), 1, 120)))
        look.append(h('div', { class: 'row' }, h('label', {}, 'Image'),
            h('button', { onclick: async () => { const img = await api.pickImage(); if (img) { st.image = img; save(true) } } }, st.image ? 'Replace…' : 'Choose…'),
            st.image && h('button', { onclick: () => { st.image = null; save(true) } }, 'Clear'),
            st.image && opts('fit', [['contain', 'Fit inside'], ['cover', 'Fill']], 'contain')))
        if (st.image) look.append(h('div', { class: 'row' }, h('label', {}, ''),
            h('span', { class: 'hint' }, 'Size'), num('imgScale', 100, 10, 300), '%',
            h('span', { class: 'hint' }, 'Opacity'), num('imgOpacity', 100, 0, 100), '%'))
    }
    if (c.led) look.append(field('LED color', bind('led', h('input', { type: 'color', value: st.led || '#000000' }))))

    // Actions
    box.append(h('h3', {}, 'Actions', h('span', { class: 'hint', style: 'text-transform:none;letter-spacing:0' }, ctl.states.length > 1 ? `for "${st.name}"` : '')))
    st.actions ??= {}
    // With wedges on the screen they do the pressing, so only turning is left
    const wedgesPress = Boolean(dialApp?.wedges)
    if (wedgesPress) box.append(h('p', { class: 'hint' }, 'The wedges above do the pressing: a tap and a hold belong to them, because the dial can\'t be pressed in without touching its face. Turning is still the dial\'s own.'))
    for (const trig of c.triggers) {
        if (wedgesPress && trig !== 'cw' && trig !== 'ccw') continue
        const list = (st.actions[trig] ??= [])
        box.append(h('div', { class: 'trigger' },
            h('div', { class: 'head' }, TRIGGER_NAMES[trig], (trig === 'cw' || trig === 'ccw') && onceControls(st, trig), trig === 'hold' && holdControls(st), h('span', { class: 'spacer' }),
                h('select', { onchange: e => { if (e.target.value) { list.push(newAction(e.target.value)); save(true) } } },
                    h('option', { value: '' }, '+ Add action'), Object.entries(gameActions()).map(([v, n]) => h('option', { value: v }, n))),
                h('button', { title: 'Run these actions now', onclick: () => api.test(selected, trig) }, 'Test')),
            list.length ? list.map((a, i) => actionRow(a, list, i)) : h('div', { class: 'empty' }, 'Nothing happens'),
        ))
    }
    if (!wedgesPress && c.triggers.includes('release')) box.append(h('p', { class: 'hint' }, 'To hold a game key while the control is held: set Press to "Key down" and Release to "Key up" (Send keys or Elite Dangerous).'))
    if (!wedgesPress && c.triggers.includes('hold')) box.append(h('p', { class: 'hint' }, 'Hold runs instead of Release when the control is held long enough, so put what a tap should do on Release. Press still runs either way, as soon as the control goes down.'))
    // Press holds a key down, Release lets it go, and Hold would replace that
    // release: held long enough, the key would never come back up
    // 'key' plus any action a game module brought: they can all be held
    const isKeyish = a => a.type === 'key' || a.type in (mods.actionTypes ?? {})
    const heldKey = a => isKeyish(a) && a.mode === 'down'
    const freedKey = a => isKeyish(a) && a.mode === 'up'
    if ((st.actions?.hold ?? []).length && !st.hold?.alsoRelease && (st.actions?.press ?? []).some(heldKey) && (st.actions?.release ?? []).some(freedKey)) {
        box.append(h('p', { class: 'hint warn' }, 'Press holds a key down and Release lets it go, but Hold replaces Release — held this long, the key would stay down. Tick "also run Release" next to Hold, or put a "Key up" among the Hold actions.'))
    }
}

// The dial's round screen: which app it shows for this game, that app's
// settings, and for a wedge app the wedges themselves
function renderDialApp(box, info) {
    dialConf = info
    const current = info.current ?? null
    const def = info.apps.find(a => a.type === current?.type) ?? null
    const config = current?.config ?? {}
    // Typing is saved lazily; anything that changes the shape of the panel
    // (adding or removing an action, the number of wedges) has to be saved
    // before the panel is rebuilt, because the rebuild reads it back from the
    // app — do it the other way round and the read undoes the edit
    const push = () => {
        laterSave('dial', () => api.setDialApp(current?.type ?? '', config))
    }
    const pushNow = async () => {
        clearTimeout(saveTimers['dial'])
        await api.setDialApp(current?.type ?? '', config)
        dialConf = await api.dialInfo()
        renderInspector()
    }
    const store = rebuild => (rebuild ? pushNow() : push())
    box.append(h('h3', {}, 'Dial screen'),
        h('div', { class: 'row' }, h('label', {}, 'Shows'),
            h('select', { onchange: e => api.setDialApp(e.target.value, {}).then(() => api.dialInfo().then(i => { dialConf = i; renderInspector() })) },
                h('option', { value: '', selected: !current }, 'Its own states (text and image)'),
                info.apps.map(a => h('option', { value: a.type, selected: current?.type === a.type, title: a.description }, a.title)))))
    if (!def) {
        box.append(h('p', { class: 'hint' }, 'An app takes over the round screen under the dial and draws it itself. Turning and pressing the dial still run the actions below.'))
        return
    }
    box.append(h('p', { class: 'hint' }, def.description))
    // Plain settings (the clock's hands)
    for (const f of def.config ?? []) {
        if (f.type === 'ms') {
            box.append(h('div', { class: 'row' }, h('label', {}, f.label),
                h('input', { type: 'number', min: 0.2, max: 10, step: 0.1, style: 'width:64px', value: ((Number(config[f.key]) || f.default || 600) / 1000).toFixed(1),
                    oninput: e => { config[f.key] = Math.round((Number(e.target.value) || 0.6) * 1000); push() } }),
                h('span', { class: 'hint' }, 'seconds held')))
        } else if (f.type === 'checkbox') {
            const cb = h('input', { type: 'checkbox' })
            cb.checked = config[f.key] ?? f.default ?? false
            cb.addEventListener('change', () => { config[f.key] = cb.checked; push() })
            box.append(h('div', { class: 'row' }, h('label', {}, f.label), h('label', { class: 'inline' }, cb, '')))
        } else {
            box.append(h('div', { class: 'row' }, h('label', {}, f.label),
                h('input', { type: 'text', value: config[f.key] ?? '', placeholder: f.placeholder ?? '', oninput: e => { config[f.key] = e.target.value; push() } })))
        }
    }
    if (!def.wedges) return
    // Wedges: how many, and what each one is
    const count = Math.max(1, Math.min(4, Number(config.count) || (config.wedges ?? []).length || 2))
    config.count = count
    config.wedges ??= []
    box.append(h('div', { class: 'row' }, h('label', {}, 'Wedges'),
        h('select', { onchange: e => { config.count = Number(e.target.value); api.setDialApp(current.type, config).then(() => api.dialInfo().then(i => { dialConf = i; renderInspector() })) } },
            [1, 2, 3, 4].map(n => h('option', { value: n, selected: count === n }, `${n}`)))))
    for (let i = 0; i < count; i++) {
        const wedge = (config.wedges[i] ??= {})
        wedge.actions ??= {}
        box.append(h('div', { class: 'row' }, h('label', {}, `Wedge ${i + 1}`),
            h('input', { type: 'text', value: wedge.label ?? '', placeholder: 'label', style: 'width:120px', oninput: e => { wedge.label = e.target.value; push() } }),
            h('input', { type: 'color', value: wedge.color ?? '#ff7700', oninput: e => { wedge.color = e.target.value; push() } })))
        // A wedge is a button, so it gets a tap and a hold like any other
        for (const [trig, title] of [['press', 'Tap'], ['hold', 'Hold']]) {
            const list = (wedge.actions[trig] ??= [])
            box.append(h('div', { class: 'trigger' },
                h('div', { class: 'head' }, title, h('span', { class: 'spacer' }),
                    h('select', { onchange: e => { if (e.target.value) { list.push(newAction(e.target.value)); pushNow() } } },
                        h('option', { value: '' }, '+ Add action'), Object.entries(gameActions()).map(([v, n]) => h('option', { value: v }, n)))),
                list.length ? list.map((a, k) => actionRow(a, list, k, store)) : h('div', { class: 'empty' }, 'Nothing happens')))
        }
    }
    box.append(h('p', { class: 'hint' }, 'Wedges start at the top and go clockwise, the first one centred on twelve o\'clock. A tap runs on lifting your finger; holding past the threshold runs Hold instead, with the ring filling on the dial while you hold. Pressing the dial itself still runs the dial\'s own actions below.'))
}

// ---------- microapps ----------

// A screen picked in the picture: its app for the game, and for this page
async function renderScreen(box) {
    const info = await api.appsInfo()
    if (selected !== SCREEN) return
    const s = info.surfaces.find(x => x.id === screenSurface)
    if (!s) return box.append(h('p', { class: 'hint' }, 'This device has no such screen.'))
    const sel = h('select', { onchange: e => api.setApp(s.id, e.target.value || null) },
        h('option', { value: '' }, 'None'), info.apps.map(a => h('option', { value: a.id, selected: info.assigned[s.id] === a.id }, a.title)))
    box.append(h('h2', {}, s.label), h('div', { class: 'sub' }, `${s.w}×${s.h} · what it shows on ${moduleName(info.game)} pages, and on this page`),
        h('div', { class: 'row' }, h('span', { class: 'hint' }, `${moduleName(info.game)} pages`), sel),
        pageAppRow(s.id, info),
        h('p', { class: 'hint' }, 'The game\'s pick shows on every page of that game, unless a page picks its own (or none).'),
        appFrames[s.id] ? h('div', { class: 'preview-big' }, h('img', { src: appFrames[s.id], 'data-app': s.id, style: s.w < 120 ? 'width:auto;height:200px' : 'width:100%' })) : '',
        h('div', { class: 'row' }, h('button', { onclick: () => select(APPS) }, 'All apps and alerts…')))
}

// Pages as a tree: each followed by its children, indented. [index, depth]
// pairs, for the ones in `allowed`; a page whose parent isn't allowed (or is
// gone) starts a branch of its own
function pageTree(allowed) {
    const ok = new Set(allowed), out = [], seen = new Set()
    const kids = i => profile.pages.map((p, j) => j).filter(j => ok.has(j) && profile.pages[j].parent === profile.pages[i].id)
    const walk = (i, depth) => { if (seen.has(i)) return; seen.add(i); out.push([i, depth]); kids(i).forEach(j => walk(j, depth + 1)) }
    const isRoot = j => { const pid = profile.pages[j].parent; const pi = pid ? profile.pages.findIndex(p => p.id === pid) : -1; return pi < 0 || !ok.has(pi) }
    allowed.filter(isRoot).forEach(i => walk(i, 0))
    allowed.forEach(i => walk(i, 0))
    return out
}

// Licenses & notices: the app's license, the notices it needs, and every
// third-party component with its license text (folded; search to filter)
async function showNotices() {
    const n = await api.notices()
    const link = url => url ? h('a', { href: '#', onclick: e => { e.preventDefault(); api.openExternal(url) } }, url) : ''
    const item = (title, license, url, text, open = false) => {
        const d = h('details', { 'data-q': `${title} ${license}`.toLowerCase() }, h('summary', {}, h('strong', {}, title), h('span', { class: 'lic' }, license)))
        // Texts are built only when opened: some are long
        d.addEventListener('toggle', () => { if (d.open && !d.querySelector('pre')) d.append(url ? h('p', {}, link(url)) : '', h('pre', {}, text)) })
        if (open) d.open = true
        return d
    }
    const search = h('input', { type: 'search', placeholder: 'Filter components by name or license' })
    const parts = h('div', {},
        h('h3', {}, `${n.app.name}: ${n.app.license}`), h('pre', {}, n.app.text),
        h('h3', {}, 'Notices'),
        n.notices.map(x => h('div', {}, h('p', {}, h('strong', {}, x.title), h('br'), x.text, x.url ? h('br') : '', link(x.url)))),
        h('h3', {}, 'Electron'), item(`Electron ${n.electron.version}`, n.electron.license, n.electron.url, n.electron.text),
        h('h3', {}, `Native libraries (${n.native.length})`),
        h('p', { class: 'hint' }, 'Bundled inside npm packages. The LGPL ones are separate shared libraries that can be replaced; their source is at each link.'),
        n.native.map(x => item(`${x.name} · in ${x.inside}`, x.license, x.url, x.text)),
        h('h3', {}, `npm packages (${n.packages.length})`), search,
        h('div', { class: 'pkgs' }, n.packages.map(x => item(`${x.name} ${x.version}`, x.license, x.url, x.text))),
        h('h3', {}, 'License texts'),
        n.texts.map(x => item(x.id, '', null, x.text)))
    search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase()
        for (const d of parts.querySelectorAll('.pkgs details')) d.style.display = !q || d.dataset.q.includes(q) ? '' : 'none'
    })
    const close = () => { overlay.remove(); window.removeEventListener('keydown', onKey) }
    const onKey = e => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close() } },
        h('div', { class: 'dialog notices' },
            h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, 'Licenses & notices'), h('span', { class: 'spacer', style: 'flex:1' }), h('button', { onclick: close }, 'Close')),
            h('div', { class: 'notices-body' }, parts)))
    document.body.append(overlay)
}
document.getElementById('notices-link').addEventListener('click', e => { e.preventDefault(); showNotices() })

// The app one page shows on a screen: the game's (default), none, or its own
// The three gauges a strip can show (mods/apps/bars): what each reads, between
// which limits, and which way round. An empty value leaves the slot out.
function barRows(surface, info) {
    const bars = [0, 1, 2].map(i => ({ value: '', label: '', min: 0, max: 100, dir: 'v', ...(info.bars?.[surface.id]?.[i] ?? {}) }))
    const push = () => laterSave(`bars:${surface.id}`, () => api.setBars(surface.id, bars.filter(b => b.value)))
    const rows = bars.map((b, i) => {
        const minIn = h('input', { type: 'number', style: 'width:72px', value: b.min, oninput: e => { b.min = Number(e.target.value); push() } })
        const maxIn = h('input', { type: 'number', style: 'width:72px', value: b.max, oninput: e => { b.max = Number(e.target.value); push() } })
        // Picking a value brings its usual range with it, so the limits start
        // somewhere sensible; they stay editable after
        const pick = e => {
            b.value = e.target.value
            const v = mods.values.find(x => x.id === b.value)
            if (v && v.min != null && v.max != null) { b.min = v.min; b.max = v.max; minIn.value = v.min; maxIn.value = v.max }
            push()
        }
        const numeric = mods.values.filter(v => !v.text)
        return h('div', { class: 'row' },
            h('span', { class: 'hint', style: 'width:38px' }, `#${i + 1}`),
            h('select', { onchange: pick },
                h('option', { value: '' }, '— none —'),
                Object.entries(Object.groupBy(numeric, v => v.group)).map(([g, list]) =>
                    h('optgroup', { label: g }, list.map(v => h('option', { value: v.id, selected: b.value === v.id }, v.label))))),
            minIn, maxIn,
            h('select', { onchange: e => { b.dir = e.target.value; push() } },
                h('option', { value: 'v', selected: b.dir === 'v' }, 'Vertical'),
                h('option', { value: 'h', selected: b.dir === 'h' }, 'Horizontal')),
            h('input', { type: 'text', style: 'width:92px', placeholder: 'label', value: b.label ?? '', oninput: e => { b.label = e.target.value; push() } }))
    })
    return h('div', {}, h('p', { class: 'hint' }, 'Each slot takes a knob\'s place: value, lower and upper limit, which way the bar fills, and a name of your own if the value\'s own is too long for the strip. Tap the strip on the device to switch between the knobs and the bars.'), ...rows)
}

function pageAppRow(surface, info) {
    const pg = profile.pages[profile.page], own = pg.apps ?? {}
    const value = !(surface in own) ? '' : own[surface] ?? 'none'
    const game = info.apps.find(a => a.id === info.assigned[surface])
    const sel = h('select', { onchange: async e => { await api.setPageApp(profile.page, surface, e.target.value); renderInspector() } },
        h('option', { value: '', selected: value === '' }, `Same as the game's (${game?.title ?? 'none'})`),
        h('option', { value: 'none', selected: value === 'none' }, 'None on this page'),
        info.apps.map(a => h('option', { value: a.id, selected: value === a.id }, a.title)))
    return h('div', { class: 'row' }, h('span', { class: 'hint' }, `On ${pageName(profile.page)}`), sel)
}

async function renderApps(box) {
    const info = await api.appsInfo()
    // Button apps: dragged onto the device picture, where they take a block of keys
    const bapps = await api.buttonAppList()
    Object.assign(bappDefs, bapps)
    box.append(h('h2', {}, 'Button apps'), h('div', { class: 'sub' }, 'Apps made of buttons: the keyboard, plus ones for the game of the page showing. Drag one onto the device picture: it takes the block of buttons starting where you drop it, on the page showing. Select one of its keys to remove it.'))
    box.append(h('div', { class: 'row bapps' }, Object.entries(bapps).map(([type, a]) => {
        const tile = h('div', { class: 'bapp-tile', draggable: 'true', title: a.description }, h('strong', {}, a.title), h('span', { class: 'hint' }, `${(a.size ?? a.min).join(' × ')} buttons (resize ${a.min.join('×')} to ${a.max.join('×')})`))
        tile.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-button-app', type); e.dataTransfer.effectAllowed = 'copy'; draggingApp = { type, ...a } })
        tile.addEventListener('dragend', () => { draggingApp = null; markBlock(null) })
        return tile
    })))
    box.append(h('h2', {}, `Apps · ${moduleName(info.game)}`), h('div', { class: 'sub' }, `Small live apps for the screens that aren't keys: the side strips (they replace the knob labels there) or a deck's own screen. Each game has its own choice: these are for ${moduleName(info.game)}, and change when the game does. Tap the screen on the device to flip through what an app shows.`))
    if (!info.surfaces.length) return box.append(h('p', { class: 'hint' }, `${deviceNames[currentDevice]} has no spare screen for apps.`))
    for (const s of info.surfaces) {
        const sel = h('select', { onchange: async e => { await api.setApp(s.id, e.target.value || null); renderInspector() } },
            h('option', { value: '' }, 'None'), info.apps.map(a => h('option', { value: a.id, selected: info.assigned[s.id] === a.id }, a.title)))
        // What the strip actually runs: the page's own app wins over the
        // game's (appFor in controller.js), so the settings shown match it
        const pageOwn = profile.pages[profile.page]?.apps ?? {}
        const liveId = s.id in pageOwn ? pageOwn[s.id] : info.assigned[s.id]
        const chosen = info.apps.find(a => a.id === liveId)
        box.append(h('h3', {}, `${s.label} · ${s.w}×${s.h}`), h('div', { class: 'row' }, h('span', { class: 'hint' }, `${moduleName(info.game)} pages`), sel), pageAppRow(s.id, info),
            chosen ? h('p', { class: 'hint' }, chosen.description) : '',
            chosen?.id === 'bars' ? barRows(s, info) : '',
            appFrames[s.id] ? h('div', { class: 'preview-big' }, h('img', { src: appFrames[s.id], 'data-app': s.id, style: s.w < 120 ? 'width:auto;height:200px' : 'width:100%' })) : '')
    }
    // Where game-event alerts flash
    box.append(h('h3', {}, 'Alerts'), h('p', { class: 'hint' }, 'Flash game events (interdiction, fuel low, mission complete, valuable scans…) on one of these screens for a few seconds.'),
        h('div', { class: 'row' }, h('select', { onchange: e => api.setAlerts(e.target.value || null) },
            h('option', { value: '' }, 'Off'), info.surfaces.map(s => h('option', { value: s.id, selected: info.alerts === s.id }, s.label)))))
    if (info.game !== 'elite') return
    box.append(h('p', { class: 'hint' }, 'Market prices come from Ardent Insight (EDDN, the same data Inara uses) and the game\'s own Cargo.json / Market.json.'))

    // Material targets for the Materials app
    const st = await api.getSettings()
    const targets = { ...(st.materialTargets ?? {}) }
    const saveTargets = () => api.setSetting('materialTargets', Object.fromEntries(Object.entries(targets).filter(([, v]) => v > 0)))
    box.append(h('h3', {}, 'Material targets'), h('p', { class: 'hint' }, 'The Materials app lists anything below its target. Leave blank for no target.'))
    const grid = h('div', { class: 'mat-grid' })
    for (const m of st.materials) grid.append(h('label', {}, h('span', {}, `${m.label} `, h('em', {}, `(${m.count})`)),
        h('input', { type: 'number', min: 0, value: targets[m.name] ?? '', oninput: e => { targets[m.name] = Number(e.target.value) || 0; saveTargets() } })))
    box.append(st.materials.length ? grid : h('p', { class: 'hint' }, 'No materials known yet; they appear once the game has run.'))

}

// Show running apps on the device picture
function showAppFrames() {
    document.querySelectorAll('#ct .appstrip').forEach(e => e.remove())
    const l = lay()
    for (const side of ['left', 'right']) {
        if (!appFrames[side]) continue
        const parts = Object.entries(l.strips).filter(([id]) => (side === 'left' ? /L$/ : /R$/).test(id)).map(([, r]) => r)
        if (!parts.length) continue
        const x = parts[0].x, y = Math.min(...parts.map(p => p.y)), w = parts[0].w, hh = Math.max(...parts.map(p => p.y + p.h)) - y
        document.getElementById('ct').append(h('div', { class: `appstrip${selected === SCREEN && screenSurface === side ? ' selected' : ''}`, title: 'Microapp: click for its app', style: `left:${x}px;top:${y}px;width:${w}px;height:${hh}px`, onclick: () => pickScreen(side) }, h('img', { src: appFrames[side] })))
    }
    const lcdImg = document.querySelector('#ct [data-id="lcd"] img')
    if (lcdImg && appFrames.lcd) lcdImg.src = appFrames.lcd
}

// ---------- game modules ----------

// Settings: features that can be switched on or off
const FEATURE_NOTES = {
    webDevices: 'If a firewall is on, let the phone in, e.g. sudo ufw allow from 10.0.0.0/24 to any port 7483.',
    tiltSelect: 'Pick it per device: right-click a phone or tablet, then "Upside down means…".',
    keyboardBacklight: 'Pick it per action: Brightness → "Galleon keyboard backlight" or "all devices and the keyboard". Needs 72-galleon-backlight.rules installed.',
}
// The id of a feature this window just switched, so the broadcast that comes
// back doesn't redraw the page under the pointer for a change already shown
let myFeature = null

// A settings panel a game mod asked for (module.settingsPanel()), drawn from
// data. The base app has no idea what game any of it belongs to: it renders
// the field types and calls back into the module by name.
async function renderModPanel(box, panel, mine = renderToken) {
    let values = panel.read ? await api.modCall(panel.module, panel.read).catch(() => ({})) : {}
    if (mine !== renderToken) return
    if (values?.error) values = {}
    box.append(h('h3', {}, panel.title ?? panel.moduleName))
    if (panel.hint) box.append(h('p', { class: 'hint' }, panel.hint))

    const callMod = (method, ...args) => laterSave(`mod:${panel.module}:${method}:${args[0] ?? ''}`,
        () => api.modCall(panel.module, method, ...args))

    for (const f of panel.fields ?? []) {
        if (f.type === 'group') {
            // A switch with its own fields under it, and a line of status
            const conf = { ...(values[f.key] ?? {}) }
            const on = h('input', { type: 'checkbox' })
            on.checked = Boolean(conf.enabled)
            const put = () => callMod(f.call, f.key, conf)
            on.addEventListener('change', () => { conf.enabled = on.checked; put() })
            box.append(h('div', { class: 'trigger' },
                h('div', { class: 'head' }, h('label', { class: 'inline' }, on, f.label)),
                f.hint ? h('p', { class: 'hint' }, f.hint) : '',
                (f.fields ?? []).map(sub => h('div', { class: 'row' }, h('label', {}, sub.label),
                    h('input', { type: sub.type === 'password' ? 'password' : 'text', value: conf[sub.key] ?? '', placeholder: sub.placeholder ?? '',
                        onchange: e => { conf[sub.key] = e.target.value.trim(); put() } }))),
                conf.status ? h('p', { class: 'hint' }, `Last: ${conf.status}`) : ''))
        } else if (f.type === 'button') {
            const btn = h('button', {}, f.label)
            btn.addEventListener('click', async () => {
                btn.disabled = true
                const res = await api.modCall(panel.module, f.call).catch(err => ({ ok: false, error: err.message }))
                btn.disabled = false
                if (res?.error || res?.ok === false) log(`${panel.moduleName}: ${res.error ?? 'failed'}`)
                else if (res?.paste) log(`${panel.moduleName}: finish in the browser, then paste the address back here`)
                renderInspector()
            })
            box.append(h('div', { class: 'row' }, btn))
        } else if (f.type === 'list') {
            const items = values[f.key] ?? []
            if (!items.length) box.append(h('p', { class: 'hint' }, `No ${f.label.toLowerCase()} yet.`))
            for (const item of items) {
                const name = item.name ?? item.label ?? String(item)
                const row = [h('span', {}, name)]
                if (f.remove && item.id != null) {
                    const rm = h('button', {}, 'Remove')
                    rm.addEventListener('click', async () => { await api.modCall(panel.module, f.remove, item.id); renderInspector() })
                    row.push(rm)
                }
                box.append(h('div', { class: 'row' }, ...row))
            }
        } else if (f.type === 'select') {
            const options = values[`${f.key}Options`] ?? []
            box.append(h('div', { class: 'row' }, h('label', {}, f.label),
                h('select', { onchange: e => api.modCall(panel.module, f.call, { [f.key]: e.target.value }).then(() => renderInspector()) },
                    options.map(o => h('option', { value: o.value ?? o, selected: (o.value ?? o) === values[f.key] }, o.label ?? o)))))
        } else {
            const input = h('input', { type: f.type === 'password' ? 'password' : 'text',
                value: f.type === 'password' ? '' : (values[f.key] ?? ''), placeholder: f.placeholder ?? '', style: 'width:100%' })
            // Committed when the box is left, so a redraw can't interrupt typing
            input.addEventListener('change', () => callMod(f.call, { [f.key]: input.value.trim() || null }))
            box.append(h('div', { class: 'row' }, h('label', {}, f.label), input))
        }
    }
}

async function renderSettings(box) {
    const mine = renderToken
    box.append(h('h2', {}, 'Settings'), h('div', { class: 'sub' }, 'Everything the app can be made of, and whether it is switched on.'))
    await renderMods(box, mine)
    if (selected === SETTINGS && mine === renderToken) renderRestart(box)
}

// Restart, at the foot of the page: mods are read once at start-up, so a
// change up there needs a new run before it means anything.
function renderRestart(box) {
    const waiting = (modRows ?? []).filter(m => m.enabled !== m.loaded)
    const btn = h('button', {}, 'Restart the app')
    btn.addEventListener('click', async () => {
        btn.disabled = true
        btn.textContent = 'Restarting…'
        // Anything half-typed elsewhere goes now, not after the app has gone
        flushSaves()
        try { await api.restartApp() } catch { btn.disabled = false; btn.textContent = 'Restart the app' }
    })
    box.append(h('h3', {}, 'Restart'),
        h('p', { class: 'hint', id: 'restart-note' }, waiting.length
            ? `${waiting.length} mod${waiting.length > 1 ? 's' : ''} changed and ${waiting.length > 1 ? 'are' : 'is'} waiting for a restart: ${waiting.map(m => m.name).join(', ')}.`
            : 'Closes the decks properly on the way out and brings everything back up. Mods are read at start-up, so a change there needs this.'),
        h('div', { class: 'row' }, btn))
}

// Mods: the games, apps and decks that live in app/mods, each its own
// directory. Switching one off makes the app behave as though it was never
// installed -- but loading happens once at start-up, so it takes a restart.
const MOD_GROUPS = { decks: 'Decks', games: 'Games', apps: 'Apps', features: 'Features' }
// The last list drawn, so the restart note below can name what's waiting
let modRows = []
// Which rows have their children showing, kept across redraws
const modOpen = new Set()
// key -> the bits of its row that change, so switching one updates the page
// in place. Rebuilding sixty-seven rows to tick a box threw the scroll back
// to the top and lost which rows were unfolded.
let modRefs = new Map()
let modSections = []

// What the (i) says about a mod
const modAbout = m => [m.description || 'No description.',
    `${m.key}${m.requires.length ? ` \u00b7 needs ${m.requires.join(', ')}` : ''}`,
    m.broken ? `Broken: ${m.broken}` : (m.enabled && !m.loaded && m.skipped) ? m.skipped : '',
].filter(Boolean).join('\n\n')

const modNote = m => m.enabled === m.loaded || m.kind === 'feature' ? '' : '\u00b7 restart to apply'

// Take a fresh list and fold it into the rows already on screen
function applyMods(list) {
    if (!Array.isArray(list)) return
    modRows = list
    const byKey = Object.fromEntries(list.map(m => [m.key, m]))
    for (const [key, ref] of modRefs) {
        const m = byKey[key]
        if (!m) continue
        ref.input.checked = m.enabled
        ref.note.textContent = modNote(m)
        ref.info.title = modAbout(m)
        if (ref.count) {
            const kids = list.filter(x => x.requires.includes(key))
            ref.count.textContent = `\u00b7 ${kids.filter(k => k.enabled).length}/${kids.length} under it`
        }
    }
    for (const sec of modSections) {
        const shown = sec.keys.map(k => byKey[k]).filter(Boolean)
        sec.el.textContent = `${sec.title} \u00b7 ${shown.filter(m => m.enabled).length} of ${shown.length} on`
    }
    const waiting = list.filter(m => m.enabled !== m.loaded && m.kind !== 'feature')
    const foot = document.getElementById('restart-note')
    if (foot) foot.textContent = waiting.length
        ? `${waiting.length} mod${waiting.length > 1 ? 's' : ''} changed and ${waiting.length > 1 ? 'are' : 'is'} waiting for a restart: ${waiting.map(m => m.name).join(', ')}.`
        : 'Closes the decks properly on the way out and brings everything back up. Mods are read at start-up, so a change there needs this.'
}

async function renderMods(box, mine = renderToken) {
    const list = await api.mods().catch(() => [])
    modRows = list
    if (selected !== SETTINGS || mine !== renderToken) return
    modRefs = new Map()
    modSections = []
    const byKey = Object.fromEntries(list.map(m => [m.key, m]))
    // A mod hangs under what it needs. One that needs nothing stands on its
    // own under its category; one that needs several shows under each of
    // them, and is the same switch wherever it appears.
    // Nested items go by kind, then by name: Elite's keys together, its
    // screen apps together, and each run in alphabetical order
    const childrenOf = key => list.filter(m => m.requires.includes(key))
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
    const rooted = new Set(list.filter(m => m.requires.some(r => byKey[r])).map(m => m.key))

    box.append(h('h2', {}, 'Mods'), h('div', { class: 'sub' }, 'Everything optional is a directory under app/mods: a game, an app, a deck. Switch one off and the app runs as though it had never been installed \u2014 it shows up in no list, and a page that still uses it keeps its layout for when you switch it back on. Switching something off takes whatever needs it with it; switching it back on brings only itself. Changes take effect when the app restarts.'))
    if (!list.length) return box.append(h('p', { class: 'hint' }, 'No mods found in app/mods.'))

    for (const [cat, title] of Object.entries(MOD_GROUPS)) {
        // By the name on the row, not the directory it came from: someone
        // looking for a deck looks for what it's called
        const roots = list.filter(m => m.category === cat && !rooted.has(m.key))
            .sort((a, b) => a.name.localeCompare(b.name))
        if (!roots.length) continue
        // Count what this section actually shows -- its roots and everything
        // nested under them -- not every mod filed under the category. Elite's
        // apps are drawn under Elite, so Apps shouldn't claim them, and a
        // feature that hangs off a deck is counted with that deck.
        const shown = []
        const walk = m => { shown.push(m); for (const kid of childrenOf(m.key)) walk(kid) }
        for (const m of roots) walk(m)
        const head = h('h3', {}, `${title} \u00b7 ${shown.filter(m => m.enabled).length} of ${shown.length} on`)
        modSections.push({ el: head, title, keys: shown.map(m => m.key) })
        box.append(head)
        for (const m of roots) modRow(box, m, 0, childrenOf)
    }
}

// One mod, then whatever needs it, indented under it
function modRow(box, m, depth, childrenOf) {
    const on = h('input', { type: 'checkbox' })
    on.checked = m.enabled
    const kids = childrenOf(m.key)

    on.addEventListener('change', async () => {
        // Off takes everything that needs this with it; on brings only this.
        // The answer is the whole list, folded into the rows already drawn.
        applyMods(await api.setModTree(m.key, on.checked))
    })

    // The arrow folds what's under this one away. Nothing is nested under
    // most mods, and those get a blank of the same width so the names line up.
    let open = modOpen.has(m.key)
    const fold = kids.length
        ? h('button', { class: 'fold', title: 'Show or hide what needs this' }, open ? '\u25be' : '\u25b8')
        : h('span', { class: 'fold' }, '')

    // What it is, on hovering the (i), rather than a paragraph under every row
    const count = kids.length ? h('span', { class: 'hint' }, `\u00b7 ${kids.filter(k => k.enabled).length}/${kids.length} under it`) : null
    const note = h('span', { class: 'hint' }, modNote(m))
    const info = h('span', { class: 'mod-info', title: modAbout(m) }, 'i')
    modRefs.set(m.key, { input: on, note, info, count })

    box.append(h('div', { class: 'row mod', style: `margin-left:${depth * 22}px` }, fold,
        h('label', { class: 'inline' }, on, h('strong', {}, m.name)),
        h('span', { class: 'hint mod-kind' }, m.kind),
        count ?? '', note, info))

    // The children get a box of their own, so folding is one flag here rather
    // than a rebuild of the whole page (which threw the scroll back to the top)
    if (kids.length) {
        const kidsBox = h('div', { class: 'mod-kids' })
        kidsBox.hidden = !open
        box.append(kidsBox)
        for (const kid of kids) modRow(kidsBox, kid, depth + 1, childrenOf)
        fold.addEventListener('click', () => {
            open = !open
            open ? modOpen.add(m.key) : modOpen.delete(m.key)
            kidsBox.hidden = !open
            fold.textContent = open ? '\u25be' : '\u25b8'
        })
    }
}
// What's switched on, for the menus that depend on it
async function refreshFeatures() {
    const f = await api.features().catch(() => ({}))
    webDevicesOn = Boolean(f.webDevices?.on)
    tiltOn = Boolean(f.tiltSelect?.on && f.webDevices?.on)
    await refreshFeatures()
}
// Closing or reloading the window shouldn't drop the last thing typed
window.addEventListener('beforeunload', () => flushSaves())

api.on('groups', groups => {
    appGroups = Array.isArray(groups) ? groups : []
    renderTabs()
    if (selected === GROUP) renderInspector()
})

api.on('features', async () => {
    const mine = myFeature
    myFeature = null
    await refreshFeatures()
    // Ours, and nothing hangs off it: the checkbox is already right, and
    // redrawing would only throw the page back to the top
    const parents = Object.values(await api.features().catch(() => ({}))).map(f => f.parent)
    const needsRedraw = !mine || parents.includes(mine)
    if (selected === SETTINGS && needsRedraw) renderInspector()
    else if (selected !== SETTINGS && selected && byId[selected]) renderInspector() // the Brightness action's device list
    if (currentModel?.startsWith('web:')) webConf = await api.webInfo(currentDevice)
})

async function renderModules(box) {
    box.append(h('h2', {}, 'Games'),
        h('div', { class: 'sub' }, 'Each game\'s integration is a module you can switch off. Pages belong to a game: devices show the pages of the game picked at the top (Auto follows whichever game is running, and falls back to Desktop when none is).'))
    // Desktop's colour: what apps, button apps, alerts and the boot use with no game
    const st0 = await api.getSettings()
    if (selected !== MODULES) return
    const color = h('input', { type: 'color', value: st0.desktopColor || '#3ad7b0' })
    color.addEventListener('change', () => api.setDesktopColor(color.value))
    box.append(h('div', { class: 'row' }, h('label', { class: 'inline' }, 'Desktop colour', color),
        h('button', { class: 'tab-btn', onclick: async () => { await api.setDesktopColor(null); renderInspector() } }, 'Default'),
        h('span', { class: 'hint' }, 'Apps and button apps use each game\'s own colours; this one is for Desktop.')))
    for (const m of mods.modules) {
        const on = h('input', { type: 'checkbox' })
        on.checked = m.enabled
        on.addEventListener('change', () => api.setModule(m.id, on.checked))
        box.append(h('div', { class: 'row' }, h('label', { class: 'inline' }, on, h('strong', {}, m.name)),
            h('span', { class: `hint ${m.running ? 'ok' : ''}` }, !m.enabled ? 'off: no lamps, triggers, apps or actions from it' : m.running ? 'running now' : 'not running')))
    }
    // Whatever the loaded game modules ask for, drawn from their own data.
    // Nothing here knows which game it's drawing.
    for (const panel of await api.modSettings().catch(() => [])) {
        if (selected !== MODULES) return
        await renderModPanel(box, panel)
    }
}

// ---------- game triggers ----------

function matchTriggers(query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return forGame(triggers).filter(t => {
        const hay = `${t.label} ${t.id} ${t.group}`.toLowerCase().split(/[^a-z0-9]+/)
        return words.every(w => hay.some(x => x.startsWith(w)))
    })
}

function fillTriggerOptions(select, query, current) {
    const list = matchTriggers(query)
    const groups = {}
    for (const t of list) (groups[t.group] ??= []).push(t)
    select.replaceChildren(
        h('option', { value: '', selected: !list.some(t => t.id === current) }, query ? `— ${list.length} match${list.length === 1 ? '' : 'es'} —` : '— choose event —'),
        ...Object.entries(groups).map(([g, ts]) => h('optgroup', { label: g }, ts.map(t => h('option', { value: t.id, selected: t.id === current }, t.label)))),
    )
}

const triggerLabel = id => triggerById[id] ? `${triggerById[id].group.replace(/^Journal: /, 'Journal · ')} · ${triggerById[id].label}` : id

function addRule(trigger = '') {
    (profile.rules ??= []).push({ trigger, module: pageGame(), enabled: true, filter: { field: '', value: '' }, actions: [] })
    save(true)
}

function renderRules(box) {
    profile.rules ??= []
    const game = pageGame()
    const about = mods.modules.find(m => m.id === game)?.triggerAbout ? ` ${mods.modules.find(m => m.id === game).triggerAbout}` : ''
    box.append(h('h2', {}, `Game triggers · ${moduleName(game)}`),
        game !== 'none' && h('div', { class: 'sub' }, `When something happens in ${moduleName(game)}, run actions: switch page, change a key's state, send keys…${about} Each game has its own triggers; pick the game at the top.`))
    if (game === 'none') return box.append(h('p', { class: 'hint' }, 'Desktop pages have no game to trigger on. Pick Elite Dangerous or EVE Online at the top to see and edit their triggers.'))
    if (!mods.modules.find(m => m.id === game)?.enabled) return box.append(h('p', { class: 'hint' }, `The ${moduleName(game)} module is off (Games).`))
    box.append(h('h3', {}, 'Recent game events', h('span', { class: 'spacer' }), h('span', { class: 'hint', style: 'text-transform:none;letter-spacing:0' }, 'click one to make a trigger')))
    box.append(h('div', { class: 'feed', id: 'event-feed' }))
    renderFeed()
    const mine = profile.rules.map((rule, i) => [rule, i]).filter(([rule]) => ruleGame(rule) === game)
    box.append(h('h3', {}, `Triggers (${mine.length})`, h('span', { class: 'spacer' }), h('button', { onclick: () => addRule() }, '+ Add trigger')))
    if (!mine.length) box.append(h('p', { class: 'hint' }, game === 'eve' ? 'None yet. Example: "Entered low-sec" → Switch page to a combat page.' : 'None yet. Example: "Landing gear down: on" → Change state "Set to Down" on the gear key, so the key follows the game.'))
    mine.forEach(([rule, i]) => {
        const select = h('select', { class: 'elite', onchange: e => { rule.trigger = e.target.value; save(true) } })
        const search = h('input', { type: 'text', class: 'elite-search', placeholder: 'Search events…', oninput: () => fillTriggerOptions(select, search.value, rule.trigger),
            onkeydown: e => { if (e.key === 'Enter') { const first = matchTriggers(search.value)[0]; if (first) { rule.trigger = first.id; save(true) } } } })
        fillTriggerOptions(select, '', rule.trigger)
        const enabled = h('input', { type: 'checkbox', title: 'Enabled' })
        enabled.checked = rule.enabled !== false
        enabled.addEventListener('change', () => { rule.enabled = enabled.checked; save() })
        rule.filter ??= { field: '', value: '' }
        const list = (rule.actions ??= [])
        box.append(h('div', { class: `trigger${rule.enabled === false ? ' disabled' : ''}` },
            h('div', { class: 'head' }, enabled,
                h('input', { type: 'text', value: rule.name || '', placeholder: rule.trigger ? triggerLabel(rule.trigger) : 'Name (optional)', oninput: e => { rule.name = e.target.value; save() } }),
                h('button', { title: 'Run these actions now', onclick: () => rule.trigger && api.testRule(rule.trigger) }, 'Test'),
                h('button', { class: 'danger', title: 'Delete trigger', onclick: () => { profile.rules.splice(i, 1); save(true) } }, '✕')),
            h('div', { class: 'action' }, h('strong', { style: 'font-size:12px;width:92px' }, 'When'), search, select),
            rule.trigger.startsWith('journal.') && filterRow(rule),
            h('div', { class: 'action' }, h('strong', { style: 'font-size:12px;width:92px' }, 'Do'),
                h('select', { onchange: e => { if (e.target.value) { list.push(newAction(e.target.value)); save(true) } } },
                    h('option', { value: '' }, '+ Add action'), Object.entries(gameActions()).map(([v, n]) => h('option', { value: v }, n)))),
            list.length ? list.map((a, k) => actionRow(a, list, k)) : h('div', { class: 'empty' }, 'No actions yet'),
        ))
    })
    box.append(h('p', { class: 'hint' }, 'When the app starts it reads where the game already is: triggers then only switch pages and set states, they never press keys.'))
    loadTriggerFields(profile.rules ?? [])
}

// Extra fields a trigger can be matched on, by trigger id. Filled by asking
// the module the trigger belongs to; it stays empty for a module that offers
// none, which is the same as having no filter to draw.
let triggerFields = {}

// Ask for the ones this rule needs, and redraw once they arrive
async function loadTriggerFields(rules) {
    const want = rules.map(r => [r.trigger, ruleGame(r)]).filter(([t, g]) => t && g && g !== 'none' && !(t in triggerFields))
    if (!want.length) return
    for (const [trigger, game] of want) {
        const got = await api.modCall(game, 'triggerFields', trigger).catch(() => null)
        triggerFields[trigger] = Array.isArray(got) ? got : []
    }
    if (selected === RULES) renderInspector()
}

// "Only if <field> <op> <value>" for a journal trigger: the fields that event
// has (from the journal docs and your own journals), with example values
function filterRow(rule) {
    // Asked of whichever game the rule belongs to, rather than imported from
    // one: a mod for any game can offer fields on its own triggers
    const fields = triggerFields[rule.trigger] ?? []
    const f = rule.filter
    const known = fields.find(x => x.f === f.field)
    const custom = Boolean(f.field) && !known
    const fieldSel = h('select', { onchange: e => { f.field = e.target.value === '__custom' ? (f.field || ' ') : e.target.value; f.value = ''; save(true) } },
        h('option', { value: '', selected: !f.field }, 'any (no condition)'),
        fields.map(x => h('option', { value: x.f, selected: x.f === f.field, title: x.d }, x.f)),
        h('option', { value: '__custom', selected: custom }, 'other field…'))
    const listId = `vals-${Math.random().toString(36).slice(2)}`
    return h('div', { class: 'action' }, h('strong', { style: 'font-size:12px;width:92px' }, 'Only if'), fieldSel,
        custom && h('input', { type: 'text', value: f.field.trim(), placeholder: 'Field.Name', style: 'max-width:140px', oninput: e => { f.field = e.target.value; save() } }),
        f.field && h('select', { onchange: e => { f.op = e.target.value; save() } }, [['=', 'is'], ['!=', 'is not'], ['contains', 'contains'], ['<', '<'], ['>', '>']].map(([v, t]) => h('option', { value: v, selected: (f.op ?? '=') === v }, t))),
        f.field && h('input', { type: 'text', value: f.value ?? '', list: listId, placeholder: known?.x?.[0] ? `e.g. ${known.x[0]}` : 'value', oninput: e => { f.value = e.target.value; save() } }),
        f.field && h('datalist', { id: listId }, (known?.x ?? []).map(v => h('option', { value: v }))),
        known?.d && h('div', { class: 'hint', style: 'width:100%' }, known.d))
}

function renderFeed() {
    const feed = document.getElementById('event-feed')
    if (!feed) return
    const events = recentEvents.filter(ev => (triggerById[ev.id]?.module ?? 'elite') === pageGame())
    feed.replaceChildren(...(events.length ? events.map(ev => h('button', { class: 'ev', title: ev.id, onclick: () => addRule(ev.id) },
        h('span', { class: 'hint' }, new Date(ev.time).toLocaleTimeString()), ' ', triggerLabel(ev.id))) : [h('span', { class: 'hint' }, 'Nothing yet. Events appear here while the game runs.')]))
}

// Every search word must start a word of the action's name, id, category,
// key or toggle label ("light" finds Spot Light and Headlights' LIGHTS label,
// not Flight Assist)
function matchElite(query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return Object.values(elite.actions)
        .filter(act => {
            const hay = `${act.name} ${act.id} ${act.category} ${act.label ?? ''} ${act.toggle?.label ?? ''} ${act.toggle ? 'toggle' : ''}`.toLowerCase().split(/[^a-z0-9]+/)
            return words.every(w => hay.some(h => h.startsWith(w)))
        })
        .sort((x, y) => x.category.localeCompare(y.category) || x.name.localeCompare(y.name))
}

function fillEliteOptions(select, query, current) {
    const acts = matchElite(query)
    const groups = {}
    for (const act of acts) (groups[act.category] ??= []).push(act)
    const listed = acts.some(act => act.id === current)
    select.replaceChildren(
        h('option', { value: '', selected: !listed }, query ? `— ${acts.length} match${acts.length === 1 ? '' : 'es'} —` : '— choose action —'),
        ...Object.entries(groups).map(([cat, list]) => h('optgroup', { label: cat },
            list.map(act => h('option', { value: act.id, selected: act.id === current }, `${act.toggle ? '⇄ ' : ''}${act.name}${act.combo ? `  [${act.label}]` : '  (no key)'}`)))),
    )
}

// Picking a game toggle (landing gear, lights…) on a control that only has one
// state gives it the toggle's two states, each sending the key and flipping
// to the other state.
function makeToggleStates(a) {
    if (selected === RULES) return
    const act = elite.actions[a.action]
    const ctl = data(selected)
    if (!act?.toggle || ctl.states.length !== 1) return
    const c = byId[selected]
    const base = ctl.states[0]
    const press = base.actions.press ?? []
    if (!press.includes(a)) return
    if (!press.some(x => x.type === 'state')) press.push({ type: 'state', op: 'next', index: 0, target: '' })
    const label = act.toggle.label.replace(' ', '\n')
    const fontSize = c.kind === 'dial' ? 34 : c.kind === 'knob' ? 13 : 16
    const [off, on] = act.toggle.states
    Object.assign(base, { name: off[0] + off.slice(1).toLowerCase(), text: c.display ? `${label}\n${off}` : base.text, fontSize: c.display ? fontSize : base.fontSize })
    const second = structuredClone(base)
    Object.assign(second, { name: on[0] + on.slice(1).toLowerCase(), text: c.display ? `${label}\n${on}` : base.text, bg: '#8a5a00', fg: '#ffffff' })
    if (c.led) { base.led = '#000000'; second.led = '#ffa000' }
    ctl.states.push(second)
}

// How long this state's control must be held before its Hold actions run, and
// whether the Release still runs afterwards (a control that holds a key down on
// press needs its key up, so it has to be able to ask for both)
function holdControls(st) {
    const hold = st.hold ?? {}
    const ms = Number(hold.ms) || 600
    const set = patch => { st.hold = { ...(st.hold ?? {}), ms, ...patch }; save(true) }
    const also = h('input', { type: 'checkbox', title: 'Run the Release actions after the Hold ones, instead of replacing them. Needed when Press holds a key down and Release lets it go.' })
    also.checked = Boolean(hold.alsoRelease)
    also.addEventListener('change', () => set({ alsoRelease: also.checked }))
    const ring = h('input', { type: 'checkbox', title: 'While the control is held, its screen shows a ring filling clockwise, closing as the hold fires. Controls without a screen (round and square buttons) can\'t show it.' })
    ring.checked = hold.ring !== false
    ring.addEventListener('change', () => set({ ring: ring.checked }))
    return h('span', { class: 'once' },
        h('span', { class: 'hint' }, 'after'),
        h('input', { type: 'number', min: 0.2, max: 10, step: 0.1, value: (ms / 1000).toFixed(1), style: 'width:64px', title: 'How long the control must be held for these actions to run', oninput: e => { st.hold = { ...(st.hold ?? {}), ms: Math.round((Number(e.target.value) || 0.6) * 1000) }; save() } }),
        h('span', { class: 'hint' }, 'seconds held'),
        h('label', { class: 'inline' }, also, 'also run Release'),
        h('label', { class: 'inline' }, ring, 'ring'))
}

// Checkbox (+ quiet time) that makes a turn fire once per twist instead of per tick
function onceControls(st, trig) {
    const once = (st.once ??= {})[trig] ?? { on: false, gap: 300 }
    const box = h('input', { type: 'checkbox', title: 'Fire once per twist, ignoring the rest of the ticks' })
    box.checked = Boolean(once.on)
    box.addEventListener('change', () => { st.once[trig] = { ...once, on: box.checked }; save(true) })
    return h('span', { class: 'once' },
        h('label', { class: 'inline' }, box, 'Once per twist'),
        once.on && h('input', { type: 'number', min: 50, max: 3000, step: 50, value: once.gap ?? 300, title: 'How long the knob must rest before the next twist counts', oninput: e => { st.once[trig] = { ...once, on: true, gap: Number(e.target.value) || 300 }; save() } }),
        once.on && h('span', { class: 'hint' }, 'ms rest'))
}

// Mix a color into black, for a dark tinted background
function tint(hex, amount) {
    const n = parseInt(hex.slice(1), 16)
    return '#' + [16, 8, 0].map(sh => Math.round(((n >> sh) & 255) * amount).toString(16).padStart(2, '0')).join('')
}

// Bind a control to a game state: two states named after it ("Up"/"Down"),
// labelled with it ("Gear"), dark when clear and lit in its color when set,
// and a press that sends the game's toggle
async function bindElite(c, ctl, id, select) {
    const b = BINDING_BY_ID[id]
    if (!b) { delete ctl.binding; save(true); return }
    const custom = ctl.states.length > 1 || ctl.states.some(st => Object.values(st.actions ?? {}).some(l => l.length))
    if (custom && !await ask(`Replace this control's states, look and actions with ${b.label}: ${b.states.join(' / ')}?`, 'Replace')) {
        select.value = ctl.binding ?? ''
        return
    }
    const fontSize = c.kind === 'dial' ? 34 : c.kind === 'knob' ? 12 : b.label.length > 9 ? 14 : 17
    const label = c.kind === 'knob' || b.label.length > 9 ? b.label.replace(' ', '\n') : b.label
    const actions = () => ({ press: b.action ? [{ type: 'elite', action: b.action, mode: 'tap', hold: 60 }] : [], release: [] })
    const barSize = c.display ? Math.round(Math.min(c.display.w, c.display.h) / 9) : undefined
    const off = { ...defaultState(c), name: b.states[0], text: `${label}\n${b.states[0]}`, fontSize, bg: '#14181d', fg: '#8f9aa6',
        barPos: 'bottom', barColor: '#39424b', barSize, actions: actions() }
    const on = { ...defaultState(c), name: b.states[1], text: `${label}\n${b.states[1]}`, fontSize, bg: tint(b.color, 0.3), fg: '#ffffff',
        barPos: 'bottom', barColor: b.color, barSize, borderWidth: 3, borderColor: b.color, radius: 6, actions: actions() }
    if (c.led) { off.led = '#000000'; on.led = b.color }
    ctl.binding = b.id
    ctl.states = [off, on]
    ctl.current = 0
    editing = 0
    save(true)
}

function newAction(type) {
    if (type === 'elite') return { type, action: '', mode: 'tap', hold: 60 }
    if (type === 'key') return { type, keys: '', mode: 'tap', hold: 60 }
    if (type === 'command') return { type, command: '' }
    if (type === 'if') return { type, state: forGame(BINDINGS)[0]?.id ?? '', value: 1, actions: [] }
    if (type === 'app') return { type, surface: '', app: 'next', device: '' }
    if (type === 'brightness') return { type, op: 'up', value: 10, device: '' }
    if (type === 'ifvalue') return { type, what: forGame(mods.values).find(v => !v.text)?.id ?? '', op: '<', value: 25, actions: [] }
    if (type === 'stop') return { type }
    if (type === 'delay') return { type, ms: 1000 }
    if (type === 'vibrate') return { type, pattern: 'SHORT' }
    if (type === 'page') return { type, op: 'next', index: 0 }
    if (type === 'state') return { type, op: 'next', index: 0, target: '' }
    return { type, ms: 100 }
}

function actionRow(a, list, i, store = null) {
    // Most rows edit the selected control; a wedge's rows save through its own store
    const commit = store ? ((rebuild = false) => store(rebuild)) : save
    const set = (k, cast = v => v, rebuild = false) => e => { a[k] = cast(e.target.value); commit(rebuild) }
    const remove = h('button', { class: 'x danger', title: 'Remove', onclick: () => { list.splice(i, 1); commit(true) } }, '✕')
    const typeLabel = h('strong', { style: 'font-size:12px;width:92px' }, ACTION_TYPES[a.type])
    if (a.type === 'key') {
        const input = h('input', { type: 'text', value: a.keys, placeholder: 'e.g. ctrl+shift+g', oninput: set('keys') })
        const rec = h('button', { onclick: () => recordKeys(input, rec, v => { a.keys = v; commit() }) }, 'Record')
        return h('div', { class: 'action' }, typeLabel, input, rec,
            h('select', { onchange: set('mode', String, true) }, ['tap', 'down', 'up'].map(m => h('option', { value: m, selected: a.mode === m }, { tap: 'Tap', down: 'Key down', up: 'Key up' }[m]))),
            a.mode === 'tap' && h('span', { class: 'hint' }, 'hold'), a.mode === 'tap' && h('input', { type: 'number', min: 0, value: a.hold ?? 60, oninput: set('hold', Number) }), a.mode === 'tap' && h('span', { class: 'hint' }, 'ms'),
            remove)
    }
    if (a.type === 'elite') {
        const chosen = elite.actions[a.action]
        const toggleNote = chosen?.toggle ? ` · toggle (${chosen.toggle.states.join(' / ')})` : ''
        const status = !a.action ? 'Pick a game action' : !chosen ? 'Not in your current bindings' : chosen.combo ? `Sends ${chosen.label}` : chosen.label ? `Bound to ${chosen.label}, which can't be sent` : 'No keyboard key bound in the game'
        const pick = id => { a.action = id; makeToggleStates(a); commit(true) }
        const select = h('select', { class: 'elite', onchange: e => e.target.value && pick(e.target.value) })
        const search = h('input', {
            type: 'text', class: 'elite-search', placeholder: 'Search actions…',
            oninput: () => fillEliteOptions(select, search.value, a.action),
            // Enter picks the first match
            onkeydown: e => { if (e.key === 'Enter') { const first = matchElite(search.value)[0]; if (first) pick(first.id) } },
        })
        fillEliteOptions(select, '', a.action)
        return h('div', { class: 'action' }, typeLabel, search, select,
            h('select', { onchange: set('mode', String, true) }, ['tap', 'down', 'up'].map(m => h('option', { value: m, selected: a.mode === m }, { tap: 'Tap', down: 'Key down', up: 'Key up' }[m]))),
            a.mode === 'tap' && h('span', { class: 'hint' }, 'hold'), a.mode === 'tap' && h('input', { type: 'number', min: 0, value: a.hold ?? 60, oninput: set('hold', Number) }), a.mode === 'tap' && h('span', { class: 'hint' }, 'ms'),
            remove,
            h('div', { class: `hint ${chosen?.combo ? '' : 'warn'}`, style: 'width:100%' }, `${status}${toggleNote} · bindings: ${elite.source}`))
    }
    if (a.type === 'command') return h('div', { class: 'action' }, typeLabel, h('input', { type: 'text', value: a.command, placeholder: 'shell command', oninput: set('command') }), remove)
    if (a.type === 'delay') return h('div', { class: 'action' }, typeLabel,
        h('input', { type: 'number', min: 0, step: 0.1, value: (Number(a.ms) || 0) / 1000, oninput: e => { a.ms = Math.round(Number(e.target.value) * 1000); commit() } }), h('span', { class: 'hint' }, 'seconds'), remove)
    if (a.type === 'vibrate') return h('div', { class: 'action' }, typeLabel,
        h('select', { onchange: set('pattern', String) }, HAPTICS.map(v => h('option', { value: v, selected: a.pattern === v }, v.toLowerCase().replace(/_/g, ' ')))),
        h('span', { class: 'hint' }, 'Loupedeck and Razer decks buzz; phones and tablets buzz in the browser. Stream Decks have no motor and ignore it.'), remove)
    if (a.type === 'stop') return h('div', { class: 'action' }, typeLabel, h('span', { class: 'hint' }, 'Skip all the actions after this one'), remove)
    if (a.type === 'brightness') {
        // Reads as "Brighter by 10 % on <device>" or "Set to 50 % on all devices"
        const dev = a.device === '*' || a.device === 'kbd' ? a.device : a.device && a.device !== currentDevice ? a.device : ''
        return h('div', { class: 'action' }, typeLabel,
            h('select', { onchange: set('op', String, true) }, [['up', 'Brighter by'], ['down', 'Dimmer by'], ['set', 'Set to']].map(([v, t]) => h('option', { value: v, selected: a.op === v }, t))),
            h('input', { type: 'number', min: a.op === 'set' ? 0 : 1, max: 100, step: 5, value: a.value ?? 10, style: 'width:64px', oninput: set('value', Number) }),
            h('span', { class: 'hint' }, '% on'),
            h('select', { onchange: e => { a.device = e.target.value; commit(true) } },
                h('option', { value: '', selected: !dev }, `this device (${deviceNames[currentDevice]})`),
                Object.entries(allPages).filter(([id]) => id !== currentDevice).map(([id, d]) => h('option', { value: id, selected: dev === id }, d.name)),
                (backlightAvailable || dev === 'kbd') && h('option', { value: 'kbd', selected: dev === 'kbd' }, 'Galleon keyboard backlight'),
                h('option', { value: '*', selected: dev === '*' }, backlightAvailable ? 'all devices and the keyboard' : 'all devices')),
            remove)
    }
    if (a.type === 'app') {
        // Which device's screens: this one (default) or another
        const dev = a.device && a.device !== currentDevice ? a.device : ''
        const info = allPages[dev || currentDevice] ?? { surfaces: [], apps: [] }
        if (!info.surfaces.some(s => s.id === a.surface)) a.surface = info.surfaces[0]?.id ?? ''
        return h('div', { class: 'action' }, typeLabel,
            h('select', { onchange: e => { a.device = e.target.value; a.surface = ''; commit(true) } },
                h('option', { value: '', selected: !dev }, `this device (${deviceNames[currentDevice]})`),
                Object.entries(allPages).filter(([id, d]) => id !== currentDevice && d.surfaces.length).map(([id, d]) => h('option', { value: id, selected: dev === id }, d.name))),
            info.surfaces.length ? h('select', { onchange: set('surface') }, info.surfaces.map(s => h('option', { value: s.id, selected: a.surface === s.id }, s.label))) : h('span', { class: 'hint' }, 'no app screens'),
            h('span', { class: 'hint' }, '→'),
            h('select', { onchange: set('app') }, [['next', 'Next app'], ...info.apps.map(x => [x.id, x.title]), ['', 'None (back to normal)']].map(([v, t]) => h('option', { value: v, selected: (a.app ?? '') === v }, t))),
            remove)
    }
    if (a.type === 'ifvalue') {
        const textual = Boolean(mods.values.find(v => v.id === a.what)?.text)
        const ops = textual ? [['=', 'is'], ['!=', 'is not'], ['contains', 'contains']] : [['<', '<'], ['<=', '≤'], ['>', '>'], ['>=', '≥'], ['=', '='], ['!=', '≠']]
        const nested = (a.actions ??= [])
        return h('div', { class: 'action if-block' }, h('strong', { style: 'font-size:12px;width:92px' }, 'If'),
            h('select', { onchange: e => { a.what = e.target.value; if (mods.values.find(v => v.id === a.what)?.text) { a.op = '='; a.value = '' } commit(true) } },
                Object.entries(Object.groupBy(forGame(mods.values), v => v.group)).map(([g, list]) => h('optgroup', { label: g }, list.map(v => h('option', { value: v.id, selected: a.what === v.id }, v.label)))),
                !forGame(mods.values).some(v => v.id === a.what) && h('option', { value: a.what, selected: true }, mods.values.find(v => v.id === a.what)?.label ?? `${a.what} (its game module is off)`)),
            h('select', { onchange: set('op') }, ops.map(([v, t]) => h('option', { value: v, selected: a.op === v }, t))),
            h('input', { type: textual ? 'text' : 'number', value: a.value ?? '', style: textual ? '' : 'width:90px', placeholder: textual ? (a.what === 'legal' ? 'Clean, Wanted…' : 'name') : '', oninput: e => { a.value = textual ? e.target.value : Number(e.target.value); commit() } }),
            remove,
            h('div', { class: 'nested' },
                nested.length ? nested.map((x, k) => actionRow(x, nested, k)) : h('div', { class: 'empty' }, 'then do nothing'),
                h('select', { onchange: e => { if (e.target.value) { nested.push(newAction(e.target.value)); commit(true) } } },
                    h('option', { value: '' }, '+ Then…'), Object.entries(gameActions()).map(([v, n]) => h('option', { value: v }, n)))))
    }
    if (a.type === 'if') {
        const b = BINDING_BY_ID[a.state]
        const stateSel = h('select', { onchange: e => { a.state = e.target.value; a.value = Math.min(Number(a.value) || 0, 1); commit(true) } },
            Object.entries(Object.groupBy(forGame(BINDINGS), x => x.group)).map(([g, list]) => h('optgroup', { label: g },
                list.map(x => h('option', { value: x.id, selected: a.state === x.id }, x.label)))))
        const valueSel = h('select', { onchange: set('value', Number) }, (b?.states ?? ['Off', 'On']).map((n, k) => h('option', { value: k, selected: Number(a.value) === k }, n)))
        const nested = (a.actions ??= [])
        return h('div', { class: 'action if-block' }, h('strong', { style: 'font-size:12px;width:92px' }, 'If'), stateSel, h('span', { class: 'hint' }, 'is'), valueSel, remove,
            h('div', { class: 'nested' },
                nested.length ? nested.map((x, k) => actionRow(x, nested, k)) : h('div', { class: 'empty' }, 'then do nothing'),
                h('select', { onchange: e => { if (e.target.value) { nested.push(newAction(e.target.value)); commit(true) } } },
                    h('option', { value: '' }, '+ Then…'), Object.entries(gameActions()).map(([v, n]) => h('option', { value: v }, n)))))
    }
    if (a.type === 'page') {
        // Which device's pages: this one (default) or another connected device
        const dev = a.device && a.device !== currentDevice ? a.device : ''
        const pages = dev ? (allPages[dev]?.pages ?? []) : profile.pages.map(p => ({ id: p.id, name: p.name }))
        if (a.op === 'set' && !pages.some(p => p.id === a.pageId)) a.pageId = pages[Math.min(Number(a.index) || 0, pages.length - 1)]?.id
        const deviceSel = h('select', { onchange: e => { a.device = e.target.value; delete a.pageId; commit(true) } },
            h('option', { value: '', selected: !dev }, `this device (${deviceNames[currentDevice]})`),
            Object.entries(allPages).filter(([id]) => id !== currentDevice).map(([id, d]) => h('option', { value: id, selected: dev === id }, d.name)))
        // Reads as "Go to <device>'s <page>" or "Next page on <device>"
        return h('div', { class: 'action' }, typeLabel,
            h('select', { onchange: set('op', String, true) }, [['next', 'Next page'], ['prev', 'Previous page'], ['set', 'Go to']].map(([v, t]) => h('option', { value: v, selected: a.op === v }, t))),
            a.op !== 'set' && h('span', { class: 'hint' }, 'on'),
            deviceSel,
            a.op === 'set' && h('span', { class: 'hint' }, "'s"),
            a.op === 'set' && h('select', { onchange: e => { a.pageId = e.target.value; commit() } }, pages.map(pg => h('option', { value: pg.id, selected: a.pageId === pg.id }, pg.name))),
            remove)
    }
    if (a.type === 'state') {
        if (selected === RULES && !a.target) a.target = 'key0'
        const target = byId[a.target || selected]
        const n = data(target.id).states.length
        return h('div', { class: 'action' }, typeLabel,
            h('select', { onchange: set('op', String, true) }, [['next', 'Next'], ['prev', 'Previous'], ['set', 'Set to']].map(([v, t]) => h('option', { value: v, selected: a.op === v }, t))),
            a.op === 'set' && h('select', { onchange: set('index', Number) }, Array.from({ length: n }, (_, k) => h('option', { value: k, selected: Number(a.index) === k }, data(target.id).states[k].name || `State ${k + 1}`))),
            h('span', { class: 'hint' }, 'on'),
            h('select', { onchange: set('target', String, true) }, selected !== RULES && h('option', { value: '' }, 'this control'), controls.filter(o => o.id !== selected).map(o => h('option', { value: o.id, selected: a.target === o.id }, `${o.label}${isPaged(o.id) ? ` (${profile.pages[profile.page].name})` : ''}`))),
            remove)
    }
    return h('div', { class: 'action' }, typeLabel, remove)
}

// ---------- key recorder ----------

const MODIFIERS = { ControlLeft: 'ctrl', ControlRight: 'rctrl', ShiftLeft: 'shift', ShiftRight: 'rshift', AltLeft: 'alt', AltRight: 'ralt', MetaLeft: 'super', MetaRight: 'super' }
const CODE_NAMES = {
    Space: 'space', Enter: 'enter', Escape: 'esc', Tab: 'tab', Backspace: 'backspace', Delete: 'delete', Insert: 'insert', Home: 'home', End: 'end',
    PageUp: 'pageup', PageDown: 'pagedown', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Minus: 'minus', Equal: 'equal',
    BracketLeft: 'leftbrace', BracketRight: 'rightbrace', Backslash: 'backslash', Semicolon: 'semicolon', Quote: 'apostrophe', Backquote: 'grave',
    Comma: 'comma', Period: 'dot', Slash: 'slash', CapsLock: 'capslock', NumpadEnter: 'kpenter', NumpadAdd: 'kpplus', NumpadSubtract: 'kpminus',
    NumpadMultiply: 'kpasterisk', NumpadDivide: 'kpslash', NumpadDecimal: 'kpdot', PrintScreen: 'printscreen', Pause: 'pause', ScrollLock: 'scrolllock', NumLock: 'numlock',
}
function codeName(code) {
    if (CODE_NAMES[code]) return CODE_NAMES[code]
    let m
    if ((m = code.match(/^Key([A-Z])$/))) return m[1].toLowerCase()
    if ((m = code.match(/^Digit(\d)$/))) return m[1]
    if ((m = code.match(/^Numpad(\d)$/))) return `kp${m[1]}`
    if ((m = code.match(/^F(\d+)$/))) return `f${m[1]}`
    return null
}

let stopRecording = null
function recordKeys(input, button, done) {
    stopRecording?.()
    const mods = []
    button.classList.add('recording')
    button.textContent = 'Press keys…'
    const finish = value => {
        window.removeEventListener('keydown', onDown, true)
        window.removeEventListener('keyup', onUp, true)
        button.classList.remove('recording')
        button.textContent = 'Record'
        stopRecording = null
        if (value) { input.value = value; done(value) }
    }
    const onDown = e => {
        e.preventDefault(); e.stopPropagation()
        if (MODIFIERS[e.code]) { if (!mods.includes(MODIFIERS[e.code])) mods.push(MODIFIERS[e.code]); return }
        const name = codeName(e.code)
        if (name) finish([...mods, name].join('+'))
    }
    // A lone modifier (e.g. just Shift) is recorded when released
    const onUp = e => { if (MODIFIERS[e.code] && mods.length) finish(mods.join('+')) }
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    stopRecording = () => finish(null)
}

// ---------- status & log ----------

function showStatus(s) {
    const dev = document.getElementById('device-status'), kb = document.getElementById('keyboard-status')
    dev.textContent = `Device: ${s.connection}${s.standIn ? ' (on screen)' : ''}`
    dev.title = s.connection
    dev.className = `pill ${s.connection === 'connected' ? 'ok' : 'bad'}`
    kb.textContent = `Keyboard: ${s.keyboard}`
    kb.title = s.keyboard
    kb.className = `pill ${s.keyboard === 'ready' ? 'ok' : 'bad'}`
}

function log(message) {
    const el = document.getElementById('log')
    el.append(h('div', {}, `${new Date().toLocaleTimeString()}  ${message}`))
    while (el.childElementCount > 200) el.firstChild.remove()
    el.scrollTop = el.scrollHeight
}

// ---------- devices & startup ----------

let allPages = {}
const refreshAllPages = async () => { allPages = await api.allPages() }
let currentDevice = null, currentModel = 'ct'
let deviceList = [] // [{ id, name, model, virtual, status }]
const deviceStatus = {}
const standIns = {} // unplugged units shown as on-screen windows for now, by id
let deviceNames = {}
const mine = d => d.device === currentDevice || d.device === '*'
// Worked out when asked, not when this file loads: the decks arrive from the
// main process (it reads the mods directory, the renderer can't), so at import
// time there are none to name yet.
const modelNames = () => Object.fromEntries([...Object.keys(MODEL_INFO), ...SD_MODEL_IDS].map(id => [id, modelInfo(id).name]))

function setDeviceList(list) {
    deviceList = list
    deviceNames = Object.fromEntries(list.map(d => [d.id, d.name]))
    for (const d of list) { deviceStatus[d.id] = d.status; standIns[d.id] = d.standIn }
}

// A small menu under an element; items are [label, fn] (falsy items skipped)
// A menu under an element, or at a point ({ x, y }, for right-clicks)
function popup(anchor, items) {
    document.querySelector('.menu')?.remove()
    const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y - 4 }
    const menu = h('div', { class: 'menu', style: `left:${r.left}px;top:${r.bottom + 4}px` },
        items.filter(Boolean).map(([label, fn]) => h('button', { onclick: () => { menu.remove(); fn() } }, label)))
    document.body.append(menu)
    setTimeout(() => window.addEventListener('mousedown', function off(e) { if (!menu.contains(e.target)) { menu.remove(); window.removeEventListener('mousedown', off) } }), 0)
}

function renameDeviceTab(tab, d) {
    const input = h('input', { type: 'text', value: d.name, class: 'tab-edit' })
    let done = false
    const finish = save => { if (done) return; done = true; if (save && input.value.trim()) api.renameDevice(d.id, input.value); else renderDeviceTabs() }
    input.addEventListener('keydown', e => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false) })
    input.addEventListener('blur', () => finish(true))
    tab.replaceWith(input)
    input.focus()
    input.select()
}

function renderDeviceTabs() {
    const bar = document.getElementById('devices')
    const tabs = deviceList.map(d => {
        const connected = deviceStatus[d.id] === 'connected'
        const tab = h('button', { class: `devtab${d.id === currentDevice ? ' active' : ''}${d.virtual ? ' virtual' : ''}`, title: `${d.name}: ${deviceStatus[d.id] ?? '…'} · double-click to rename · right-click for more`, onclick: () => d.id !== currentDevice && loadDevice(d.id) },
            h('span', { class: `dot${connected ? ' on' : ''}` }), d.name)
        tab.addEventListener('dblclick', () => renameDeviceTab(tab, d))
        tab.addEventListener('contextmenu', e => {
            e.preventDefault()
            const away = () => { if (d.id === currentDevice) loadDevice(deviceList.find(x => x.id !== d.id).id) }
            // Defer past the right-click so no native menu or grab is still active
            setTimeout(() => popup({ x: e.clientX, y: e.clientY }, [
                ['Rename', () => renameDeviceTab(tab, d)],
                connected && ['Play boot animation', () => api.bootDevice(d.id)],
                ['Duplicate into a virtual device', async () => { const id = await api.duplicateDevice(d.id); if (id) loadDevice(id) }],
                d.web && ['Grid size…', async () => {
                    const info = await api.webInfo(d.id)
                    const size = await askGrid({ cols: info?.cols ?? 4, rows: info?.rows ?? 6, max: { cols: 20, rows: 20 }, note: info?.screen ? `Its screen is ${Math.round(info.screen.w)} × ${Math.round(info.screen.h)} points. Keys stay square and as big as fit.` : 'Keys stay square and as big as fit.' })
                    if (size) { await api.webGrid(d.id, ...size); if (d.id === currentDevice) loadDevice(d.id) }
                }],
                d.web && ['Button size…', async () => {
                    const info = await api.webInfo(d.id)
                    if (!info?.screen) return log(`${d.name}: open its page once first, so its screen size is known`)
                    const size = await askButtonSize(info)
                    if (size) { await api.webGrid(d.id, ...size); if (d.id === currentDevice) loadDevice(d.id) }
                }],
                d.web && connected && ['Set up buttons…', () => calibrateWeb(d)],
                // (set aside for now: shown only when TILT_SELECT is on in main.js)
                d.web && tiltOn && ['Upside down means…', async () => {
                    const info = await api.webInfo(d.id)
                    const pick = async mode => { await api.webFlip(d.id, mode); log(`${d.name}: upside down now means ${mode === 'tilt' ? 'tilted to switch (picture turned back to read right)' : 'turned round'}`) }
                    popup({ x: e.clientX, y: e.clientY }, [
                        [`${info?.flipMode !== 'tilt' ? '● ' : ''}Turned round: the whole device was turned`, () => pick('turn')],
                        [`${info?.flipMode === 'tilt' ? '● ' : ''}Tilted to switch: lift the bottom edge for its upside-down pages; the picture stays readable`, () => pick('tilt')],
                    ])
                }],
                d.virtual && !d.web && [connected ? 'Show window' : 'Open window', () => api.openWindow(d.id)],
                // Not plugged in: stand in as an on-screen device until it is
                !d.virtual && !d.web && standIns[d.id] && ['Show on-screen window', () => api.standIn(d.id)],
                !d.virtual && !d.web && !connected && ['Show on screen for now', () => api.standIn(d.id)],
                !d.virtual && !d.web && [`${d.standInWhenUnplugged ? '✓ ' : ''}Show on screen when unplugged`, async () => {
                    await api.standInWhenUnplugged(d.id, !d.standInWhenUnplugged)
                    log(`${d.name}: ${d.standInWhenUnplugged ? 'no longer shown on screen when unplugged' : 'shown on screen whenever it\'s unplugged'}`)
                }],
                d.virtual && deviceList.length > 1 && ['Delete', async () => {
                    if (await ask(`Delete "${d.name}"? Its window closes and it leaves the app. Its profile is set aside (renamed .deleted), not erased.`, 'Delete')) {
                        await api.deleteDevice(d.id)
                        away()
                    }
                }],
                !d.virtual && !connected && deviceList.length > 1 && ['Forget this device', async () => {
                    if (await ask(`Forget "${d.name}"? It disappears from the app until it's plugged in again; its profile file is kept.`, 'Forget')) {
                        await api.forgetDevice(d.id)
                        away()
                    }
                }],
            ]), 0)
        })
        return tab
    })
    const add = h('button', { class: 'devtab add', title: 'Add an on-screen device for testing' }, '+ Virtual')
    add.addEventListener('click', () => popup(add, [
        ...Object.entries(modelNames()).map(([model, name]) => [`Virtual ${name}`, async () => {
            const id = await api.addVirtual(model)
            if (id) loadDevice(id)
        }]),
        ['Browse all decks…', () => showGallery()],
        webDevicesOn && ['Phone or tablet…', () => pairPhone()],
        ['Virtual button grid…', async () => {
            const size = await askGrid()
            if (!size) return
            const id = await api.addVirtual({ grid: size })
            if (id) loadDevice(id)
        }],
    ]))
    bar.replaceChildren(...tabs, add)
}

// A still picture of a model, drawn the way the device picture is (no
// images, nothing clickable inside), scaled to fit a box
function deckPicture(model, boxW = 300, boxH = 220) {
    const L = layoutFor(model), w = L.width ?? 640
    const pic = h('div', { class: 'deck-mini', 'data-model': model, style: `width:${w}px;height:${L.height}px;zoom:${Math.min(boxW / w, boxH / L.height, 1)}` })
    if (L.screen) pic.append(h('div', { class: 'screen', style: `left:${L.screen.x}px;top:${L.screen.y}px;width:${L.screen.w}px;height:${L.screen.h}px` }))
    for (const c of controlsFor(model)) {
        const p = L.pos[c.id]
        if (!p) continue
        const el = h('div', { class: `ctl ${c.kind === 'knob' ? 'knob' : c.kind}`, style: `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px` })
        if (c.kind === 'dial') el.append(h('div', { class: 'dialscreen' }))
        if (c.kind === 'round') el.append(c.short ?? ROUND_LABELS[Number(c.id.slice(3))])
        if (c.fader) { el.classList.add('fader'); el.append(h('span', { class: 'fader-dot', style: `background:${c.color}` })) }
        if (c.kind === 'square') el.append(c.label)
        if (c.kind === 'knob' && c.short) el.append(h('span', { class: 'cap' }, c.short))
        if (c.color && !c.fader) el.style.boxShadow = `0 0 0 3px ${c.color}, 0 2px 6px #000c`
        pic.append(el)
        const st = c.kind === 'knob' && L.strips[c.id]
        if (st) pic.append(h('div', { class: 'ctl strip', style: `left:${st.x}px;top:${st.y}px;width:${st.w}px;height:${st.h}px` }))
    }
    return pic
}

// Every deck model the app supports, as still pictures in a scrolling list;
// clicking one adds it as a virtual deck and opens it
function showGallery() {
    const close = () => { overlay.remove(); window.removeEventListener('keydown', onKey) }
    const onKey = e => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    const plugged = new Set(deviceList.filter(d => !d.virtual && !d.web).map(d => d.model))
    const describe = m => {
        const ctl = controlsFor(m), n = k => ctl.filter(c => c.kind === k).length
        return [n('key') && `${n('key')} keys`, n('knob') && `${n('knob')} knobs`, n('dial') && 'dial', n('round') && `${n('round')} round buttons`, n('square') && `${n('square')} buttons`, n('lcd') && 'screen'].filter(Boolean).join(' · ')
    }
    const cards = Object.entries(modelNames()).map(([model, name]) => h('div', { class: 'deck-card', title: `Add a virtual ${name}`, onclick: async () => {
        close()
        const id = await api.addVirtual(model)
        if (id) { log(`Added Virtual ${name}`); loadDevice(id) }
    } }, h('div', { class: 'frame' }, deckPicture(model)), h('div', { class: 'name' }, name),
        h('div', { class: 'meta' }, describe(model) || '—', plugged.has(model) ? ' · you have one plugged in' : '')))
    const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close() } },
        h('div', { class: 'dialog gallery' },
            h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, `Decks (${cards.length})`), h('span', { class: 'hint' }, 'Pictures only. Click one to add it as a virtual deck.'), h('span', { style: 'flex:1' }), h('button', { onclick: close }, 'Close')),
            h('div', { class: 'gallery-body' }, cards)))
    document.body.append(overlay)
}
document.getElementById('gallery-btn').addEventListener('click', () => showGallery())

// Pair a phone or tablet: a QR code (and the address and code) for the
// device to open; the dialog closes when it pairs
async function pairPhone() {
    const p = await api.webPair()
    if (p.error) return log(p.error)
    let closed = false
    const close = () => { closed = true; overlay.remove(); api.offPaired?.() }
    const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close() } },
        h('div', { class: 'dialog pair-dialog' },
            h('p', {}, h('strong', {}, 'Pair a phone or tablet')),
            p.qr ? h('img', { src: p.qr, class: 'qr' }) : h('p', { class: 'hint' }, 'No network address found for this computer.'),
            h('p', {}, 'Scan with the camera, or open ', h('code', {}, p.urls[0]?.replace(/\?pair=.*/, '') ?? '?'), ' and type ', h('strong', { class: 'pair-code' }, p.code)),
            p.urls.length > 1 && h('p', { class: 'hint' }, `Other addresses: ${p.urls.slice(1).map(u => u.replace(/\?pair=.*/, '')).join(', ')}`),
            h('p', { class: 'hint' }, `The code works once, for ${p.minutes} minutes. The phone or tablet has to be on the same network.`),
            h('p', { class: 'hint' }, 'Full screen: on iPhone, tap Share → Add to Home Screen after pairing and open it from there. On iPad, tap the Full screen button (or add it to the Home Screen too).'),
            h('p', { class: 'hint' }, 'Tip for iPads and iPhones: open it from the Home Screen icon so it runs as a full-screen app, and set Settings → Display & Brightness → Auto-Lock to Never so it stays on.'),
            h('div', { class: 'row', style: 'justify-content:flex-end' }, h('button', { onclick: close }, 'Close'))))
    document.body.append(overlay)
    // Done when it pairs: show the new device
    pairedHook = id => { if (!closed) { close(); loadDevice(id) } }
}
let pairedHook = null
// Phones and tablets can be switched off in Settings
let webDevicesOn = false
// Tilt select can be switched off in Settings
let tiltOn = false

// Find a tablet's dead screen areas: its screen fills with cells to rub; the
// ones never touched are avoided by the keys (per orientation)
async function calibrateWeb(d) {
    const info = await api.webInfo(d.id)
    await api.webCalibrate(d.id, 'start')
    const finish = async cmd => { overlay.remove(); await api.webCalibrate(d.id, cmd) }
    const overlay = h('div', { class: 'overlay' },
        h('div', { class: 'dialog' },
            h('p', {}, h('strong', {}, `Setting up ${d.name}`)),
            h('p', {}, 'Its screen now shows the cell grid. Tap the cells you want as buttons (they number themselves in order); everything else, including any dead area, becomes screen space for an app. Then press Save, here or on the device.'),
            h('p', { class: 'hint' }, 'Kept per orientation and screen size, so turn it and set up the other way round too. Do it the way you\'ll use it (from the Home Screen, or in full screen). Put an app on the screen space under Apps.'),
            h('div', { class: 'row', style: 'justify-content:flex-end' },
                h('button', { onclick: () => finish('cancel') }, 'Cancel'),
                h('button', { class: 'primary', onclick: () => finish('done') }, 'Save'))))
    document.body.append(overlay)
}
api.on('web:calibrated', d => log(`${deviceNames[d.id] ?? 'Tablet'}: ${d.dead ? `${d.dead} dead cells saved for ${d.size}` : `no dead areas at ${d.size}`}`))
api.on('web:paired', d => pairedHook?.(d.id))
// The phone or tablet was set up again or turned: redraw its picture
api.on('web:layout', async d => {
    if (!mine(d) || !currentModel?.startsWith('web:')) return
    webConf = await api.webInfo(currentDevice)
    const ct = document.getElementById('ct')
    ct.style.height = `${lay().height}px`
    ct.style.width = `${lay().width ?? 640}px`
    buildDevice()
    renderTabs()
    fitDevice()
})

// Show one device in the editor
async function loadDevice(dev, selectId) {
    // Switching devices is leaving the panel too
    flushSaves()
    api.setDevice(dev)
    currentDevice = dev
    const init = await api.init()
    controls = init.controls ?? []
    byId = Object.fromEntries(controls.map(c => [c.id, c]))
    profile = init.profile
    previews = init.previews ?? {}
    setModules(init.modules)
    appGroups = await api.groups().catch(() => [])
    setDeviceList(init.devices ?? [])
    currentModel = init.model ?? ''
    // No device at all: every deck is switched off, or none is plugged in.
    // The editor still opens, so Settings can be reached to switch one back on.
    if (!init.device) {
        currentDevice = null
        currentSurfaces = []
        refreshHeader()
        const ct = document.getElementById('ct')
        if (ct) {
            ct.removeAttribute('style')
            ct.classList.add('empty')
            ct.replaceChildren(h('div', { class: 'no-device' },
                h('h2', {}, 'No deck switched on'),
                h('p', {}, init.devices.length
                    ? 'The decks you have are switched off in Settings → Mods. Switch one back on and restart.'
                    : 'Every deck is switched off in Settings → Mods, so none is being looked for. Switch one back on and restart, or plug a deck in once its mod is on.'),
                h('p', {}, 'Nothing is lost: each deck keeps its profile, its pages and its layout for when it comes back.')))
        }
        const dev = document.getElementById('device-status')
        if (dev) { dev.textContent = 'No deck'; dev.title = 'every deck mod is switched off'; dev.className = 'pill bad' }
        selected = SETTINGS
        renderInspector()
        return
    }
    webConf = currentModel.startsWith('web:') ? await api.webInfo(dev) : null
    dialConf = controls.some(c => c.kind === 'dial') ? await api.dialInfo() : null
    document.getElementById('ct')?.classList.remove('empty')
    bappDefs = { ...bappDefs, ...await api.buttonAppList() }
    currentSurfaces = (await api.appsInfo().catch(() => ({ surfaces: [] }))).surfaces ?? []
    refreshHeader()
    await refreshAllPages()
    recentEvents = []
    appFrames = {}
    api.refreshApps()
    selected = null
    editing = 0
    document.getElementById('ct').style.height = `${lay().height}px`
    document.getElementById('ct').style.width = `${lay().width ?? 640}px`
    document.getElementById('ct').dataset.model = currentModel
    buildDevice()
    renderTabs()
    showGame()
    showStatus(init.status)
    renderDeviceTabs()
    document.getElementById('autopages').checked = profile.autoPages !== false
    document.getElementById('bootanim').checked = profile.bootAnimation !== false
    document.getElementById('brightness').value = profile.brightness ?? 0.8
    document.getElementById('inspector').replaceChildren(h('p', { class: 'hint' }, `Click a control on the ${deviceNames[dev]} picture, or press it on the device.`))
    fitDevice()
    if (selectId) await select(selectId)
}

// ---------- dropping a button app onto the picture ----------

let draggingApp = null
// What each button app is (from main), for the inspector
let bappDefs = {}

// ---- phones and tablets: display apps on screen cells ----
// The cell under the pointer in the picture (null if none), from the picture's cell grid
function cellUnder(e) {
    const g = lay().web?.grid, ct = document.getElementById('ct')
    if (!g) return null
    const r = ct.getBoundingClientRect(), z = Number(ct.style.zoom) || 1
    const x = (e.clientX - r.left) / z - g.x0, y = (e.clientY - r.top) / z - g.y0
    const cx = Math.floor(x / g.s), cy = Math.floor(y / g.s)
    return cx >= 0 && cy >= 0 && cx < g.c && cy < g.r ? cy * g.c + cx : null
}
// The cells of a cols × rows block from a top-left cell, if all are free screen
// cells (ignore: cells that may be reused, a widget's own when moving it)
// buttons: button cells whose key no app uses count as free too (for apps that
// aren't display apps: they turn the cells they land on into buttons)
function cellBlock(topLeft, [cols, rows], ignore = [], buttons = false) {
    const g = lay().web?.grid
    if (!g || topLeft == null) return null
    const x0 = topLeft % g.c, y0 = Math.floor(topLeft / g.c)
    if (x0 + cols > g.c || y0 + rows > g.r || x0 < 0 || y0 < 0) return null
    const used = new Set((profile.pages[profile.page].buttonApps ?? []).flatMap(r => r.keys))
    const spare = buttons ? Object.entries(g.keyOfCell ?? {}).filter(([, k]) => !used.has(k)).map(([cell]) => Number(cell)) : []
    const free = new Set([...g.free, ...ignore, ...spare]), out = []
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const c = (y0 + j) * g.c + x0 + i; if (!free.has(c)) return null; out.push(c) }
    return out
}
// Outline cells in the picture (green: fits, red: doesn't)
function markCells(cells, ok = true) {
    document.querySelectorAll('#ct .cell-mark').forEach(el => el.remove())
    const g = lay().web?.grid
    if (!cells || !g) return
    for (const c of cells) document.getElementById('ct').append(h('div', { class: `cell-mark ${ok ? 'ok' : 'bad'}`, style: `left:${g.x0 + (c % g.c) * g.s}px;top:${g.y0 + Math.floor(c / g.c) * g.s}px;width:${g.s}px;height:${g.s}px` }))
}

// Move a button app by dragging any of its keys in the picture: the block
// follows the pointer (green where it fits, red where it doesn't) and drops
// on release
let movedApp = false
function dragButtonApp(e, keyId) {
    const bapp = (profile.pages[profile.page].buttonApps ?? []).find(r => r.keys.includes(keyId))
    if (!bapp || e.button !== 0) return
    // No text or image selection, and no native image drag, while moving it
    e.preventDefault()
    const grabbed = bapp.keys.indexOf(keyId)
    const gc = grabbed % bapp.cols, gr = Math.floor(grabbed / bapp.cols)
    const startX = e.clientX, startY = e.clientY
    let moving = false, target = null
    // On the screen space (a phone or tablet): move by cells
    if (bapp.cells) {
        const g = lay().web?.grid
        const move = ev => {
            if (!moving && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return
            moving = true
            movedApp = true
            const at = cellUnder(ev)
            target = null
            if (at == null || !g) return markCells(null)
            const tl = at - gc - gr * g.c
            target = (at % g.c) - gc >= 0 && cellBlock(tl, [bapp.cols, bapp.rows], bapp.cells, true)
            markCells(target || [at], Boolean(target))
        }
        const up = async () => {
            window.removeEventListener('mousemove', move)
            window.removeEventListener('mouseup', up)
            markCells(null)
            if (!moving) return
            setTimeout(() => { movedApp = false }, 50)
            if (!target || target[0] === bapp.cells[0]) return
            await api.removeButtonApp(profile.page, bapp.id)
            const err = await api.addWidget(profile.page, bapp.type, bapp.cols, bapp.rows, target)
            if (err) log(err)
        }
        window.addEventListener('mousemove', move)
        window.addEventListener('mouseup', up)
        return
    }
    const app = { type: bapp.type, min: [bapp.cols, bapp.rows], max: [bapp.cols, bapp.rows], title: bapp.title ?? bapp.type }
    const move = ev => {
        if (!moving && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return
        moving = true
        movedApp = true // the click that follows isn't a selection
        document.getSelection()?.removeAllRanges()
        const under = keyUnder(ev)
        markBlock(null)
        target = null
        if (!under) return
        // The new top-left: from the key under the pointer, back by where it was grabbed
        const topLeft = keyGrid(under)?.(-gc, -gr)?.id
        target = topLeft && blockAt(topLeft, app, [bapp.cols, bapp.rows], bapp.keys)
        if (target) markBlock(target.keys)
        else markBlock([under], false)
    }
    const up = async () => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        markBlock(null)
        if (!moving) return
        setTimeout(() => { movedApp = false }, 50)
        if (!target || target.keys[0] === bapp.keys[0]) return
        await api.removeButtonApp(profile.page, bapp.id)
        const err = await api.addButtonApp(profile.page, bapp.type, target.cols, target.rows, target.keys)
        if (err) log(err)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
}

// Resize a button app in place (same top-left key), if the buttons are there
function bappResize(bapp) {
    const cols = h('input', { type: 'number', min: 1, value: bapp.cols, style: 'width:60px' })
    const rows = h('input', { type: 'number', min: 1, value: bapp.rows, style: 'width:60px' })
    const apply = async () => {
        const list = await api.buttonAppList()
        const def = list[bapp.type] ?? { min: [1, 1], max: [20, 20], title: bapp.title }
        const want = [Math.min(def.max[0], Math.max(def.min[0], Number(cols.value) | 0)), Math.min(def.max[1], Math.max(def.min[1], Number(rows.value) | 0))]
        if (bapp.cells) {
            // Grows over buttons too (they turn into its cells on this page)
            const cells = cellBlock(bapp.cells[0], want, bapp.cells, true)
            if (!cells) return log(`No room for ${want[0]} × ${want[1]} cells there: it would run off the screen or into another app`)
            const dev = currentDevice, page = profile.page
            if (await api.webRoomFor(dev, cells.length - bapp.cells.length)) { await loadDevice(dev); await api.setPage(page) }
            await api.removeButtonApp(profile.page, bapp.id)
            const err = await api.addWidget(profile.page, bapp.type, want[0], want[1], cells)
            return err && log(err)
        }
        const b = blockAt(bapp.keys[0], { ...def, type: bapp.type }, want, bapp.keys)
        if (!b) return log(`No room for ${want[0]} × ${want[1]} buttons there`)
        await api.removeButtonApp(profile.page, bapp.id)
        const err = await api.addButtonApp(profile.page, bapp.type, b.cols, b.rows, b.keys)
        if (err) log(err)
    }
    return h('div', { class: 'row' }, h('span', {}, 'Size'), cols, h('span', { class: 'hint' }, '×'), rows, h('button', { onclick: apply }, 'Resize'))
}
// The block of keys starting at a key: as many columns and rows as fit (up to
// the app's maximum, at least its minimum), all real buttons not used by
// another button app. Keys found by where they sit in the picture, so it
// works for any device, including a tablet set up with its own cells.
// size: [cols, rows] wanted (default: the app's smallest); ignore: keys that
// may be reused (the app's own, when resizing it)
// The keys' layout around a key: at(i, j) is the key i columns right and j
// rows down from it (negative goes left/up), by position in the picture
function keyGrid(startId) {
    const L = lay(), keys = controls.filter(c => c.kind === 'key' && L.pos[c.id]).map(c => ({ id: c.id, ...L.pos[c.id] }))
    const base = keys.find(k => k.id === startId)
    if (!base) return null
    const right = keys.filter(k => Math.abs(k.y - base.y) < 2 && k.x > base.x + 1).map(k => k.x - base.x)
    const down = keys.filter(k => Math.abs(k.x - base.x) < 2 && k.y > base.y + 1).map(k => k.y - base.y)
    const left = keys.filter(k => Math.abs(k.y - base.y) < 2 && k.x < base.x - 1).map(k => base.x - k.x)
    const up = keys.filter(k => Math.abs(k.x - base.x) < 2 && k.y < base.y - 1).map(k => base.y - k.y)
    const sx = Math.min(...right, ...left, base.w), sy = Math.min(...down, ...up, base.h)
    return (i, j) => keys.find(k => Math.abs(k.x - (base.x + i * sx)) < sx / 3 && Math.abs(k.y - (base.y + j * sy)) < sy / 3)
}
function blockAt(startId, app, size = app.min, ignore = []) {
    const at = keyGrid(startId)
    if (!at) return null
    const taken = new Set((profile.pages[profile.page].buttonApps ?? []).flatMap(r => r.keys).filter(k => !ignore.includes(k)))
    const fits = (c, r) => { const ids = []; for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) { const k = at(i, j); if (!k || taken.has(k.id)) return null; ids.push(k.id) } return ids }
    const ids = fits(size[0], size[1])
    return ids ? { cols: size[0], rows: size[1], keys: ids } : null
}
function markBlock(ids, ok = true) {
    for (const el of document.querySelectorAll('#ct .ctl.key')) el.classList.toggle(ok ? 'drop-ok' : 'drop-bad', Boolean(ids?.includes(el.dataset.id)))
    if (!ids) for (const el of document.querySelectorAll('#ct .drop-ok, #ct .drop-bad')) el.classList.remove('drop-ok', 'drop-bad')
}
const keyUnder = e => document.elementFromPoint(e.clientX, e.clientY)?.closest('#ct .ctl.key')?.dataset.id
{
    const ct = document.getElementById('ct')
    ct.addEventListener('dragover', e => {
        if (!draggingApp) return
        e.preventDefault()
        e.stopPropagation()
        // A display app on a phone or tablet goes on the screen space
        if (draggingApp.display && lay().web?.grid) {
            const at = cellUnder(e)
            const b = at != null && (cellBlock(at, draggingApp.size ?? draggingApp.min, [], true) || cellBlock(at, draggingApp.min, [], true))
            markCells(b || (at != null ? [at] : null), Boolean(b))
            return
        }
        const id = keyUnder(e)
        markBlock(null)
        markCells(null)
        // On a phone or tablet's screen space: the cells it lands on become buttons
        const onCells = !id || !(blockAt(id, draggingApp, draggingApp.size ?? draggingApp.min) ?? blockAt(id, draggingApp))
        if (onCells && lay().web?.grid?.free?.length) {
            const at = cellUnder(e)
            const b = at != null && (cellBlock(at, draggingApp.size ?? draggingApp.min, [], true) || cellBlock(at, draggingApp.min, [], true))
            markCells(b || (at != null ? [at] : null), Boolean(b))
            return
        }
        if (!id) return
        const b = blockAt(id, draggingApp, draggingApp.size ?? draggingApp.min) ?? blockAt(id, draggingApp)
        if (b) markBlock(b.keys)
        else markBlock([id], false)
    })
    ct.addEventListener('drop', async e => {
        if (!draggingApp) return
        e.preventDefault()
        e.stopPropagation()
        const app = draggingApp, id = keyUnder(e)
        draggingApp = null
        markBlock(null)
        if (app.display && lay().web?.grid) {
            const at = cellUnder(e), size = app.size ?? app.min
            markCells(null)
            // Buttons it lands on become its screen space (on this page)
            const b = at != null && (cellBlock(at, size, [], true) || cellBlock(at, app.min, [], true))
            if (!b) return log(`${app.title}: needs ${size.join(' × ')} cells there that no other app uses`)
            const sz = cellBlock(at, size, [], true) ? size : app.min
            const dev = currentDevice, page = profile.page
            if (await api.webRoomFor(dev, b.length)) { await loadDevice(dev); await api.setPage(page) }
            const err = await api.addWidget(page, app.type, sz[0], sz[1], b)
            return log(err ? `${app.title}: ${err}` : `${app.title} added: ${sz.join(' × ')} cells`)
        }
        const b = id && (blockAt(id, app, app.size ?? app.min) ?? blockAt(id, app))
        markCells(null)
        if (!b && lay().web?.grid?.free?.length) {
            const at = cellUnder(e), size = app.size ?? app.min
            const cells = at != null && (cellBlock(at, size, [], true) || cellBlock(at, app.min, [], true))
            if (cells) {
                const sz = cellBlock(at, size, [], true) ? size : app.min
                const dev = currentDevice, page = profile.page
                // Keys for the new buttons; the device may have to grow to have them
                if (await api.webRoomFor(dev, cells.length)) { await loadDevice(dev); await api.setPage(page) }
                const err = await api.addWidget(page, app.type, sz[0], sz[1], cells)
                return log(err ? `${app.title}: ${err}` : `${app.title} added: ${sz.join(' × ')} buttons, on cells that are now buttons on ${pageName(page)}`)
            }
        }
        if (!b) return log(`${app.title} needs a block of ${(app.size ?? app.min).join(' × ')} free buttons (at least ${app.min[0]} × ${app.min[1]}) starting where you drop it`)
        const err = await api.addButtonApp(profile.page, app.type, b.cols, b.rows, b.keys)
        if (err) log(`${app.title}: ${err}`)
        else log(`${app.title} added: ${b.cols} × ${b.rows} buttons on ${pageName(profile.page)}`)
    })
}

// Shrink the device picture to fit the window
function fitDevice() {
    const stage = document.getElementById('stage'), ct = document.getElementById('ct')
    if (!stage || !ct) return
    // The pages moved out of the stage into their own column, so the picture
    // has the height to itself
    ct.style.zoom = Math.min(1, (stage.clientHeight - 32) / lay().height, (stage.clientWidth - 32) / (lay().width ?? 640))
}
document.getElementById('pagelist').addEventListener('contextmenu', pageListMenu)
new ResizeObserver(fitDevice).observe(document.getElementById('stage'))

document.getElementById('rules-btn').addEventListener('click', () => select(RULES))
document.getElementById('apps-btn').addEventListener('click', () => select(APPS))
document.getElementById('modules-btn').addEventListener('click', () => select(MODULES))
document.getElementById('settings-btn').addEventListener('click', () => select(SETTINGS))
document.getElementById('game-pick').addEventListener('change', e => api.setGame(e.target.value))
// The boot animation, played on the device, shown in the picture too
api.on('bootframe', d => {
    if (!mine(d)) return
    const ct = document.getElementById('ct')
    if (d.done) {
        ct.classList.remove('booting')
        document.querySelectorAll('#ct .bootstrip').forEach(el => el.remove())
        updateDevice()
        return
    }
    ct.classList.add('booting')
    if (d.id === 'left' || d.id === 'right') {
        // A whole side strip: laid over the knob labels there
        const parts = Object.entries(lay().strips).filter(([id]) => (d.id === 'left' ? /L$/ : /R$/).test(id)).map(([, r]) => r)
        if (!parts.length) return
        const x = parts[0].x, y = Math.min(...parts.map(p => p.y)), w = parts[0].w, hh = Math.max(...parts.map(p => p.y + p.h)) - y
        let el = ct.querySelector(`.bootstrip[data-side="${d.id}"]`)
        if (!el) { el = h('div', { class: 'bootstrip', 'data-side': d.id, style: `left:${x}px;top:${y}px;width:${w}px;height:${hh}px` }, h('img')); ct.append(el) }
        el.querySelector('img').src = d.image
        return
    }
    const sel = d.id === 'knob' ? '#ct [data-id="knobCT"] .dialscreen img' : `#ct [data-id="${d.id}"] img`
    const img = document.querySelector(sel)
    if (img) img.src = d.image
})
api.on('appframe', d => {
    if (!mine(d)) return
    if (d.image) appFrames[d.surface] = d.image
    else delete appFrames[d.surface]
    showAppFrames()
    const img = document.querySelector(`#inspector img[data-app="${d.surface}"]`)
    if (img && d.image) img.src = d.image
})

// ---------- profile files ----------

// Load a profile's JSON text. The file says which device it's for (profiles
// saved by this app record it); otherwise it goes to the device on screen.
async function loadProfileText(text, fileName) {
    let data
    try { data = JSON.parse(text) } catch { return log(`${fileName} isn't valid JSON`) }
    if (!data || !(data.pages || data.controls)) return log(`${fileName} isn't a Loupedeck app profile`)
    const dev = !data.model || data.model === currentModel ? currentDevice : (deviceList.find(d => d.model === data.model)?.id ?? currentDevice)
    if (!await ask(`Replace the ${deviceNames[dev]} profile with "${fileName}"? The current one is backed up first.`, 'Load')) return
    try {
        await loadDevice(await api.loadProfile(text))
    } catch (err) {
        log(`Couldn't load ${fileName}: ${err.message}`)
    }
}

document.getElementById('load-btn').addEventListener('click', async () => {
    const text = await api.pickProfile()
    if (text) await loadProfileText(text, 'the chosen file')
})
document.getElementById('save-btn').addEventListener('click', async () => {
    const file = await api.exportProfile()
    if (file) log(`Saved ${deviceNames[currentDevice]} profile to ${file}`)
})

// Drag a .json profile onto the window. Without preventDefault Electron would
// navigate to the dropped file.
let dragDepth = 0
// Only files count: dragging a button app onto the picture isn't a profile.
// (Some desktops label in-app drags as files too, so a button-app drag is
// ruled out by name.)
const fileDrag = e => !draggingApp && ![...(e.dataTransfer?.types ?? [])].includes('application/x-button-app') && [...(e.dataTransfer?.types ?? [])].includes('Files')
// Whatever the drag was, once it ends the overlay goes
const dropDone = () => { dragDepth = 0; document.body.classList.remove('dropping') }
window.addEventListener('dragend', dropDone, true)
window.addEventListener('drop', dropDone, true)
window.addEventListener('dragenter', e => { if (!fileDrag(e)) return; e.preventDefault(); if (++dragDepth === 1) document.body.classList.add('dropping') })
window.addEventListener('dragleave', e => { if (!fileDrag(e)) return; if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dropping') } })
window.addEventListener('dragover', e => { if (fileDrag(e)) e.preventDefault() })
window.addEventListener('drop', async e => {
    if (!fileDrag(e)) return
    e.preventDefault()
    dragDepth = 0
    document.body.classList.remove('dropping')
    const file = e.dataTransfer.files[0]
    if (!file) return
    if (!/\.json$/i.test(file.name)) return log(`Drop a .json profile (got ${file.name})`)
    await loadProfileText(await file.text(), file.name)
})
document.getElementById('autopages').addEventListener('change', e => { profile.autoPages = e.target.checked; api.setAutoPages(e.target.checked) })
document.getElementById('bootanim').addEventListener('change', e => { profile.bootAnimation = e.target.checked; api.setBootAnimation(e.target.checked) })
// Plays the active game's boot; Elite has one per vehicle
document.getElementById('boot-play').addEventListener('click', e => mods.active === 'elite' ? popup(e.currentTarget, [
    ['Ship (cockpit)', () => api.playBoot('ship')], ['SRV', () => api.playBoot('srv')], ['On foot', () => api.playBoot('foot')], ['Fighter', () => api.playBoot('fighter')],
]) : api.playBoot())
document.getElementById('brightness').addEventListener('input', e => { profile.brightness = Number(e.target.value); api.setBrightness(profile.brightness) })
window.addEventListener('focus', async () => { await refreshElite(); if (selected) renderInspector() })

api.on('gameevent', d => {
    if (!mine(d) || d.initial) return
    for (const id of d.ids) recentEvents.unshift({ id, time: d.time })
    recentEvents = recentEvents.slice(0, 12)
    renderFeed()
})
api.on('game', d => {
    if (!mine(d)) return
    mods.current[d.module] = d.contexts
    showGame()
    if (selected === PAGE) renderInspector()
})
// A login finished by the browser coming back (a forwarding callback page)
api.on('eve:loggedin', d => { log(`EVE: logged in ${d.character}`); if (selected === MODULES) renderInspector() })
api.on('modules', info => {
    setModules(info)
    showGame()
    renderTabs()
    if (selected === MODULES || selected === RULES) renderInspector()
})
api.on('status', d => {
    deviceStatus[d.device] = d.connection
    standIns[d.device] = d.standIn
    renderDeviceTabs()
    if (mine(d)) showStatus(d)
})
api.on('log', d => { if (mine(d)) log(d.message) })
api.on('brightness', d => { if (!mine(d)) return; profile.brightness = d.value; document.getElementById('brightness').value = d.value })
// A reload rebuilds everything, which used to put the inspector back to
// "click a control". Keep whatever was open open: a save that reloads
// shouldn't shut the panel the save came from.
api.on('reload', d => { if (mine(d)) loadDevice(currentDevice, selected ?? undefined) })
// While a device is calibrating, a banner shows the line positions
api.on('calibration', d => {
    if (!mine(d)) return
    document.getElementById('calib')?.remove()
    if (!d.active) return
    document.body.append(h('div', { id: 'calib', class: 'calib' },
        h('strong', {}, `Calibrating ${deviceNames[d.device]}`),
        h('span', {}, `Turn the left dial to move the left line (${d.left} px) and the right dial for the right line (${d.right} px) until each continues the line down its key column. Press a dial or any key to save.`),
        h('button', { class: 'primary', onclick: () => api.finishCalibration(true) }, 'Save'),
        h('button', { onclick: () => api.finishCalibration(false) }, 'Cancel')))
})
api.on('devices', list => {
    setDeviceList(list)
    if (!list.some(d => d.id === currentDevice) && list.length) return loadDevice(list[0].id)
    renderDeviceTabs()
    refreshAllPages()
})
// A device picked on the panel icon's menu
api.on('select-device', d => { if (d.device !== currentDevice && deviceList.some(x => x.id === d.device)) loadDevice(d.device) })
api.on('preview', d => {
    if (!mine(d)) return
    const { id, images } = d
    previews[id] = images
    updateDevice()
    if (id === selected) images.forEach((src, i) => {
        const t = document.querySelector(`#inspector img[data-thumb="${i}"]`)
        if (t && src) t.src = src
        const big = document.querySelector(`#inspector img[data-preview="${i}"]`)
        if (big && src) big.src = src
    })
})
api.on('pages', d => {
    refreshAllPages()
    if (!mine(d)) return
    profile.page = d.page
    profile.pages = d.pages
    Object.assign(previews, d.previews)
    // A phone or tablet's picture depends on the page's display apps
    if (currentModel?.startsWith('web:')) {
        const ct = document.getElementById('ct')
        ct.style.height = `${lay().height}px`
        ct.style.width = `${lay().width ?? 640}px`
        buildDevice()
        fitDevice()
    }
    renderTabs()
    updateDevice()
    if (selected) {
        if (isPaged(selected)) editing = data(selected).current
        renderInspector()
    }
})
api.on('current', d => {
    if (!mine(d)) return
    const { id, current, page } = d
    if (isPaged(id) && page !== profile.page) return
    data(id).current = current
    updateDevice()
    if (id === selected) { editing = current; renderInspector() }
})
api.on('input', d => {
    const { id, trigger, ignored } = d
    const follow = document.getElementById('follow').checked && trigger === 'press'
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
    // Pressing something on the other device brings that device up in the editor
    if (d.device !== currentDevice) {
        if (follow && !typing) loadDevice(d.device, id)
        return
    }
    flash(id, trigger)
    if (trigger !== 'release') log(`${byId[id].label}: ${TRIGGER_NAMES[trigger]}${ignored ? ' (ignored, once per twist)' : ''}`)
    if (follow && id !== selected && !typing) select(id)
})

await refreshElite()
backlightAvailable = await api.backlightAvailable().catch(() => false)
try { const saved = (await api.getSettings()).recentSymbols; if (Array.isArray(saved) && saved.length) recentSymbols = [...new Set([...saved, ...DEFAULT_SYMBOLS])].slice(0, RECENT_MAX) } catch {}
setDecks(await api.decks().catch(() => ({})))
setDeviceList(await api.devices())
await loadDevice(deviceList[0]?.id)
