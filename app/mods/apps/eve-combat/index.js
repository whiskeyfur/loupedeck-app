// A eve app. Its registered id stays 'eve-combat', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { EveApp } from '../../games/eve/_apps-base.js'

class CombatApp extends EveApp {
    static title = 'EVE: Combat'
    static description = 'Damage per second in and out, and the latest hits (from the game log)'
    static live = true
    static empty = 'No combat yet'
    build() {
        const e = this.eve
        if (!e.hits.length) return []
        const last = [...e.hits].reverse().slice(0, 2)
        return [{
            title: e.inCombat() ? 'IN COMBAT' : 'COMBAT', subtitle: e.system ?? '',
            rows: [
                { label: 'Taking', value: `${e.dps('in')}/s`, short: `${e.dps('in')}`, note: 'damage per second, last 10 s' },
                { label: 'Dealing', value: `${e.dps('out')}/s`, note: 'damage per second, last 10 s' },
                ...last.map(h => ({ label: h.dir === 'in' ? `← ${h.who}` : `→ ${h.who}`, value: String(h.amount), note: `${h.weapon} ${h.quality}` })),
            ].slice(0, 3),
        }]
    }
}

registerApps('eve', { 'eve-combat': CombatApp })
