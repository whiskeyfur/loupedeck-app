// Elgato Stream Decks and the Corsair Galleon 100 SD's built-in deck, through
// the @elgato-stream-deck library (HID). Wraps a deck in the same interface the
// app uses for Loupedeck devices: draw* takes a canvas callback, and input
// arrives as down/up/rotate events with the app's control ids (see
// sdControls in app/controls.js).
import { EventEmitter } from 'node:events'
import { createCanvas } from 'canvas'
import { listStreamDecks, openStreamDeck } from '@elgato-stream-deck/node'

export async function listDecks() {
    try {
        return (await listStreamDecks()).map(d => ({ model: `sd:${d.model}`, serial: d.serialNumber ?? d.path, path: d.path }))
    } catch {
        return []
    }
}

const idFor = c => c.type === 'encoder' ? `enc${c.index}` : c.feedbackType === 'lcd' ? `key${c.index}` : `btn${c.index}`

const rgba = (width, height, cb) => {
    const canvas = createCanvas(width, height)
    cb(canvas.getContext('2d'), width, height)
    return Buffer.from(canvas.getContext('2d').getImageData(0, 0, width, height).data.buffer)
}

export class StreamDeckDevice extends EventEmitter {
    static async open(path) {
        const deck = await openStreamDeck(path)
        return new StreamDeckDevice(deck)
    }

    constructor(deck) {
        super()
        this.deck = deck
        this.type = deck.PRODUCT_NAME
        this.keys = new Map(deck.CONTROLS.filter(c => c.type === 'button').map(c => [c.index, c]))
        this.lcd = deck.CONTROLS.find(c => c.type === 'lcd-segment')
        deck.on('down', c => this.emit('down', { id: idFor(c) }))
        deck.on('up', c => this.emit('up', { id: idFor(c) }))
        deck.on('rotate', (c, amount) => this.emit('rotate', { id: idFor(c), delta: amount }))
        // A tap on an LCD strip counts as a press of the "Screen" control
        deck.on('lcdShortPress', () => { this.emit('down', { id: 'lcd' }); this.emit('up', { id: 'lcd' }) })
        deck.on('error', err => this.emit('disconnect', err instanceof Error ? err : new Error(String(err))))
    }

    async getInfo() {
        return { serial: await this.deck.getSerialNumber().catch(() => ''), version: await this.deck.getFirmwareVersion().catch(() => '') }
    }

    async drawKey(index, cb) {
        const c = this.keys.get(index)
        if (c?.feedbackType !== 'lcd') return
        await this.deck.fillKeyBuffer(index, rgba(c.pixelSize.width, c.pixelSize.height, cb), { format: 'rgba' })
    }

    async drawScreen(id, cb) {
        if (id !== 'lcd' || !this.lcd) return
        const { width, height } = this.lcd.pixelSize
        await this.deck.fillLcd(this.lcd.id, rgba(width, height, cb), { format: 'rgba' })
    }

    async drawCanvas() {}

    // RGB-lit buttons (e.g. the Neo's touch points)
    async setButtonColor({ id, color }) {
        const n = parseInt(String(color).slice(1), 16)
        if (this.keys.get(id)?.feedbackType === 'rgb') await this.deck.fillKeyColor(id, (n >> 16) & 255, (n >> 8) & 255, n & 255)
    }

    async setBrightness(value) {
        await this.deck.setBrightness(Math.round(value * 100))
    }

    async vibrate() {}

    async close() {
        try { await this.deck.resetToLogo() } catch {}
        await this.deck.close().catch(() => {})
        this.emit('disconnect')
    }
}
