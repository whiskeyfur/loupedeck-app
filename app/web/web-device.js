// A phone or tablet showing a grid of buttons in its browser (see server.js).
// Same interface as the other devices (drawKey, setBrightness, events
// down/up/disconnect); each key is sent to the page as its own image.
import { EventEmitter } from 'node:events'
import { createCanvas } from 'canvas'
import { modelInfo } from '../controls.js'

export class WebDevice extends EventEmitter {
    // dead: the screen's dead areas from calibration, by viewport size
    constructor({ model, name, socket, dead = {} }) {
        super()
        this.model = model
        this.info = modelInfo(model)
        this.type = `${name} (phone/tablet)`
        this.socket = socket
        this.images = {}
        this.dead = dead
        socket.on('close', () => this.emit('disconnect'))
        socket.on('input', msg => this.input(msg))
    }

    send(msg) {
        if (this.socket.readyState === 1) this.socket.send(JSON.stringify(msg))
    }

    // The page's layout, and every key it should show
    hello() {
        const { cols, rows, keySize } = this.info
        this.send({ t: 'layout', cols, rows, keySize, dead: this.dead })
        for (const [i, img] of Object.entries(this.images)) this.send({ t: 'key', i: Number(i), img })
    }

    getInfo() { return Promise.resolve({ serial: 'WEB', version: 'web' }) }

    async drawKey(index, cb) {
        const k = this.info.keySize
        const canvas = createCanvas(k, k)
        cb(canvas.getContext('2d'), k, k)
        const img = canvas.toDataURL('image/png')
        if (this.images[index] === img) return
        this.images[index] = img
        this.send({ t: 'key', i: index, img })
    }

    async drawScreen() {}
    async drawCanvas() {}
    async setButtonColor() {}
    async vibrate() { this.send({ t: 'vibrate' }) }

    async setBrightness(value) {
        this.brightness = value
        this.send({ t: 'brightness', v: value })
    }

    input(msg) {
        if (msg.t === 'down' || msg.t === 'up') {
            const i = Number(msg.i)
            if (Number.isInteger(i) && i >= 0 && i < this.info.keys) {
                // Keys arrive like a touch screen's: the controller maps touches to keys
                // Several fingers can hold several keys at once
                this.touches ??= new Map()
                if (msg.t === 'down' && !this.touches.has(i)) {
                    const touch = { id: (this.touchIds = (this.touchIds ?? 0) + 1), target: { screen: 'center', key: i } }
                    this.touches.set(i, touch)
                    this.emit('touchstart', { changedTouches: [touch], touches: [...this.touches.values()] })
                } else if (msg.t === 'up' && this.touches.has(i)) {
                    const touch = this.touches.get(i)
                    this.touches.delete(i)
                    this.emit('touchend', { changedTouches: [touch], touches: [...this.touches.values()] })
                }
            }
        }
    }

    async close() {
        try { this.socket.close() } catch {}
    }
}
