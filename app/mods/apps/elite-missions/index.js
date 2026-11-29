// A elite app. Its registered id stays 'missions', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { GameApp, fmt, left } from '../../games/elite/_apps-base.js'

class MissionsApp extends GameApp {
    static title = 'Missions'
    static description = 'Active missions: destination and time left, flagged when you\'re there'
    static live = true
    static empty = 'No active missions'
    build() {
        const g = this.game
        const list = Object.values(g.missions).sort((a, b) => (Date.parse(a.expiry) || 9e15) - (Date.parse(b.expiry) || 9e15))
        if (!list.length) return [{ title: 'MISSIONS', subtitle: g.system ?? '', rows: [{ label: 'No active missions', value: '', note: '' }] }]
        const views = []
        for (let i = 0; i < list.length; i += 3) views.push({
            title: `MISSIONS · ${list.length} ACTIVE`, subtitle: g.system ? `you're in ${g.system}` : '',
            rows: list.slice(i, i + 3).map(m => ({ label: m.name.replace(/^Mission_|_name$/gi, '').replace(/_/g, ' '), value: m.expiry ? left(m.expiry) : '', short: m.destSystem === g.system ? 'HERE' : (m.expiry ? left(m.expiry) : ''), note: `${m.destSystem === g.system ? '★ HERE · ' : ''}${m.destStation ? `${m.destStation}, ` : ''}${m.destSystem ?? 'destination unknown'}${m.reward ? ` · ${fmt(m.reward)} cr` : ''}` })),
        })
        return views
    }
}

registerApps('elite', { 'missions': MissionsApp })
