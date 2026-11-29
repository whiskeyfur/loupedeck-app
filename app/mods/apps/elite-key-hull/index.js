// A elite app. Its registered id stays 'ed-hull', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerButtonApps } from '../../../button-apps.js'
import { DisplayApp, HUD, fit, flag } from '../../games/elite/_button-base.js'

class HullApp extends DisplayApp {
    static title = 'Hull & shields'
    static description = 'Display: hull integrity gauge, shields up or down'
    static size = [2, 2] // dropped at this size; resize from min to max
    static min = [1, 1]
    static max = [6, 6]
    data() { return { hull: this.g?.hullPercent?.() ?? null, shields: flag(this.s, 3) } }
    draw(ctx, w, h, t) {
        const { hull, shields } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.38
        ctx.lineWidth = Math.max(3, r * 0.1)
        ctx.strokeStyle = t.dim; ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke()
        if (hull != null) {
            ctx.strokeStyle = hull < 30 ? '#ff3030' : hull < 60 ? '#ffb000' : t.main
            ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * hull / 100)); ctx.stroke()
        }
        ctx.lineWidth = Math.max(2, r * 0.05)
        ctx.strokeStyle = shields ? '#5fc8ff' : '#5a1010'
        ctx.beginPath(); ctx.arc(cx, cy, r * 1.22, 0, Math.PI * 2); ctx.stroke()
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = t.hot
        const text = hull != null ? `${Math.round(hull)}%` : '–'
        fit(ctx, text, HUD, r * 0.6, r * 1.4); ctx.fillText(text, cx, cy)
        ctx.fillStyle = shields ? '#5fc8ff' : '#ff4040'
        fit(ctx, shields ? 'SHIELDS' : 'NO SHIELDS', HUD, r * 0.22, r * 1.6); ctx.fillText(shields ? 'SHIELDS' : 'NO SHIELDS', cx, cy + r * 0.62)
        ctx.fillStyle = t.main; fit(ctx, 'HULL', HUD, r * 0.22, r); ctx.fillText('HULL', cx, cy - r * 0.55)
    }
}

registerButtonApps('elite', { 'ed-hull': HullApp })
