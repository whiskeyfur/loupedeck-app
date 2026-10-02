// Logs every input event from the Loupedeck CT. Ctrl+C to quit.
import { openCT } from './device.js'

const device = await openCT()
const info = await device.getInfo().catch(() => ({}))
console.log(`Connected: ${device.type} serial=${info.serial} firmware=${info.version}`)

device.on('down', ({ id }) => console.log('down    ', id))
device.on('up', ({ id }) => console.log('up      ', id))
device.on('rotate', ({ id, delta }) => console.log('rotate  ', id, delta > 0 ? `+${delta}` : delta))
for (const ev of ['touchstart', 'touchmove', 'touchend']) {
    device.on(ev, ({ changedTouches }) => {
        for (const t of changedTouches) console.log(ev.padEnd(10), `#${t.id} x=${t.x} y=${t.y}`, JSON.stringify(t.target))
    })
}
device.on('disconnect', err => console.log('disconnected', err?.message ?? ''))

process.on('SIGINT', async () => { await device.close(); process.exit(0) })
