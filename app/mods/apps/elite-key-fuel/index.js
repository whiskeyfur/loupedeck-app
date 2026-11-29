// A elite app. Its registered id stays 'ed-fuel', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerButtonApps } from '../../../button-apps.js'
import { DisplayApp, HUD, fit, flag } from '../../games/elite/_button-base.js'

class FuelApp extends DisplayApp {
    static title = 'Fuel tank'
    static description = 'Display: main tank and reservoir, red when low, shows fuel scooping'
    static size = [1, 3] // dropped at this size; resize from min to max
    static min = [1, 2]
    static max = [4, 8]
    data() {
        const f = this.s?.Fuel, cap = this.g?.ship?.fuelCap
        return { main: f?.FuelMain ?? null, res: f?.FuelReservoir ?? null, cap: cap ?? null, low: flag(this.s, 19), scooping: flag(this.s, 11) }
    }
    draw(ctx, w, h, t) {
        const { main, res, cap, low, scooping } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        const pct = main != null && cap ? Math.max(0, Math.min(1, main / cap)) : null
        // Sizes from the short side; a wide block lays the tank on its side
        const u = Math.min(w, h), wide = w > h * 1.3
        const top = Math.max(14, u * 0.16), bottom = Math.max(14, u * 0.14), resH = Math.max(4, u * 0.05)
        const tx = wide ? w * 0.04 : w * 0.18, tw = wide ? w * 0.92 : w * 0.64
        const ty = top, th = h - top - bottom - resH * 2
        const fill = low ? '#ff3030' : scooping ? '#30d060' : t.main, lw = Math.max(2, Math.min(6, u * 0.03))
        ctx.strokeStyle = t.main; ctx.lineWidth = lw; ctx.strokeRect(tx, ty, tw, th)
        if (pct != null) {
            ctx.fillStyle = fill
            if (wide) ctx.fillRect(tx + lw, ty + lw, (tw - 2 * lw) * pct, th - 2 * lw)
            else ctx.fillRect(tx + lw, ty + lw + (th - 2 * lw) * (1 - pct), tw - 2 * lw, (th - 2 * lw) * pct)
        }
        // Reservoir (0.0-~1 t on most ships)
        const ry = ty + th + resH * 0.7
        ctx.fillStyle = t.dim; ctx.fillRect(tx, ry, tw, resH)
        if (res != null) { ctx.fillStyle = t.hot; ctx.fillRect(tx, ry, tw * Math.max(0, Math.min(1, res / 1.0)), resH) }
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillStyle = low ? '#ff3030' : t.hot
        const text = pct != null ? `${Math.round(pct * 100)}%` : '–'
        fit(ctx, text, HUD, Math.min(th * 0.5, tw * 0.4, 90), tw * 0.9); ctx.fillText(text, w / 2, ty + th / 2)
        ctx.fillStyle = t.main
        const sub = scooping ? 'SCOOPING' : low ? 'LOW FUEL' : main != null ? `${main.toFixed(1)} t` : 'FUEL'
        fit(ctx, sub, HUD, top * 0.75, w * 0.95, 'normal'); ctx.fillText(sub, w / 2, top / 2)
        fit(ctx, 'res 0.00', MONO, bottom * 0.7, w * 0.9, 'normal'); ctx.fillText(res != null ? `res ${res.toFixed(2)}` : 'res', w / 2, h - bottom / 2)
    }
}

registerButtonApps('elite', { 'ed-fuel': FuelApp })
