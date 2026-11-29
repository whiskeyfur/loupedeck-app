// A elite app. Its registered id stays 'exploration', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { GameApp, fmt } from '../../games/elite/_apps-base.js'

class ExplorationApp extends GameApp {
    static title = 'Exploration'
    static description = 'System scan progress, the most valuable bodies, and biological signals'
    build() {
        const g = this.game
        if (!g.system) return []
        const bodies = Object.values(g.bodies).filter(b => b.value)
        const top = [...bodies].sort((a, b) => b.value - a.value).slice(0, 3)
        const found = Object.values(g.bodies).filter(b => b.planetClass || b.star).length
        const short = name => name.startsWith(g.system) ? name.slice(g.system.length).trim() || name : name
        const views = [{
            title: `SCAN · ${g.system.toUpperCase()}`, subtitle: g.bodyCount != null ? `${found} of ${g.bodyCount} bodies scanned${g.allFound ? ' · system complete' : ''}` : 'Honk (discovery scan) to count the bodies',
            rows: top.map(b => ({ label: short(b.name), value: fmt(b.value), short: fmt(b.value), note: `${b.star ? `${b.starType} star` : b.planetClass}${b.terraformable ? ' · terraformable' : ''}${b.discovered ? '' : ' · first discovery'}${b.mapped ? ' · mapped' : b.star ? '' : ' · map it for ×4'}` })),
            empty: 'Nothing scanned yet', footer: `system value ~${fmt(g.systemValue())} cr (estimate)`,
        }]
        const bio = Object.values(g.bodies).filter(b => b.bio > 0)
        if (bio.length || g.organics.length) views.push({
            title: `BIO · ${bio.reduce((n, b) => n + b.bio, 0)} SIGNALS`, subtitle: g.system,
            rows: [...g.organics.filter(o => o.scans < 3).map(o => ({ label: o.species, value: `${o.scans}/3`, short: `${o.scans}/3`, note: `${short(o.body)} · ${o.genus} · keep sampling` })),
                ...bio.map(b => ({ label: short(b.name), value: `${b.bio} bio`, short: `${b.bio}`, note: `${g.organics.filter(o => o.body === b.name && o.scans >= 3).length} analysed` }))].slice(0, 3),
            footer: `${g.organics.filter(o => o.scans >= 3).length} species analysed here`,
        })
        return views
    }
}

registerApps('elite', { 'exploration': ExplorationApp })
