// A eve app. Its registered id stays 'eve-pilot', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { EveApp, fmt } from '../../games/eve/_apps-base.js'

class PilotApp extends EveApp {
    static title = 'EVE: Pilot'
    static description = 'Wallet, ship and skill queue for each logged-in character (tap to flip; needs the EVE login in Games)'
    static live = true
    build() {
        const e = this.eve
        const logged = e.esi.characters().map(c => e.pilotNamed(c.name, c.id))
        if (!logged.length) return [{ title: 'PILOT', subtitle: '', rows: [{ label: 'Not logged in', value: '', note: 'Log in with EVE under Games' }] }]
        const fmtLeft = ms => ms == null ? '' : ms > 864e5 ? `${Math.floor(ms / 864e5)}d ${Math.floor(ms / 3.6e6) % 24}h` : `${Math.floor(ms / 3.6e6)}h ${Math.floor(ms / 6e4) % 60}m`
        // The followed character first
        logged.sort((a, b) => (b === e.pilot) - (a === e.pilot))
        return logged.map(p => {
            const q = p.skillQueue[0]
            const left = q?.finish_date ? Math.max(0, Date.parse(q.finish_date) - Date.now()) : null
            return {
                title: p.name.toUpperCase(), subtitle: [p.online ? 'online' : p.online === false ? 'offline' : '', p.ship ? `${p.ship.type} · ${p.ship.ship_name}` : '', p.system ?? ''].filter(Boolean).join(' · '),
                rows: [
                    { label: 'Wallet', value: p.wallet != null ? fmt(Math.round(p.wallet)) : '?', short: p.wallet != null ? fmt(Math.round(p.wallet)) : '?', note: 'ISK' },
                    q && { label: q.name, value: fmtLeft(left), note: `training to level ${q.finished_level}` },
                    !q && { label: 'Skill queue', value: 'empty', note: 'nothing training' },
                    p.skillQueue[1] && { label: p.skillQueue[1].name, value: '', note: `next, to level ${p.skillQueue[1].finished_level}` },
                ].filter(Boolean),
            }
        })
    }
}

registerApps('eve', { 'eve-pilot': PilotApp })
