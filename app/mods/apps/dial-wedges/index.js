// The round screen cut into wedges, each its own button with its own tap
// and hold.
import { registerDialApps } from '../../../dial-apps.js'
import { dialPoint, face, fit, HUD, MONO, TAU, TOP } from '../../../dial-apps.js'

export const MAX_WEDGES = 4

class WedgeDial {
    static title = 'Wedges (buttons)'
    static description = 'Splits the dial into one, two, three or four wedges, each with its own label and actions'
    static wedges = true // the editor offers a wedge editor for it
    static config = [{ key: 'holdMs', label: 'Hold after', type: 'ms', default: 600 }]

    constructor(record) { this.record = record }
    get list() {
        const wedges = this.record?.config?.wedges ?? []
        const count = Math.max(1, Math.min(MAX_WEDGES, Number(this.record?.config?.count) || wedges.length || 2))
        return Array.from({ length: count }, (_, i) => wedges[i] ?? {})
    }

    // Which wedge a point falls in: they start at the top and go clockwise
    wedgeAt(x, y, size) {
        const point = dialPoint(x, y, size)
        if (!point) return -1
        const count = this.list.length
        // With more than one, the first wedge is centred on the top, so its
        // divider lines don't land where a label wants to be
        const turned = count > 1 ? point.angle + 0.5 / count : point.angle
        return Math.floor((turned - Math.floor(turned)) * count)
    }

    draw(ctx, size, theme) {
        const r = size / 2
        face(ctx, size, theme)
        const list = this.list
        const count = list.length
        const offset = count > 1 ? -0.5 / count : 0
        list.forEach((wedge, i) => {
            const from = TOP + (i / count + offset) * TAU
            const to = TOP + ((i + 1) / count + offset) * TAU
            const mid = (from + to) / 2
            const color = /^#[0-9a-f]{6}$/i.test(wedge.color ?? '') ? wedge.color : (theme.main ?? '#ff7700')
            // A tinted slice, so each wedge reads as its own button
            ctx.save()
            ctx.globalAlpha = 0.22
            ctx.fillStyle = color
            ctx.beginPath()
            ctx.moveTo(r, r)
            ctx.arc(r, r, r * 0.94, from, to)
            ctx.closePath()
            ctx.fill()
            ctx.restore()
            // Its label, out towards the rim
            const label = String(wedge.label ?? `${i + 1}`)
            ctx.save()
            ctx.translate(r + Math.cos(mid) * r * (count === 1 ? 0 : 0.52), r + Math.sin(mid) * r * (count === 1 ? 0 : 0.52))
            ctx.fillStyle = theme.hot ?? '#ffd9a8'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            fit(ctx, label, HUD, size * (count > 2 ? 0.1 : 0.12), size * 0.38)
            ctx.fillText(label, 0, 0)
            ctx.restore()
        })
        // Divider lines between them
        if (count > 1) {
            ctx.strokeStyle = theme.main ?? '#ff7700'
            ctx.lineWidth = Math.max(1, size * 0.008)
            for (let i = 0; i < count; i++) {
                const a = TOP + (i / count + offset) * TAU
                ctx.beginPath()
                ctx.moveTo(r, r)
                ctx.lineTo(r + Math.cos(a) * r * 0.94, r + Math.sin(a) * r * 0.94)
                ctx.stroke()
            }
        }
    }

    // Which wedge was touched, and what it does on a tap and on being held
    tap(x, y, size) {
        const i = this.wedgeAt(x, y, size)
        if (i < 0) return null
        const wedge = this.list[i] ?? {}
        return {
            index: i,
            label: String(wedge.label ?? `Wedge ${i + 1}`),
            press: wedge.actions?.press ?? [],
            hold: wedge.actions?.hold ?? [],
            holdMs: Math.max(200, Number(this.record?.config?.holdMs) || 600),
        }
    }
}


registerDialApps('core', { wedges: WedgeDial })
