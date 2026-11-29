// A eve app. Its registered id stays 'eve-system', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { EveApp, secColor } from '../../games/eve/_apps-base.js'

class SystemApp extends EveApp {
    static title = 'EVE: System'
    static description = 'The system you\'re in: security, region, docked or in space'
    build() {
        const e = this.eve, s = e.sysInfo
        if (!e.system) return []
        return [{
            title: e.system.toUpperCase(), subtitle: s ? `${s.constellation} · ${s.region}` : '',
            rows: [
                { label: 'Security', value: s ? s.security.toFixed(1) : '?', short: s ? s.security.toFixed(1) : '?', note: s ? `${secColor(s.security)}-sec${e.isWormhole() ? ' · wormhole' : ''}` : '' },
                e.docked != null && { label: e.docked ? 'Docked' : 'In space', value: '', note: e.ship ? `${e.ship.type} · ${e.ship.ship_name}` : '' },
                e.character && { label: 'Pilot', value: '', note: e.character },
            ].filter(Boolean),
        }]
    }
}

registerApps('eve', { 'eve-system': SystemApp })
