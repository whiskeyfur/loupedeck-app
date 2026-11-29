// Finds and opens Loupedeck-protocol devices: the Loupedeck CT and the
// Razer Stream Controller (a rebadged Loupedeck Live).
//
// Two workarounds on top of the `loupedeck` library:
//  - It only knows the CT by product ID 0x0003, but newer CT units (like this
//    one) report 0x0007, so discover() refuses them. We list the serial ports
//    ourselves and construct the CT class directly.
//  - Its serial handshake is one-shot: if the device is still in a session
//    left over from a program that didn't exit cleanly, or replies with stray
//    bytes first, connect() hangs or throws. Worse, a program killed while
//    sending an image leaves the device waiting for the rest of that frame,
//    swallowing everything after it. We replace the handshake with one that
//    pads out any unfinished frame, sends a websocket close frame, ignores
//    junk, and retries.
import { access, constants } from 'node:fs/promises'
import { SerialPort } from 'serialport'
import { LoupedeckDevice, LoupedeckCT, LoupedeckLive, LoupedeckLiveS, RazerStreamController, RazerStreamControllerX } from 'loupedeck'
import LoupedeckSerialConnection from 'loupedeck/connections/serial.js'
import { MagicByteLengthParser } from 'loupedeck/parser.js'
import { listPlus, LoupedeckPlus } from './plus-midi.js'
import { listDecks, StreamDeckDevice } from './streamdeck.js'

const CT_PRODUCT_IDS = [0x0003, 0x0007]
const WS_CLOSE_FRAME = Buffer.from([0x88, 0x80, 0x00, 0x00, 0x00, 0x00])
const WS_UPGRADE_REQUEST = 'GET /index.html\nHTTP/1.1\nConnection: Upgrade\nUpgrade: websocket\nSec-WebSocket-Key: 123abc\n\n'
const HANDSHAKE_ATTEMPTS = 3
// Larger than the biggest framebuffer write (center screen, 360x270x2 + header)
const UNSTICK_PADDING = Buffer.alloc(200000)
const HANDSHAKE_TIMEOUT_MS = 1000

const sleep = ms => new Promise(res => setTimeout(res, ms))

class RobustSerialConnection extends LoupedeckSerialConnection {
    async connect() {
        this.connection = new SerialPort({ path: this.path, baudRate: 256000 })
        this.connection.on('error', this.onError.bind(this))
        this.connection.on('close', this.onDisconnect.bind(this))
        await new Promise(res => this.connection.once('open', res))

        let ok = false
        for (let attempt = 1; attempt <= HANDSHAKE_ATTEMPTS && !ok; attempt++) {
            if (attempt > 1) {
                this.connection.write(UNSTICK_PADDING)
                await new Promise(res => this.connection.drain(res))
                await sleep(150)
            }
            this.connection.write(WS_CLOSE_FRAME)
            await sleep(150)
            await new Promise(res => this.connection.flush(res))
            ok = await this.handshake()
        }
        if (!ok) {
            this.connection.close()
            throw new Error(`Loupedeck at ${this.path} did not answer the handshake after ${HANDSHAKE_ATTEMPTS} tries; try replugging it`)
        }

        const parser = new MagicByteLengthParser({ magicByte: 0x82 })
        this.connection.pipe(parser)
        parser.on('data', this.emit.bind(this, 'message'))
        this.emit('connect', { address: this.path })
    }
    handshake() {
        return new Promise(resolve => {
            let seen = ''
            const onData = buff => {
                seen += buff.toString('latin1')
                if (seen.includes('HTTP/1.1 101') && seen.includes('\r\n\r\n')) done(true)
            }
            const done = result => {
                clearTimeout(timer)
                this.connection.off('data', onData)
                // Drop anything else the device sends in reply to the handshake
                setTimeout(() => this.connection.flush(() => resolve(result)), 50)
            }
            const timer = setTimeout(() => done(false), HANDSHAKE_TIMEOUT_MS)
            this.connection.on('data', onData)
            this.connection.write(WS_UPGRADE_REQUEST)
        })
    }
}

// The library draws to the CT's touch screen as three displays ("A", "L",
// "R"). This unit (pid 0x0007, firmware 0.1.2) ignores those and only accepts
// the single 480px-wide "M" display the Loupedeck Live uses; the dial's round
// screen ("W") works as-is.
const SINGLE_SCREEN = {
    center: { id: Buffer.from('\x00M'), width: 360, height: 270, offset: [60, 0] },
    left: { id: Buffer.from('\x00M'), width: 60, height: 270 },
    right: { id: Buffer.from('\x00M'), width: 60, height: 270, offset: [420, 0] },
}

// Use the robust handshake for any device class from the library
const robust = Base => class extends Base {
    async connect() {
        this.connection = new RobustSerialConnection({ path: this.path })
        this.connection.on('connect', this.onConnect.bind(this))
        this.connection.on('message', this.onReceive.bind(this))
        this.connection.on('disconnect', this.onDisconnect.bind(this))
        return this.connection.connect()
    }
}

export class CT extends robust(LoupedeckCT) {
    constructor({ productId, ...args } = {}) {
        super(args)
        if (productId === 0x0007) this.displays = { ...this.displays, ...SINGLE_SCREEN }
    }
}

export class RSC extends robust(RazerStreamController) {}

const is = (vendorId, ...productIds) => d => d.vendorId === vendorId && productIds.includes(d.productId)

// Ids match MODEL_INFO in app/controls.js
export const MODELS = {
    ct: { name: 'Loupedeck CT', match: is(0x2ec2, ...CT_PRODUCT_IDS), Class: CT },
    live: { name: 'Loupedeck Live', match: is(0x2ec2, 0x0004), Class: robust(LoupedeckLive) },
    lives: { name: 'Loupedeck Live S', match: is(0x2ec2, 0x0006), Class: robust(LoupedeckLiveS) },
    rsc: { name: 'Razer Stream Controller', match: is(0x1532, 0x0d06), Class: RSC },
    rscx: { name: 'Razer Stream Controller X', match: is(0x1532, 0x0d09), Class: robust(RazerStreamControllerX) },
    // MIDI, not serial: found through ALSA instead (see listDevices)
    plus: { name: 'Loupedeck+', match: () => false, Class: LoupedeckPlus },
}

// Every attached device we support: [{ model, serial, path, productId }]
export async function listDevices() {
    const out = []
    for (const d of await LoupedeckDevice.list({ ignoreWebsocket: true })) {
        const model = Object.keys(MODELS).find(m => MODELS[m].match(d))
        if (model) out.push({ model, serial: d.serialNumber ?? null, path: d.path, productId: d.productId })
    }
    // Loupedeck+ units are MIDI devices; their ALSA card id stands in for a serial
    for (const p of await listPlus()) out.push({ model: 'plus', serial: `alsa:${p.id}`, path: p.path })
    // Stream Decks (Elgato and the Galleon's) are HID devices
    out.push(...await listDecks())
    return out
}

// The attached device of a model, optionally a specific unit by serial number
export async function findDevice(model, serial) {
    const devices = await LoupedeckDevice.list({ ignoreWebsocket: true })
    const found = devices.find(d => MODELS[model].match(d) && (!serial || d.serialNumber === serial))
    if (!found) throw new Error(`No ${MODELS[model].name}${serial ? ` with serial ${serial}` : ''} found`)
    return found
}

// Devices are opened through a device node; without the udev rules installed
// that's a bare EACCES from deep inside a library, so say what to do about it
async function checkAccess(path) {
    try {
        await access(path, constants.R_OK | constants.W_OK)
    } catch {
        throw new Error(`Can't open ${path} (permission denied). Install 70-loupedeck.rules from this folder into /etc/udev/rules.d/ and replug the device.`)
    }
}

export async function openDevice(model, { path, productId, serial, reconnectInterval = 3000 } = {}) {
    if (model.startsWith('sd:')) {
        await checkAccess(path)
        return StreamDeckDevice.open(path)
    }
    if (model === 'plus') {
        const device = new LoupedeckPlus({ path })
        await device.connect()
        return device
    }
    if (!path) ({ path, productId } = await findDevice(model, serial))
    await checkAccess(path)
    const device = new MODELS[model].Class({ path, productId, autoConnect: false, reconnectInterval })
    await device.connect()
    return device
}

export const findCT = () => findDevice('ct')
export const openCT = (opts = {}) => openDevice('ct', { productId: 0x0007, ...opts })
