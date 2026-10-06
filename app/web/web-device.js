// A phone or tablet showing a grid of buttons in its browser (see server.js).
// Same interface as the other devices (drawKey, setBrightness, events
// down/up/disconnect); each key is sent to the page as its own image.
import { EventEmitter } from 'node:events'
import { createCanvas } from 'canvas'
import { modelInfo } from '../controls.js'

export class WebDevice extends EventEmitter {
    // dead: the screen's dead areas from calibration, by viewport size
    // buttons: which cells are buttons, by viewport size (the rest is screen space)
    constructor({ model, name, socket, dead = {}, buttons = {}, screenRect = null, flipMode = 'turn' }) {
        super()
        this.model = model
        this.info = modelInfo(model)
        this.type = `${name} (phone/tablet)`
        this.socket = socket
        this.images = {}
        this.dead = dead
        this.buttons = buttons
        this.screenRect = screenRect
        this.flipMode = flipMode
        socket.on('close', () => this.emit('disconnect'))
        socket.on('input', msg => this.input(msg))
    }

    send(msg) {
        if (this.socket.readyState === 1) this.socket.send(JSON.stringify(msg))
    }

    // The page's layout, and every key it should show
    hello() {
        const { cols, rows, keySize, keys } = this.info
        this.send({ t: 'layout', cols, rows, keySize, keys, dead: this.dead, buttons: this.buttons, flipMode: this.flipMode, widgets: this.widgets ?? [], allButtons: Boolean(this.allButtons) })
        if (this.screenImg) this.send({ t: 'screen', img: this.screenImg })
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

    // Display apps on screen cells: [{ key: index, cell }]
    // allButtons: the page showing ignores the buttons set-up (all buttons)
    sendWidgets(items, allButtons = false) {
        const json = JSON.stringify([items, allButtons])
        if (json === this.lastWidgets) return
        this.lastWidgets = json
        this.widgets = items
        this.allButtons = allButtons
        this.send({ t: 'widgets', items, allButtons })
    }

    clearScreen() {
        this.screenImg = null
        this.send({ t: 'screen', img: null })
    }

    // The screen space (cells that aren't buttons): the app picture
    async drawScreen(id, cb) {
        if (id !== 'lcd' || !this.screenRect?.w) return
        const { w, h } = this.screenRect
        const canvas = createCanvas(w, h)
        cb(canvas.getContext('2d'), w, h)
        this.screenImg = canvas.toDataURL('image/jpeg', 0.85)
        this.send({ t: 'screen', img: this.screenImg })
    }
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
