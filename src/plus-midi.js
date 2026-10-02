// Loupedeck+ over raw ALSA MIDI (/dev/snd/midiC<card>D0). The device is a
// class-compliant USB MIDI controller: buttons send note on/off, dials send
// CC with relative two's-complement values (1 = one step clockwise, 127 =
// one step counter-clockwise). Emits the same events as the screen devices,
// using the Loupedeck+ control ids from app/controls.js.
import { EventEmitter } from 'node:events'
import { createReadStream } from 'node:fs'
import { readFile, access, constants } from 'node:fs/promises'
import { PLUS_CONTROLS } from '../app/controls.js'

const BY_NOTE = new Map(), BY_CC = new Map()
for (const c of PLUS_CONTROLS) {
    if (c.midi.note !== undefined) BY_NOTE.set(c.midi.note, c.id)
    for (const cc of c.midi.cc ?? []) BY_CC.set(cc, c.id)
}

// ALSA cards whose name mentions Loupedeck: [{ card, id, name, path }]
export async function listPlus() {
    let text
    try { text = await readFile('/proc/asound/cards', 'utf8') } catch { return [] }
    const out = []
    for (const m of text.matchAll(/^\s*(\d+)\s+\[(\S+)\s*\]:\s*(.*)$/gm)) {
        const [, card, id, rest] = m
        if (/loupedeck/i.test(rest + id)) out.push({ card: Number(card), id, name: rest.trim(), path: `/dev/snd/midiC${card}D0` })
    }
    return out
}

export class LoupedeckPlus extends EventEmitter {
    type = 'Loupedeck+'

    constructor({ path }) {
        super()
        this.path = path
    }

    async connect() {
        await access(this.path, constants.R_OK)
        this.stream = createReadStream(this.path)
        let status = 0, data = []
        this.stream.on('data', buf => {
            for (const byte of buf) {
                if (byte & 0x80) { // status byte
                    if (byte < 0xf0) { status = byte; data = [] }
                    continue
                }
                data.push(byte)
                if (data.length < 2) continue
                this.message(status, data[0], data[1])
                data = [] // running status: keep the status for the next pair
            }
        })
        this.stream.on('error', err => this.emit('disconnect', err))
        this.stream.on('close', () => this.emit('disconnect'))
    }

    message(status, a, b) {
        const type = status & 0xf0
        if (type === 0x90 || type === 0x80) {
            const id = BY_NOTE.get(a) ?? `note${a}`
            const down = type === 0x90 && b > 0
            if (!BY_NOTE.has(a)) this.emit('unmapped', `note ${a}`)
            this.emit(down ? 'down' : 'up', { id })
        } else if (type === 0xb0) {
            const id = BY_CC.get(a)
            if (!id) return this.emit('unmapped', `CC ${a} = ${b}`)
            const delta = b < 64 ? b : b - 128
            if (delta) this.emit('rotate', { id, delta })
        }
    }

    // Nothing to draw or light on a Loupedeck+
    async getInfo() { return { serial: this.path, version: 'MIDI' } }
    async drawKey() {}
    async drawScreen() {}
    async drawCanvas() {}
    async setButtonColor() {}
    async setBrightness() {}
    async vibrate() {}

    close() {
        this.stream?.destroy()
    }
}
