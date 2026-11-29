// A eve app. Its registered id stays 'eve-server', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { EveApp, fmt } from '../../games/eve/_apps-base.js'

class ServerApp extends EveApp {
    static title = 'EVE: Server'
    static description = 'Tranquility status and players online'
    static live = true
    build() {
        const s = this.eve.server
        if (!s) return []
        return [{ title: 'TRANQUILITY', subtitle: s.vip ? 'VIP mode' : 'online', rows: [{ label: 'Players', value: fmt(s.players), short: fmt(s.players), note: `since ${new Date(s.start_time).toLocaleString()}` }, { label: 'Version', value: '', note: s.server_version }] }]
    }
}

registerApps('eve', { 'eve-server': ServerApp })
