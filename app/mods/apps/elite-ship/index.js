// A elite app. Its registered id stays 'ship', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { GameApp, fmt, fuelLine } from '../../games/elite/_apps-base.js'

class ShipApp extends GameApp {
    static title = 'Ship'
    static description = 'Hull, fuel, cargo hold, jump range and rebuy for your current ship'
    build() {
        const g = this.game, s = g.ship
        if (!s.type) return []
        return [{
            title: (s.name || s.type).toUpperCase(), subtitle: `${s.type}${s.ident ? ` · ${s.ident}` : ''}`,
            rows: [
                { label: 'Hull', value: g.hullPercent() != null ? `${Math.round(g.hullPercent())}%` : '?', short: `${Math.round(g.hullPercent() ?? 0)}%`, note: `rebuy ${s.rebuy ? fmt(s.rebuy) : '?'} cr` },
                { label: 'Fuel', value: g.fuelPercent() != null ? `${Math.round(g.fuelPercent())}%` : '?', note: fuelLine(g) + (s.maxJump ? ` · jump ${s.maxJump.toFixed(1)} ly` : '') },
                { label: 'Cargo', value: s.cargoCap ? `${g.cargoCount}/${s.cargoCap}` : `${g.cargoCount}`, note: g.cargo.length ? g.cargo.slice(0, 3).map(c => `${c.label} ${c.count}`).join(' · ') : 'hold empty' },
            ],
        }]
    }
}

registerApps('elite', { 'ship': ShipApp })
