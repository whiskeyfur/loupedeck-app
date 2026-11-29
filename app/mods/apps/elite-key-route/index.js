// A elite app. Its registered id stays 'ed-route', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerButtonApps } from '../../../button-apps.js'
import { DisplayApp, HUD, SCOOPABLE, STAR_COLORS, fit } from '../../games/elite/_button-base.js'

class RouteMapApp extends DisplayApp {
    static title = 'Route map'
    static description = 'Display: the jumps ahead, star classes, where you can scoop fuel, jumps left'
    static size = [6, 2] // dropped at this size; resize from min to max
    static min = [3, 1]
    static max = [14, 6]
    data() { return { system: this.g?.system ?? null, route: (this.g?.route ?? []).map(r => [r.system, r.starClass]) } }
    draw(ctx, w, h, t) {
        const { system, route } = this.data()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        ctx.textBaseline = 'middle'
        // Header sized to the block's short side, so it's neither lost on a
        // big block nor crowding a small one
        const u = Math.min(w, h)
        const head = Math.max(14, Math.min(u * 0.22, 44))
        ctx.fillStyle = t.main
        const title = route.length ? `ROUTE · ${route.length} JUMP${route.length === 1 ? '' : 'S'}` : 'NO ROUTE PLOTTED'
        ctx.textAlign = 'left'; fit(ctx, title, HUD, head * 0.75, w * 0.6); ctx.fillText(title, w * 0.02, head / 2)
        if (route.length) { ctx.textAlign = 'right'; ctx.fillStyle = t.hot; const dest = route[route.length - 1][0]; fit(ctx, dest, HUD, head * 0.6, w * 0.38, 'normal'); ctx.fillText(dest, w * 0.98, head / 2) }
        const foot = Math.max(12, Math.min(u * 0.1, 26))
        const all = [[system ?? '?', null], ...route]
        // Tall blocks list the jumps down the side; wide ones run left to right
        const tall = h > w * 0.75
        const room = (tall ? h - head - foot : w) 
        const pitch = tall ? Math.max(34, Math.min(90, w * 0.35)) : Math.max(70, Math.min(170, (h - head) * 0.9))
        const stops = all.slice(0, Math.max(2, Math.floor(room / pitch)))
        const step = room / stops.length
        const star = (x, y, cls, i, rad) => {
            ctx.fillStyle = i === 0 ? t.main : STAR_COLORS[cls?.[0]] ?? '#888'
            ctx.beginPath(); ctx.arc(x, y, i === 0 ? rad * 0.8 : rad, 0, Math.PI * 2); ctx.fill()
            if (cls && SCOOPABLE.test(cls)) { ctx.strokeStyle = '#30d060'; ctx.lineWidth = Math.max(2, rad * 0.25); ctx.beginPath(); ctx.arc(x, y, rad * 1.5, 0, Math.PI * 2); ctx.stroke() }
        }
        ctx.strokeStyle = t.dim; ctx.lineWidth = Math.max(2, u * 0.02)
        if (tall) {
            const x = Math.min(w * 0.16, 40), y0 = head + step / 2
            const rad = Math.max(4, Math.min(step * 0.2, w * 0.07, 24))
            ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + step * (stops.length - 1)); ctx.stroke()
            stops.forEach(([name, cls], i) => {
                const y = y0 + step * i
                star(x, y, cls, i, rad)
                const tx = x + rad * 2 + 6, tw = w - tx - 4, size = Math.min(step * 0.42, 30)
                ctx.textAlign = 'left'; ctx.fillStyle = i === 0 ? t.main : t.hot
                const label = i === 0 ? 'HERE' : name
                fit(ctx, label, HUD, size, tw * (cls ? 0.78 : 1), 'normal'); ctx.fillText(label, tx, y)
                if (cls) { ctx.textAlign = 'right'; fit(ctx, cls, MONO, size * 0.8, tw * 0.2, 'normal'); ctx.fillText(cls, w - 4, y) }
            })
        } else {
            const band = h - head - foot, y = head + band * 0.48
            const rad = Math.max(4, Math.min(step * 0.16, band * 0.14, 24))
            ctx.beginPath(); ctx.moveTo(step / 2, y); ctx.lineTo(step * (stops.length - 0.5), y); ctx.stroke()
            stops.forEach(([name, cls], i) => {
                const x = step * (i + 0.5)
                star(x, y, cls, i, rad)
                ctx.textAlign = 'center'
                ctx.fillStyle = i === 0 ? t.main : t.hot
                const size = Math.min(band * 0.2, step * 0.2, 30)
                if (cls) { fit(ctx, cls, MONO, size * 0.9, step * 0.9, 'normal'); ctx.fillText(cls, x, Math.min(y + rad * 1.5 + size, h - foot - size * 0.4)) }
                const label = i === 0 ? 'HERE' : name
                fit(ctx, label, HUD, size, step * 0.94, 'normal')
                ctx.fillText(label, x, Math.max(head + size * 0.6, y - rad * 1.5 - size * 0.7))
            })
        }
        ctx.textAlign = 'left'; ctx.fillStyle = '#30d060'
        fit(ctx, '◯ scoopable', MONO, foot * 0.7, w * 0.5, 'normal'); ctx.fillText('◯ scoopable', w * 0.02, h - foot / 2)
    }
}

registerButtonApps('elite', { 'ed-route': RouteMapApp })
