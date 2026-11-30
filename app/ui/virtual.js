// On-screen Loupedeck / Razer device. Shows the frames the app draws and turns
// mouse input into device input: click keys and buttons; click a knob or the
// dial to press it, drag left/right to turn it (scrolling turns it too).
import { layoutFor, ROUND_LABELS } from './layout.js'
import { modelInfo, controlsFor, setDecks } from '../controls.js'

// What the decks are comes from the mods, which only the main process reads.
// Put in place before anything asks what this model looks like -- without it
// every virtual device is an unknown deck with no keys, and draws as a blank.
setDecks(window.vdev?.decks)

const params = new URLSearchParams(location.search)
const model = params.get('model') ?? 'ct'
const info = modelInfo(model)
const layout = layoutFor(model)
document.title = params.get('name') ?? `Virtual ${info.name}`

const SQUARE = { home: 'Circle', enter: 'Enter', undo: 'Undo', save: 'Save', keyboard: 'Keyboard', fnL: 'Fn', a: 'A ▲', b: 'B ▼', c: 'C ◀', d: 'D ▶', fnR: 'Fn', e: 'E' }
const DRAG_STEP = 18 // pixels of horizontal drag per knob tick

const ct = document.getElementById('ct')
ct.style.height = `${layout.height}px`
ct.style.width = `${layout.width ?? 640}px`
ct.dataset.model = info.plus ? "plus" : model
const send = ev => window.vdev.input(ev)

const el = (tag, cls, style, text) => {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (style) e.style.cssText = style
    if (text) e.textContent = text
    ct.append(e)
    return e
}
const at = p => `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px`
// Mouse movement in picture pixels (the picture may be zoomed to fit)
const zoom = () => Number(ct.style.zoom) || 1

// Buttons: press on mouse down, release on mouse up (even off the button)
function pressable(node, id) {
    node.addEventListener('mousedown', e => {
        if (e.button !== 0) return
        node.classList.add('down')
        send({ kind: 'down', id })
        window.addEventListener('mouseup', () => { node.classList.remove('down'); send({ kind: 'up', id }) }, { once: true })
    })
}

// Knobs and the dial: a click presses; dragging sideways turns instead
// (right = clockwise), one tick per DRAG_STEP pixels. The knob graphic turns along.
// (faders drag up and down instead: up = clockwise)
function knob(node, id, vertical = false, round = false) {
    let angle = 0
    const spin = ticks => { angle += ticks * 15; node.style.setProperty('--rot', `${angle}deg`) }
    node.addEventListener('mousedown', e => {
        if (e.button !== 0) return
        e.preventDefault()
        const startX = e.clientX, startY = e.clientY
        let sent = 0, dragging = false
        const move = ev => {
            const ticks = Math.trunc((vertical ? startY - ev.clientY : ev.clientX - startX) / zoom() / DRAG_STEP)
            if (!dragging && ticks !== 0) dragging = true
            while (sent !== ticks) {
                const delta = ticks > sent ? 1 : -1
                send({ kind: 'rotate', id, delta })
                spin(delta)
                sent += delta
            }
        }
        const up = ev => {
            window.removeEventListener('mousemove', move)
            node.classList.remove('down')
            if (dragging) return
            // The dial's face is a touch screen: send where it was touched, in
            // the screen's own 240 x 240, so a wedge app knows which one it was
            if (round) {
                const r = node.getBoundingClientRect()
                const at = ev ?? e
                send({ kind: 'touchstart', screen: 'knob', x: ((at.clientX - r.left) / r.width) * 240, y: ((at.clientY - r.top) / r.height) * 240 })
                send({ kind: 'touchend' })
                return
            }
            send({ kind: 'down', id })
            send({ kind: 'up', id })
        }
        node.classList.add('down')
        window.addEventListener('mousemove', move)
        window.addEventListener('mouseup', up, { once: true })
    })
    node.addEventListener('wheel', e => {
        e.preventDefault()
        const delta = e.deltaY < 0 ? 1 : -1
        send({ kind: 'rotate', id, delta })
        spin(delta)
    }, { passive: false })
}

// Touch screen: one image of the whole screen; touches map to keys
// (the Loupedeck+ has none: just dials and buttons)
const screen = layout.screen ? el('div', 'vscreen', at(layout.screen)) : document.createElement('div')
const screenImg = document.createElement('img')
screen.append(screenImg)
const images = {}
const leds = []
if (info.plus || info.sd) {
    for (const c of controlsFor(model)) {
        if (info.sd && (c.kind === 'key' || c.kind === 'lcd' || c.kind === 'round')) {
            const node = el('div', `vbtn ${c.kind === 'round' ? 'round' : 'vkey'}`, at(layout.pos[c.id]))
            if (c.display) { images[c.id] = document.createElement('img'); node.append(images[c.id]) }
            if (c.kind === 'round') leds[c.index] = node
            pressable(node, c.id)
            continue
        }
        if (c.kind === 'knob') {
            const k = el('div', `vbtn knob${c.fader ? ' fader' : ''}`, at(layout.pos[c.id]))
            const cap = document.createElement('span')
            if (c.fader) { cap.className = 'fader-dot'; cap.style.background = c.color } else { cap.className = 'cap'; cap.textContent = c.short }
            k.append(cap)
            knob(k, c.id, Boolean(c.fader))
        } else pressable(el('div', `vbtn ${c.kind}`, at(layout.pos[c.id]), c.label), c.id)
    }
}
screen.addEventListener('mousedown', e => {
    if (e.button !== 0) return
    const r = screen.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width * info.screen[0], y = (e.clientY - r.top) / r.height * info.screen[1]
    const col = Math.floor((x - info.keyX) / info.keySize), row = Math.floor(y / info.keySize)
    // Side strips: a tap goes to whatever microapp is there
    if (info.strips && (x < 60 || x >= 420)) {
        send({ kind: 'touchstart', screen: x < 60 ? 'left' : 'right' })
        window.addEventListener('mouseup', () => send({ kind: 'touchend' }), { once: true })
        return
    }
    if (col < 0 || col >= info.cols || row < 0 || row >= (info.rows ?? 3)) return // margins aren't keys
    send({ kind: 'touchstart', key: row * info.cols + col })
    window.addEventListener('mouseup', () => send({ kind: 'touchend' }), { once: true })
})

for (const id of info.knobs) knob(el('div', 'vbtn knob', at(layout.pos[id])), id)
for (let n = 0; n < info.round; n++) {
    const b = el('div', 'vbtn round', at(layout.pos[`btn${n}`]), ROUND_LABELS[n])
    pressable(b, n)
    leds.push(b)
}
let dialImg = null
if (info.ct) {
    for (const [id, label] of Object.entries(SQUARE)) pressable(el('div', 'vbtn square', at(layout.pos[id]), label), id)
    const dial = el('div', 'vbtn dial', at(layout.pos.knobCT))
    knob(dial, 'knobCT', false, true)
    const face = document.createElement('div')
    face.className = 'vdial'
    dialImg = document.createElement('img')
    face.append(dialImg)
    dial.append(face)
}

window.vdev.onFrame(frame => {
    if (frame.screen) screenImg.src = frame.screen
    for (const [id, src] of Object.entries(frame.images ?? {})) if (images[id] && images[id].src !== src) images[id].src = src
    if (dialImg && frame.knob) dialImg.src = frame.knob
    screen.style.filter = `brightness(${0.25 + 0.75 * frame.brightness})`
    leds.forEach((b, n) => {
        if (!b) return
        const color = frame.leds[n] ?? '#000000'
        const off = color.toLowerCase() === '#000000'
        b.style.borderColor = off ? '#2e343a' : color
        b.style.boxShadow = off ? '' : `0 0 14px ${color}`
    })
})

// Fit the picture to the window
const fit = () => { ct.style.zoom = Math.min(1, (innerHeight - 50) / layout.height, (innerWidth - 24) / (layout.width ?? 640)) }
addEventListener('resize', fit)
fit()
