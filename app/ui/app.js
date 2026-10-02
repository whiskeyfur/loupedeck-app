// Editor UI: draws the CT, and edits each control's states and actions.
const api = window.api

// Positions on the 640x650 device picture (traced from the real CT layout)
const KEY_W = 424 * 90 / 480, STRIP_W = 424 * 60 / 480, ROW_H = 239 / 3
const LAYOUT = {
    knobTL: { x: 28, y: 52, w: 56, h: 56 }, knobCL: { x: 28, y: 128, w: 56, h: 56 }, knobBL: { x: 28, y: 204, w: 56, h: 56 },
    knobTR: { x: 556, y: 52, w: 56, h: 56 }, knobCR: { x: 556, y: 128, w: 56, h: 56 }, knobBR: { x: 556, y: 204, w: 56, h: 56 },
    knobCT: { x: 212, y: 392, w: 216, h: 216 },
}
for (let i = 0; i < 12; i++) LAYOUT[`key${i}`] = { x: 108 + STRIP_W + (i % 4) * KEY_W, y: 36 + Math.floor(i / 4) * ROW_H, w: KEY_W, h: ROW_H }
for (let i = 0; i < 8; i++) LAYOUT[`btn${i}`] = { x: 46 + i * 72, y: 300, w: 42, h: 42 }
const SQUARES = { home: [0, 0], enter: [1, 0], undo: [0, 1], save: [1, 1], keyboard: [0, 2], fnL: [1, 2], a: [0, 0], b: [1, 0], c: [0, 1], d: [1, 1], fnR: [0, 2], e: [1, 2] }
for (const [id, [col, row]] of Object.entries(SQUARES)) {
    const left = ['home', 'enter', 'undo', 'save', 'keyboard', 'fnL'].includes(id)
    LAYOUT[id] = { x: (left ? 30 : 470) + col * 74, y: 392 + row * 76, w: 66, h: 66 }
}
const STRIP_SLOTS = { knobTL: [0, 0], knobCL: [0, 1], knobBL: [0, 2], knobTR: [1, 0], knobCR: [1, 1], knobBR: [1, 2] }
const ROUND_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8']

const TRIGGER_NAMES = { press: 'Press', release: 'Release', cw: 'Turn right', ccw: 'Turn left' }
const ACTION_TYPES = { elite: 'Elite Dangerous', key: 'Send keys', command: 'Run command', state: 'Change state', delay: 'Wait' }

let controls = [], byId = {}, profile, previews = {}
let selected = null, editing = 0
let elite = { source: '', actions: {} }
const knobRotation = {}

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

function buildDevice() {
    const ct = document.getElementById('ct')
    ct.innerHTML = ''
    ct.append(h('div', { class: 'screen' }))
    for (const c of controls) {
        const p = LAYOUT[c.id]
        const el = h('div', { class: `ctl ${c.kind === 'knob' ? 'knob' : c.kind}`, 'data-id': c.id, title: c.label, style: `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px`, onclick: () => select(c.id) })
        if (c.kind === 'key') el.append(h('img'))
        if (c.kind === 'dial') el.append(h('div', { class: 'dialscreen' }, h('img')))
        if (c.kind === 'round') el.append(ROUND_LABELS[Number(c.id.slice(3))])
        if (c.kind === 'square') el.append(c.label)
        ct.append(el)
        if (c.kind === 'knob') {
            const [side, row] = STRIP_SLOTS[c.id]
            ct.append(h('div', { class: 'ctl strip', 'data-id': c.id, 'data-strip': '1', title: `${c.label} label`, style: `left:${side ? 108 + STRIP_W + 4 * KEY_W : 108}px;top:${36 + row * ROW_H}px;width:${STRIP_W}px;height:${ROW_H}px`, onclick: () => select(c.id) }, h('img')))
        }
    }
    updateDevice()
}

function updateDevice() {
    for (const c of controls) {
        const ctl = profile.controls[c.id]
        for (const el of document.querySelectorAll(`#ct [data-id="${c.id}"]`)) {
            el.classList.toggle('selected', selected === c.id && !el.dataset.strip)
            const img = el.querySelector('img')
            if (img) img.src = previews[c.id]?.[ctl.current] ?? ''
            if (c.led) {
                const led = ctl.states[ctl.current]?.led || '#000000'
                const off = led.toLowerCase() === '#000000'
                el.style.borderColor = off ? '#2e343a' : led
                el.style.boxShadow = off ? '' : `0 0 12px ${led}`
            }
            el.querySelector('.badge')?.remove()
            if (ctl.states.length > 1 && !el.dataset.strip) el.append(h('span', { class: 'badge' }, `${ctl.current + 1}/${ctl.states.length}`))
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

// ---------- inspector ----------

async function refreshElite() {
    elite = await api.eliteBindings()
}

async function select(id) {
    await refreshElite()
    selected = id
    editing = profile.controls[id].current
    renderInspector()
    updateDevice()
}

const saveTimers = {}
function save(rebuild = false) {
    const id = selected
    clearTimeout(saveTimers[id])
    saveTimers[id] = setTimeout(() => api.updateControl(id, profile.controls[id]), 150)
    if (rebuild) renderInspector()
}

function renderInspector() {
    const box = document.getElementById('inspector')
    box.innerHTML = ''
    if (!selected) return
    const c = byId[selected], ctl = profile.controls[selected]
    editing = Math.min(editing, ctl.states.length - 1)
    const st = ctl.states[editing]
    const kindText = { key: 'Touch key · 90×90 image', knob: 'Knob · label shown on the side strip', dial: 'Big dial · round 240×240 screen', round: 'Round button · color LED', square: 'Square button' }[c.kind]
    box.append(h('h2', {}, c.label), h('div', { class: 'sub' }, kindText))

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
    if (ctl.states.length > 1) box.append(h('p', { class: 'hint' }, 'Each state has its own look and actions. Use a "Change state" action to switch between them.'))

    // State look
    const field = (label, input) => h('div', { class: 'row' }, h('label', {}, label), input)
    const bind = (key, el, cast = v => v) => { el.addEventListener('input', () => { st[key] = cast(el.value); save() }); return el }
    box.append(h('h3', {}, 'Look'))
    box.append(field('Name', bind('name', h('input', { type: 'text', value: st.name || '' }))))
    if (c.display) {
        box.append(field('Text', bind('text', h('textarea', { rows: 2 }, st.text || ''))))
        box.append(h('div', { class: 'row' },
            h('label', {}, 'Text'), bind('fontSize', h('input', { type: 'number', min: 6, max: 120, value: st.fontSize || 20 }), Number), 'px',
            bind('fg', h('input', { type: 'color', value: st.fg || '#ffffff' })),
            h('span', { class: 'hint' }, 'Background'), bind('bg', h('input', { type: 'color', value: st.bg || '#000000' })),
        ))
        box.append(h('div', { class: 'row' }, h('label', {}, 'Image'),
            h('button', { onclick: async () => { const img = await api.pickImage(); if (img) { st.image = img; save(true) } } }, st.image ? 'Replace…' : 'Choose…'),
            st.image && h('button', { onclick: () => { st.image = null; save(true) } }, 'Clear'),
            st.image && bind('fit', h('select', {}, h('option', { value: 'contain', selected: st.fit !== 'cover' }, 'Fit inside'), h('option', { value: 'cover', selected: st.fit === 'cover' }, 'Fill'))),
        ))
    }
    if (c.led) box.append(field('LED color', bind('led', h('input', { type: 'color', value: st.led || '#000000' }))))

    // Actions
    box.append(h('h3', {}, 'Actions', h('span', { class: 'hint', style: 'text-transform:none;letter-spacing:0' }, ctl.states.length > 1 ? `for "${st.name}"` : '')))
    st.actions ??= {}
    for (const trig of c.triggers) {
        const list = (st.actions[trig] ??= [])
        box.append(h('div', { class: 'trigger' },
            h('div', { class: 'head' }, TRIGGER_NAMES[trig], h('span', { class: 'spacer' }),
                h('select', { onchange: e => { if (e.target.value) { list.push(newAction(e.target.value)); save(true) } } },
                    h('option', { value: '' }, '+ Add action'), Object.entries(ACTION_TYPES).map(([v, n]) => h('option', { value: v }, n))),
                h('button', { title: 'Run these actions now', onclick: () => api.test(selected, trig) }, 'Test')),
            list.length ? list.map((a, i) => actionRow(a, list, i)) : h('div', { class: 'empty' }, 'Nothing happens'),
        ))
    }
    if (c.triggers.includes('release')) box.append(h('p', { class: 'hint' }, 'To hold a game key while the control is held: set Press to "Key down" and Release to "Key up" (Send keys or Elite Dangerous).'))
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
    const act = elite.actions[a.action]
    const ctl = profile.controls[selected]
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

function newAction(type) {
    if (type === 'elite') return { type, action: '', mode: 'tap', hold: 60 }
    if (type === 'key') return { type, keys: '', mode: 'tap', hold: 60 }
    if (type === 'command') return { type, command: '' }
    if (type === 'state') return { type, op: 'next', index: 0, target: '' }
    return { type, ms: 100 }
}

function actionRow(a, list, i) {
    const set = (k, cast = v => v, rebuild = false) => e => { a[k] = cast(e.target.value); save(rebuild) }
    const remove = h('button', { class: 'x danger', title: 'Remove', onclick: () => { list.splice(i, 1); save(true) } }, '✕')
    const typeLabel = h('strong', { style: 'font-size:12px;width:92px' }, ACTION_TYPES[a.type])
    if (a.type === 'key') {
        const input = h('input', { type: 'text', value: a.keys, placeholder: 'e.g. ctrl+shift+g', oninput: set('keys') })
        const rec = h('button', { onclick: () => recordKeys(input, rec, v => { a.keys = v; save() }) }, 'Record')
        return h('div', { class: 'action' }, typeLabel, input, rec,
            h('select', { onchange: set('mode', String, true) }, ['tap', 'down', 'up'].map(m => h('option', { value: m, selected: a.mode === m }, { tap: 'Tap', down: 'Key down', up: 'Key up' }[m]))),
            a.mode === 'tap' && h('span', { class: 'hint' }, 'hold'), a.mode === 'tap' && h('input', { type: 'number', min: 0, value: a.hold ?? 60, oninput: set('hold', Number) }), a.mode === 'tap' && h('span', { class: 'hint' }, 'ms'),
            remove)
    }
    if (a.type === 'elite') {
        const chosen = elite.actions[a.action]
        const toggleNote = chosen?.toggle ? ` · toggle (${chosen.toggle.states.join(' / ')})` : ''
        const status = !a.action ? 'Pick a game action' : !chosen ? 'Not in your current bindings' : chosen.combo ? `Sends ${chosen.label}` : chosen.label ? `Bound to ${chosen.label}, which can't be sent` : 'No keyboard key bound in the game'
        const pick = id => { a.action = id; makeToggleStates(a); save(true) }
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
    if (a.type === 'delay') return h('div', { class: 'action' }, typeLabel, h('input', { type: 'number', min: 0, value: a.ms, oninput: set('ms', Number) }), h('span', { class: 'hint' }, 'ms'), remove)
    if (a.type === 'state') {
        const target = byId[a.target || selected]
        const n = profile.controls[target.id].states.length
        return h('div', { class: 'action' }, typeLabel,
            h('select', { onchange: set('op', String, true) }, [['next', 'Next'], ['prev', 'Previous'], ['set', 'Set to']].map(([v, t]) => h('option', { value: v, selected: a.op === v }, t))),
            a.op === 'set' && h('select', { onchange: set('index', Number) }, Array.from({ length: n }, (_, k) => h('option', { value: k, selected: Number(a.index) === k }, profile.controls[target.id].states[k].name || `State ${k + 1}`))),
            h('span', { class: 'hint' }, 'on'),
            h('select', { onchange: set('target', String, true) }, h('option', { value: '' }, 'this control'), controls.filter(o => o.id !== selected).map(o => h('option', { value: o.id, selected: a.target === o.id }, o.label))),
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
    dev.textContent = `Device: ${s.device}`
    dev.title = s.device
    dev.className = `pill ${s.device === 'connected' ? 'ok' : 'bad'}`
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

// ---------- startup ----------

const init = await api.init()
controls = init.controls
byId = Object.fromEntries(controls.map(c => [c.id, c]))
profile = init.profile
previews = init.previews
buildDevice()
showStatus(init.status)
await refreshElite()
window.addEventListener('focus', async () => { await refreshElite(); if (selected) renderInspector() })

const brightness = document.getElementById('brightness')
brightness.value = profile.brightness ?? 0.8
brightness.addEventListener('input', () => { profile.brightness = Number(brightness.value); api.setBrightness(profile.brightness) })

api.on('status', showStatus)
api.on('log', ({ message }) => log(message))
api.on('preview', ({ id, images }) => {
    previews[id] = images
    updateDevice()
    if (id === selected) images.forEach((src, i) => { const t = document.querySelector(`#inspector img[data-thumb="${i}"]`); if (t && src) t.src = src })
})
api.on('current', ({ id, current }) => {
    profile.controls[id].current = current
    updateDevice()
    if (id === selected) { editing = current; renderInspector() }
})
api.on('input', ({ id, trigger }) => {
    flash(id, trigger)
    if (trigger !== 'release') log(`${byId[id].label}: ${TRIGGER_NAMES[trigger]}`)
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
    if (document.getElementById('follow').checked && trigger === 'press' && id !== selected && !typing) select(id)
})
