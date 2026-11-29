// A elite app. Its registered id stays 'carrier', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { GameApp, fmt, left } from '../../games/elite/_apps-base.js'

class CarrierApp extends GameApp {
    static title = 'Fleet carrier'
    static description = 'Your carrier: jump countdown, tritium and balance'
    static live = true
    build() {
        const c = this.game.carrier
        if (!c) return [{ title: 'FLEET CARRIER', subtitle: '', rows: [{ label: 'No carrier data', value: '', note: 'Open the carrier management screen once' }] }]
        const rows = []
        if (c.jump) rows.push({ label: 'Jump', value: left(c.jump.departure), short: left(c.jump.departure), note: `to ${c.jump.system}${c.jump.body ? ` (${c.jump.body})` : ''}` })
        rows.push({ label: 'Tritium', value: c.fuel != null ? `${c.fuel} t` : '?', short: `${c.fuel ?? '?'}t`, note: 'in the fuel tank' })
        rows.push({ label: 'Balance', value: c.balance != null ? fmt(c.balance) : '?', note: 'carrier bank' })
        return [{ title: (c.name ?? 'FLEET CARRIER').toUpperCase(), subtitle: c.callsign ?? '', rows }]
    }
}

registerApps('elite', { 'carrier': CarrierApp })
