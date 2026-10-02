// Interactive demo for the Loupedeck CT:
//  - 12 touch keys show a label and color; tapping one toggles it and buzzes
//  - round buttons 0-7 cycle their LED color on each press
//  - top-left knob changes screen brightness
//  - big center dial spins a hue shown on the dial's round screen
//  - side strips show which knob was last touched
import { HAPTIC } from 'loupedeck'
import { openCT } from './device.js'

const PALETTE = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#af52de', '#ffffff', '#000000']

const device = await openCT()
const info = await device.getInfo().catch(() => ({}))
console.log(`Connected: ${device.type} serial=${info.serial} firmware=${info.version}`)

const keys = Array.from({ length: 12 }, (_, i) => ({ label: `K${i}`, on: false, hue: i * 30 }))
const buttonColor = Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map(b => [b, b]))
let brightness = 0.7
let hue = 0

function drawKey(i) {
    const k = keys[i]
    return device.drawKey(i, (ctx, w, h) => {
        ctx.fillStyle = k.on ? `hsl(${k.hue}, 85%, 50%)` : '#111'
        ctx.fillRect(0, 0, w, h)
        ctx.strokeStyle = `hsl(${k.hue}, 85%, 55%)`
        ctx.lineWidth = 4
        ctx.strokeRect(4, 4, w - 8, h - 8)
        ctx.fillStyle = k.on ? '#000' : '#eee'
        ctx.font = 'bold 26px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(k.label, w / 2, h / 2)
    })
}

function drawDial() {
    return device.drawScreen('knob', (ctx, w, h) => {
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, w, h)
        ctx.fillStyle = `hsl(${hue}, 90%, 50%)`
        ctx.beginPath()
        ctx.arc(w / 2, h / 2, 90, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.font = 'bold 40px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(`${hue}°`, w / 2, h / 2)
    })
}

function drawStrip(side, text) {
    return device.drawScreen(side, (ctx, w, h) => {
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, w, h)
        ctx.fillStyle = '#9cf'
        ctx.font = 'bold 14px sans-serif'
        ctx.textAlign = 'center'
        ctx.save()
        ctx.translate(w / 2, h / 2)
        ctx.rotate(-Math.PI / 2)
        ctx.fillText(text, 0, 5)
        ctx.restore()
    })
}

async function setLed(b) {
    await device.setButtonColor({ id: b, color: PALETTE[buttonColor[b] % PALETTE.length] })
}

// Initial paint
await device.setBrightness(brightness)
for (let i = 0; i < 12; i++) await drawKey(i)
for (const b of Object.keys(buttonColor)) await setLed(Number(b))
await drawDial()
await drawStrip('left', 'Loupedeck CT')
await drawStrip('right', 'demo')

device.on('down', async ({ id }) => {
    console.log('down', id)
    if (typeof id === 'number') {
        buttonColor[id]++
        await setLed(id)
    }
})

device.on('rotate', async ({ id, delta }) => {
    console.log('rotate', id, delta)
    if (id === 'knobTL') {
        brightness = Math.max(0.05, Math.min(1, brightness + delta * 0.05))
        await device.setBrightness(brightness)
        await drawStrip('right', `bright ${Math.round(brightness * 100)}%`)
    } else if (id === 'knobCT') {
        hue = (hue + delta * 5 + 360) % 360
        await drawDial()
    } else {
        await drawStrip(id.endsWith('L') ? 'left' : 'right', `${id} ${delta > 0 ? '+' : '-'}`)
    }
})

device.on('touchstart', async ({ changedTouches }) => {
    for (const t of changedTouches) {
        console.log('touch', JSON.stringify(t.target), t.x, t.y)
        if (t.target.screen === 'center' && t.target.key !== undefined) {
            const k = keys[t.target.key]
            k.on = !k.on
            await device.vibrate(HAPTIC.SHORT)
            await drawKey(t.target.key)
        }
    }
})

device.on('disconnect', err => console.log('disconnected', err?.message ?? ''))

process.on('SIGINT', async () => {
    for (const b of Object.keys(buttonColor)) await device.setButtonColor({ id: Number(b), color: '#000' })
    await device.close()
    process.exit(0)
})
console.log('Running. Press buttons, turn knobs, tap keys. Ctrl+C to quit.')
