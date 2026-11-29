// An analogue clock for the CT's round screen.
import { registerDialApps } from '../../../dial-apps.js'
import { face, fit, HUD, MONO, TAU, TOP } from '../../../dial-apps.js'

class ClockDial {
    static title = 'Clock (analogue)'
    static description = 'An analogue clock on the dial, with the date under the hands'
    static live = true
    static config = [
        { key: 'seconds', label: 'Second hand', type: 'checkbox' },
        { key: 'date', label: 'Show the date', type: 'checkbox', default: true },
    ]

    constructor(record) { this.record = record }
    get cfg() { return this.record?.config ?? {} }
    // A second hand has to be redrawn every second; without one, every fifteen
    get wantsSeconds() { return Boolean(this.cfg.seconds) }

    draw(ctx, size, theme) {
        const r = size / 2
        const now = new Date()
        face(ctx, size, theme)
        // Hour ticks, longer at the quarters
        for (let i = 0; i < 12; i++) {
            const a = TOP + (i / 12) * TAU
            const quarter = i % 3 === 0
            const outer = r * 0.9, inner = r * (quarter ? 0.78 : 0.84)
            ctx.strokeStyle = quarter ? (theme.main ?? '#ff7700') : (theme.dim ?? '#5a2a00')
            ctx.lineWidth = Math.max(1, size * (quarter ? 0.018 : 0.01))
            ctx.beginPath()
            ctx.moveTo(r + Math.cos(a) * inner, r + Math.sin(a) * inner)
            ctx.lineTo(r + Math.cos(a) * outer, r + Math.sin(a) * outer)
            ctx.stroke()
        }
        if (this.cfg.date !== false) {
            ctx.fillStyle = theme.hot ?? '#ffd9a8'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            fit(ctx, now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), MONO, size * 0.075, size * 0.5, 'normal')
            ctx.fillText(now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), r, r + size * 0.22)
        }
        const hand = (turns, length, width, color) => {
            const a = TOP + turns * TAU
            ctx.strokeStyle = color
            ctx.lineWidth = Math.max(2, size * width)
            ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(r - Math.cos(a) * r * 0.1, r - Math.sin(a) * r * 0.1)
            ctx.lineTo(r + Math.cos(a) * r * length, r + Math.sin(a) * r * length)
            ctx.stroke()
        }
        const h = now.getHours() % 12, m = now.getMinutes(), s = now.getSeconds()
        hand((h + m / 60) / 12, 0.5, 0.035, theme.hot ?? '#ffd9a8')
        hand((m + s / 60) / 60, 0.72, 0.025, theme.hot ?? '#ffd9a8')
        if (this.wantsSeconds) hand(s / 60, 0.8, 0.012, theme.accent ?? '#5fc8ff')
        ctx.fillStyle = theme.main ?? '#ff7700'
        ctx.beginPath()
        ctx.arc(r, r, Math.max(2, size * 0.022), 0, TAU)
        ctx.fill()
    }
}

registerDialApps('core', { clock: ClockDial })
