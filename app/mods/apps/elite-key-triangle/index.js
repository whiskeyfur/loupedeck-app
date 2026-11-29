// A elite app. Its registered id stays 'ed-triangle', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerButtonApps } from '../../../button-apps.js'
import { DisplayApp, HUD, fit, flag } from '../../games/elite/_button-base.js'

class PowerTriangleApp extends DisplayApp {
    static title = 'Power triangle'
    static description = 'Display: SYS / ENG / WEP as a triangle, the shields as a ring around it'
    static size = [3, 3] // dropped at this size; resize from min to max
    static min = [2, 2]
    static max = [8, 8]
    data() { return { pips: this.s?.Pips ?? null, shields: flag(this.s, 3), ship: flag(this.s, 24) } }
    draw(ctx, w, h, t) {
        const { pips, shields } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        const cx = w / 2, cy = h * 0.5, r = Math.min(w, h) * 0.3
        // Shields ring
        ctx.lineWidth = Math.max(2, r * 0.06)
        ctx.strokeStyle = shields ? '#5fc8ff' : '#5a1010'
        ctx.setLineDash(shields ? [] : [r * 0.12, r * 0.1])
        ctx.beginPath(); ctx.arc(cx, cy, r * 1.18, 0, Math.PI * 2); ctx.stroke()
        ctx.setLineDash([])
        // Triangle: ENG at the top, SYS bottom left, WEP bottom right
        const P = [[cx - r * 0.87, cy + r * 0.5], [cx, cy - r], [cx + r * 0.87, cy + r * 0.5]]
        ctx.strokeStyle = t.main; ctx.lineWidth = Math.max(1.5, r * 0.03)
        ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke()
        ctx.strokeStyle = t.dim; ctx.lineWidth = 1
        for (let k = 1; k < 4; k++) {
            const f = k / 4, m = (a, b) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
            ;[[0, 1, 2], [1, 2, 0], [2, 0, 1]].forEach(([a, b, c]) => { const p = m(P[a], P[b]), q = m(P[a], P[c]); ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q); ctx.stroke() })
        }
        const names = ['SYS', 'ENG', 'WEP'], colors = ['#3a8cff', '#ffb000', '#ff4040']
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        P.forEach(([x, y], i) => {
            ctx.fillStyle = colors[i]
            fit(ctx, `${names[i]} ${pips ? pips[i] / 2 : '–'}`, HUD, r * 0.26, r * 0.9)
            // A backing in the background colour, so the ring doesn't run through the text
            ctx.strokeStyle = t.bg; ctx.lineWidth = Math.max(3, r * 0.09); ctx.lineJoin = 'round'
            ctx.strokeText(`${names[i]} ${pips ? pips[i] / 2 : '–'}`, x + (i === 1 ? 0 : (i ? 1 : -1) * r * 0.05), y + (i === 1 ? -r * 0.2 : r * 0.24))
            ctx.fillText(`${names[i]} ${pips ? pips[i] / 2 : '–'}`, x + (i === 1 ? 0 : (i ? 1 : -1) * r * 0.05), y + (i === 1 ? -r * 0.2 : r * 0.24))
        })
        if (pips) {
            const tot = pips[0] + pips[1] + pips[2] || 1
            const x = (P[0][0] * pips[0] + P[1][0] * pips[1] + P[2][0] * pips[2]) / tot
            const y = (P[0][1] * pips[0] + P[1][1] * pips[1] + P[2][1] * pips[2]) / tot
            ctx.fillStyle = t.hot
            ctx.beginPath(); ctx.arc(x, y, Math.max(4, r * 0.08), 0, Math.PI * 2); ctx.fill()
            ctx.strokeStyle = t.main; ctx.lineWidth = 2; ctx.stroke()
        }
        ctx.fillStyle = shields ? '#5fc8ff' : '#ff4040'
        fit(ctx, shields ? 'SHIELDS UP' : 'SHIELDS DOWN', HUD, h * 0.07, w * 0.8)
        ctx.fillText(shields ? 'SHIELDS UP' : 'SHIELDS DOWN', cx, h * 0.95)
        if (!pips) { ctx.fillStyle = t.dim; fit(ctx, 'no ship data', MONO, h * 0.06, w * 0.6, 'normal'); ctx.fillText('no ship data', cx, cy) }
    }
}

registerButtonApps('elite', { 'ed-triangle': PowerTriangleApp })
