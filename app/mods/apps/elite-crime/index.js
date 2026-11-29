// A elite app. Its registered id stays 'crime', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { GameApp, fmt } from '../../games/elite/_apps-base.js'

class CrimeApp extends GameApp {
    static title = 'Crime'
    static description = 'Your legal status here, fines and bounties, and the nearest Interstellar Factors'
    async build() {
        const g = this.game
        if (!g.system) return []
        const rows = [{ label: 'Status', value: g.legal.toUpperCase(), short: g.legal.toUpperCase(), note: g.wanted() ? 'you are wanted or fined here' : 'clean in this system' }]
        for (const c of g.crimes.slice(0, 1)) rows.push({ label: c.faction, value: fmt(c.bounty || c.fine), note: `${c.bounty ? 'bounty' : 'fine'} · ${c.crime}` })
        const f = await g.factors()
        if (f) rows.push({ label: 'Interstellar Factors', value: `${Math.round(f.distance)} ly`, note: `${f.station}, ${f.system} · ${Math.round(f.ls)} ls from star` })
        return [{ title: `LEGAL · ${g.system.toUpperCase()}`, subtitle: '', rows }]
    }
}

registerApps('elite', { 'crime': CrimeApp })
