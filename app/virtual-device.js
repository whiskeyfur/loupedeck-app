// An on-screen stand-in for any supported Loupedeck or Razer device, for
// testing without hardware. It has the same interface the controller uses on
// the real device library (draw*, setButtonColor, setBrightness, events
// down/up/rotate/touchstart/touchend/disconnect). What would be drawn on the
// device is composited here and sent to its window as images; clicks, wheel
// turns and touches come back from the window as input events.
import { EventEmitter } from 'node:events'
import { createCanvas } from 'canvas'
import { modelInfo, controlsFor } from './controls.js'

// Where each display's (0, 0) sits on the touch screen, and its size. Models
// with side strips address the screen as left/center/right like the library
// does; the others have one full-width center display.
function displays(m) {
    if (!m.screen) return {}
    const [w, h] = m.screen
    if (m.strips) return { left: { at: [0, 0], size: [60, h] }, center: { at: [60, 0], size: [360, h] }, right: { at: [420, 0], size: [60, h] } }
    return { center: { at: [0, 0], size: [w, h] } }
}

export class VirtualDevice extends EventEmitter {
    // send(channel, data) delivers to the device's window
    constructor({ model, name, send }) {
        super()
        this.model = model
        this.type = `${name} (virtual)`
        this.send = send
        this.info = modelInfo(model)
        this.displays = displays(this.info)
        // The Loupedeck+ has no screen at all
        this.screen = this.info.screen ? createCanvas(...this.info.screen) : null
        this.screen?.getContext('2d').fillRect(0, 0, ...this.info.screen)
        this.knob = this.info.ct ? createCanvas(240, 240) : null
        // Stream Decks: separate key and strip screens, sent as one image each
        this.controls = this.info.sd ? new Map(controlsFor(model).map(c => [c.id, c])) : null
        this.images = {}
        this.leds = {}
        this.brightness = 1
        this.touchIds = 0
    }

    getInfo() {
        return Promise.resolve({ serial: 'VIRTUAL', version: 'virtual' })
    }

    async drawCanvas({ id, width, height, x = 0, y = 0 }, cb) {
        const d = id === 'knob' ? (this.knob && { at: [0, 0], size: [240, 240] }) : this.displays[id]
        if (!d) throw new Error(`Display '${id}' is not available on this device!`)
        width ??= d.size[0]
        height ??= d.size[1]
        const canvas = createCanvas(width, height)
        cb(canvas.getContext('2d'), width, height)
        const target = id === 'knob' ? this.knob : this.screen
        target.getContext('2d').drawImage(canvas, d.at[0] + x, d.at[1] + y)
        this.flush()
    }

    drawKey(index, cb) {
        if (this.controls) return this.drawPart(`key${index}`, cb)
        const { keySize: k, cols, keyX } = this.info
        // keyX is on the whole screen; strip models draw keys on "center", which starts at x=60
        const x = keyX - this.displays.center.at[0] + (index % cols) * k
        return this.drawCanvas({ id: 'center', width: k, height: k, x, y: Math.floor(index / cols) * k }, cb)
    }

    drawScreen(id, cb) {
        if (this.controls) return this.drawPart(id, cb)
        return this.drawCanvas({ id }, cb)
    }

    async drawPart(id, cb) {
        const c = this.controls.get(id)
        if (!c?.display) return
        const canvas = createCanvas(c.display.w, c.display.h)
        cb(canvas.getContext('2d'), c.display.w, c.display.h)
        this.images[id] = canvas.toDataURL()
        this.flush()
    }

    async setButtonColor({ id, color }) {
        this.leds[id] = color
        this.flush()
    }

    async setBrightness(value) {
        this.brightness = value
        this.flush()
    }

    async vibrate() {}

    // Many draws arrive together (a page switch redraws every key), so send
    // one frame after they've all landed
    flush() {
        if (this.pending) return
        this.pending = setTimeout(() => {
            this.pending = null
            this.send('vdev:frame', {
                screen: this.screen?.toDataURL() ?? null,
                knob: this.knob?.toDataURL() ?? null,
                leds: this.leds,
                images: this.images,
                brightness: this.brightness,
            })
        }, 15)
    }

    // Input from the window: { kind: 'down'|'up', id } for buttons and knob
    // presses, { kind: 'rotate', id, delta }, { kind: 'touchstart'|'touchend', key }
    input(ev) {
        if (ev.kind === 'down' || ev.kind === 'up') this.emit(ev.kind, { id: ev.id })
        else if (ev.kind === 'rotate') this.emit('rotate', { id: ev.id, delta: ev.delta })
        else if (ev.kind === 'touchstart') {
            this.touch = { id: ++this.touchIds, x: ev.x ?? 0, y: ev.y ?? 0, target: ev.screen ? { screen: ev.screen } : { screen: 'center', key: ev.key } }
            this.emit('touchstart', { changedTouches: [this.touch], touches: [this.touch] })
        } else if (ev.kind === 'touchend' && this.touch) {
            const touch = this.touch
            this.touch = null
            this.emit('touchend', { changedTouches: [touch], touches: [] })
        }
    }

    // The window was closed, or the device was removed
    close() {
        if (this.closed) return
        this.closed = true
        clearTimeout(this.pending)
        this.emit('disconnect')
    }
}
