// A elite app. Its registered id stays 'materials', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { GameApp, pretty } from '../../games/elite/_apps-base.js'

class MaterialsApp extends GameApp {
    static title = 'Materials'
    static description = 'Materials below the targets you set (set targets in Apps), lowest first'
    build() {
        const g = this.game, targets = this.settings.get('materialTargets') ?? {}
        const below = Object.entries(targets).map(([name, target]) => ({ m: g.materials[name] ?? { name, label: name, count: 0, category: '' }, target }))
            .filter(x => x.m.count < x.target).sort((a, b) => a.m.count / a.target - b.m.count / b.target)
        if (!Object.keys(targets).length) return [{ title: 'MATERIALS', subtitle: `${Object.keys(g.materials).length} kinds in stock`, rows: [{ label: 'No targets set', value: '', note: 'Set targets under Apps → Materials' }] }]
        if (!below.length) return [{ title: 'MATERIALS', subtitle: 'all targets met', rows: [{ label: '✓ Stocked up', value: '', note: `${Object.keys(targets).length} targets` }] }]
        const views = []
        for (let i = 0; i < below.length; i += 3) views.push({
            title: `MATERIALS · ${below.length} LOW`, subtitle: 'below your targets',
            rows: below.slice(i, i + 3).map(({ m, target }) => ({ label: pretty(m.label), value: `${m.count}/${target}`, short: `${m.count}/${target}`, note: `${m.category ? `${m.category} · ` : ''}need ${target - m.count} more` })),
        })
        return views
    }
}

registerApps('elite', { 'materials': MaterialsApp })
