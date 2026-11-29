// A eve app. Its registered id stays 'eve-mining', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { EveApp, fmt } from '../../games/eve/_apps-base.js'

class MiningApp extends EveApp {
    static title = 'EVE: Mining'
    static description = 'Units mined this session and per minute (from the game log)'
    static live = true
    static empty = 'Nothing mined yet'
    build() {
        const e = this.eve
        if (!e.mined) return []
        const lastMin = e.minedLog.filter(x => Date.now() - x.at < 60000).reduce((n, x) => n + x.amount, 0)
        const byOre = {}
        for (const x of e.minedLog) byOre[x.ore] = (byOre[x.ore] ?? 0) + x.amount
        return [{
            title: 'MINING', subtitle: e.system ?? '',
            rows: [
                { label: 'Session', value: fmt(e.mined), short: fmt(e.mined), note: 'units mined since the app started' },
                { label: 'Last minute', value: fmt(lastMin), note: 'units' },
                ...Object.entries(byOre).sort((a, b) => b[1] - a[1]).slice(0, 1).map(([ore, n]) => ({ label: ore, value: fmt(n), note: 'last 10 minutes' })),
            ],
        }]
    }
}

registerApps('eve', { 'eve-mining': MiningApp })
