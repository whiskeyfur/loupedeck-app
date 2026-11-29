// A elite app. Its registered id stays 'ed-lights', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerButtonApps } from '../../../button-apps.js'
import { DisplayApp, HUD, LAMPS, fit, flag } from '../../games/elite/_button-base.js'

class StatusLightsApp extends DisplayApp {
    static title = 'Status lights'
    static description = 'Display: gear, hardpoints, scoop, lights, silent running, FA off, mass lock, FSD, heat, danger…'
    static size = [4, 3] // dropped at this size; resize from min to max
    static min = [2, 2]
    static max = [8, 8]
    data() { return { on: LAMPS.map(([, bit]) => flag(this.s, bit)), any: Boolean(this.s?.Flags) } }
    draw(ctx, w, h, t) {
        const { on } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        // The lamp grid that best suits the block: lamps about twice as wide as tall
        let cols = 1, best = Infinity
        for (let c = 1; c <= LAMPS.length; c++) {
            const r = Math.ceil(LAMPS.length / c), bad = Math.abs(Math.log((w / c) / (h / r) / 2)) + (c * r - LAMPS.length) * 0.05
            if (bad < best) { best = bad; cols = c }
        }
        const rows = Math.ceil(LAMPS.length / cols)
        const cw = w / cols, ch = h / rows
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        LAMPS.forEach(([label, , color], i) => {
            const x = (i % cols) * cw, y = Math.floor(i / cols) * ch, lit = on[i]
            ctx.fillStyle = lit ? color : '#11161b'
            ctx.globalAlpha = lit ? 0.85 : 1
            ctx.fillRect(x + cw * 0.06, y + ch * 0.1, cw * 0.88, ch * 0.8)
            ctx.globalAlpha = 1
            ctx.strokeStyle = lit ? color : t.dim; ctx.lineWidth = 2
            ctx.strokeRect(x + cw * 0.06, y + ch * 0.1, cw * 0.88, ch * 0.8)
            ctx.fillStyle = lit ? '#05070a' : t.dim
            fit(ctx, label, HUD, Math.min(ch * 0.32, cw * 0.22, 44), cw * 0.8)
            ctx.fillText(label, x + cw / 2, y + ch / 2)
        })
    }
}

registerButtonApps('elite', { 'ed-lights': StatusLightsApp })
