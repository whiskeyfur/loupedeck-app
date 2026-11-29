// A eve app. Its registered id stays 'eve-jita', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { EveApp, fmt } from '../../games/eve/_apps-base.js'

class JitaApp extends EveApp {
    static title = 'EVE: Jita prices'
    static description = 'Best sell and buy in Jita 4-4 for the items you watch (set them in Modules)'
    async build() {
        const items = (this.settings.get('eve')?.watch ?? ['Tritanium', 'Skill Extractor', 'Large Skill Injector']).slice(0, 6)
        const prices = (await Promise.all(items.map(i => this.eve.esi.jita(i).catch(() => null)))).filter(Boolean)
        const views = []
        for (let i = 0; i < prices.length; i += 3) views.push({
            title: 'JITA 4-4', subtitle: 'best sell / buy, ISK',
            rows: prices.slice(i, i + 3).map(p => ({ label: p.name, value: p.sell != null ? fmt(p.sell) : '—', short: p.sell != null ? fmt(p.sell) : '—', note: `buy ${p.buy != null ? fmt(p.buy) : '—'}` })),
        })
        return views
    }
}

registerApps('eve', { 'eve-jita': JitaApp })
