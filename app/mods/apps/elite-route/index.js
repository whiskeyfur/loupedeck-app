// A elite app. Its registered id stays 'route', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { GameApp, SCOOPABLE, fuelLine } from '../../games/elite/_apps-base.js'

class RouteApp extends GameApp {
    static title = 'Route'
    static description = 'Next jumps on your plotted route, and whether each star can be fuel-scooped'
    static empty = 'No route plotted'
    build() {
        const g = this.game
        if (!g.route.length) return [{ title: 'ROUTE', subtitle: g.system ?? 'waiting for Elite', rows: [{ label: 'No route plotted', value: '', note: 'Plot a route in the galaxy map' }], footer: fuelLine(g) }]
        const rows = g.route.slice(0, 3).map((r, i) => ({ label: r.system, value: SCOOPABLE.test(r.starClass) ? 'SCOOP' : r.starClass, short: SCOOPABLE.test(r.starClass) ? 'SCOOP' : r.starClass, note: `${i === 0 ? 'next jump' : `jump ${i + 1}`} · star class ${r.starClass}${SCOOPABLE.test(r.starClass) ? ' · fuel star' : ' · not scoopable'}` }))
        const scoopIn = g.route.findIndex(r => SCOOPABLE.test(r.starClass))
        return [{ title: `ROUTE · ${g.route.length} JUMP${g.route.length > 1 ? 'S' : ''} LEFT`, subtitle: `to ${g.route[g.route.length - 1].system}`, rows, footer: `${fuelLine(g)}${scoopIn >= 0 ? ` · next fuel star in ${scoopIn + 1} jump${scoopIn ? 's' : ''}` : ' · no fuel stars ahead'}` }]
    }
}

registerApps('elite', { 'route': RouteApp })
