// The Corsair Galleon 100 SD keyboard's backlight brightness, through
// Corsair's "V2"/Bragi protocol on the keyboard's USB interface 1
// (1b1c:2b0c). Only the brightness property (0x02, 0-1000) is touched: get
// is `08 02 02 00`, set is `08 01 02 00 <u32le>`, in 128-byte reports after a
// zero report id. Colour writes are NOT safe on this keyboard (see the
// galleon-deck notes), so nothing else is written. Needs
// 72-galleon-backlight.rules for access.
import { readdir, readFile, realpath, open } from 'node:fs/promises'

const BRIGHTNESS = 0x02

async function findNode() {
    for (const name of await readdir('/sys/class/hidraw').catch(() => [])) {
        const dir = `/sys/class/hidraw/${name}/device`
        try {
            if (!(await readFile(`${dir}/uevent`, 'utf8')).includes('00001B1C:00002B0C')) continue
            if ((await realpath(`${dir}/..`)).endsWith(':1.1')) return `/dev/${name}`
        } catch {}
    }
    return null
}

export class GalleonBacklight {
    queue = Promise.resolve()

    // Whether the keyboard is plugged in and the app may talk to it
    async available() {
        const node = await findNode()
        if (!node) return false
        try { (await open(node, 'r+')).close(); return true } catch { return false }
    }

    // One request at a time; the reply is the next report the keyboard sends
    request(payload) {
        const job = async () => {
            const node = await findNode()
            if (!node) throw new Error('Galleon keyboard not found')
            const fh = await open(node, 'r+')
            try {
                const out = Buffer.alloc(129)
                Buffer.from(payload).copy(out, 1)
                await fh.write(out)
                // The reply echoes the command byte; skip any other report
                const deadline = Date.now() + 1000
                while (Date.now() < deadline) {
                    const reply = Buffer.alloc(256)
                    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('Galleon keyboard did not answer')), deadline - Date.now()))
                    await Promise.race([fh.read(reply, 0, 256, null), timeout])
                    if (reply[1] !== payload[1]) continue
                    if (reply[2] !== 0) throw new Error(`Galleon keyboard refused (status ${reply[2]})`)
                    return reply
                }
                throw new Error('Galleon keyboard did not answer')
            } finally { await fh.close() }
        }
        this.queue = this.queue.then(job, job)
        return this.queue
    }

    // 0..1
    async get() {
        const r = await this.request([0x08, 0x02, BRIGHTNESS, 0x00])
        return r.readUInt32LE(3) / 1000
    }

    async set(level) {
        const v = Math.round(Math.min(1, Math.max(0, level)) * 1000)
        const payload = Buffer.alloc(8)
        payload.set([0x08, 0x01, BRIGHTNESS, 0x00])
        payload.writeUInt32LE(v, 4)
        await this.request([...payload])
        return v / 1000
    }
}
