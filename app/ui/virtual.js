// On-screen Loupedeck CT / Razer Stream Controller. Shows the frames the app
// draws and turns mouse input into device input.
import { LAYOUT, SCREEN, DEVICE_HEIGHT, ROUND_LABELS } from './layout.js'

const params = new URLSearchParams(location.search)
const model = params.get('model') ?? 'ct'
document.title = params.get('name') ?? 'Virtual device'

const KNOBS = ['knobTL', 'knobCL', 'knobBL', 'knobTR', 'knobCR', 'knobBR']
const ROUND = [0, 1, 2, 3, 4, 5, 6, 7]
const SQUARE = { home: 'Circle', enter: 'Enter', undo: 'Undo', save: 'Save', keyboard: 'Keyboard', fnL: 'Fn', a: 'A ▲', b: 'B ▼', c: 'C ◀', d: 'D ▶', fnR: 'Fn', e: 'E' }

const ct = document.getElementById('ct')
ct.style.height = `${DEVICE_HEIGHT[model]}px`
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

// Press and release on mouse down/up (release even if the pointer slides off)
function pressable(node, id) {
    node.addEventListener('mousedown', e => {
        if (e.button !== 0) return
        node.classList.add('down')
        send({ kind: 'down', id })
        window.addEventListener('mouseup', () => { node.classList.remove('down'); send({ kind: 'up', id }) }, { once: true })
    })
}
// Scrolling turns: up = clockwise
function turnable(node, id) {
    node.addEventListener('wheel', e => { e.preventDefault(); send({ kind: 'rotate', id, delta: e.deltaY < 0 ? 1 : -1 }) }, { passive: false })
}

// Touch screen: one image of the whole 480x270 screen; touches map to keys
const screen = el('div', 'vscreen')
const screenImg = document.createElement('img')
screen.append(screenImg)
screen.addEventListener('mousedown', e => {
    if (e.button !== 0) return
    const r = screen.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width * 480, y = (e.clientY - r.top) / r.height * 270
    if (x < 60 || x >= 420) return // side strips aren't keys
    const key = Math.floor(y / 90) * 4 + Math.floor((x - 60) / 90)
    send({ kind: 'touchstart', key })
    window.addEventListener('mouseup', () => send({ kind: 'touchend' }), { once: true })
})

for (const id of KNOBS) {
    const k = el('div', 'vbtn knob', at(LAYOUT[id]))
    pressable(k, id)
    turnable(k, id)
}
const leds = ROUND.map(n => {
    const b = el('div', 'vbtn round', at(LAYOUT[`btn${n}`]), ROUND_LABELS[n])
    pressable(b, n)
    return b
})
let dialImg = null
if (model === 'ct') {
    for (const [id, label] of Object.entries(SQUARE)) pressable(el('div', 'vbtn square', at(LAYOUT[id]), label), id)
    const dial = el('div', 'vbtn dial', at(LAYOUT.knobCT))
    pressable(dial, 'knobCT')
    turnable(dial, 'knobCT')
    const face = document.createElement('div')
    face.className = 'vdial'
    dialImg = document.createElement('img')
    face.append(dialImg)
    dial.append(face)
}

window.vdev.onFrame(frame => {
    screenImg.src = frame.screen
    if (dialImg && frame.knob) dialImg.src = frame.knob
    screen.style.filter = `brightness(${0.25 + 0.75 * frame.brightness})`
    ROUND.forEach(n => {
        const color = frame.leds[n] ?? '#000000'
        const off = color.toLowerCase() === '#000000'
        leds[n].style.borderColor = off ? '#2e343a' : color
        leds[n].style.boxShadow = off ? '' : `0 0 14px ${color}`
    })
})

// Fit the picture to the window
const fit = () => { ct.style.zoom = Math.min(1, (innerHeight - 50) / DEVICE_HEIGHT[model], (innerWidth - 24) / 640) }
addEventListener('resize', fit)
fit()
