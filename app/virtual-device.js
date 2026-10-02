// An on-screen stand-in for a Loupedeck CT or Razer Stream Controller, for
// testing without hardware. It has the same interface the controller uses on
// the real device library (draw*, setButtonColor, setBrightness, events
// down/up/rotate/touchstart/touchend/disconnect). What would be drawn on the
// device is composited here and sent to its window as images; clicks, wheel
// turns and touches come back from the window as input events.
import { EventEmitter } from 'node:events'
import { createCanvas } from 'canvas'

const KEY = 90, COLUMNS = 4, LEFT_STRIP = 60
// Where each display's (0, 0) sits on the 480x270 touch screen
const OFFSETS = { left: [0, 0], center: [LEFT_STRIP, 0], right: [420, 0] }
const SIZES = { left: [60, 270], center: [360, 270], right: [60, 270], knob: [240, 240] }

export class VirtualDevice extends EventEmitter {
    // send(channel, data) delivers to the device's window
    constructor({ model, name, send }) {
        super()
        this.model = model
        this.type = `${name} (virtual)`
        this.send = send
        this.screen = createCanvas(480, 270)
        this.screen.getContext('2d').fillRect(0, 0, 480, 270)
        this.knob = model === 'ct' ? createCanvas(240, 240) : null
        this.leds = {}
        this.brightness = 1
        this.touchIds = 0
    }

    getInfo() {
        return Promise.resolve({ serial: 'VIRTUAL', version: 'virtual' })
    }

    async drawCanvas({ id, width, height, x = 0, y = 0 }, cb) {
        if (!SIZES[id] || (id === 'knob' && !this.knob)) throw new Error(`Display '${id}' is not available on this device!`)
        width ??= SIZES[id][0]
        height ??= SIZES[id][1]
        const canvas = createCanvas(width, height)
        cb(canvas.getContext('2d'), width, height)
        if (id === 'knob') this.knob.getContext('2d').drawImage(canvas, x, y)
        else this.screen.getContext('2d').drawImage(canvas, OFFSETS[id][0] + x, OFFSETS[id][1] + y)
        this.flush()
    }

    drawKey(index, cb) {
        return this.drawCanvas({ id: 'center', width: KEY, height: KEY, x: (index % COLUMNS) * KEY, y: Math.floor(index / COLUMNS) * KEY }, cb)
    }

    drawScreen(id, cb) {
        return this.drawCanvas({ id }, cb)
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
                screen: this.screen.toDataURL(),
                knob: this.knob?.toDataURL() ?? null,
                leds: this.leds,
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
            this.touch = { id: ++this.touchIds, target: { screen: 'center', key: ev.key } }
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
