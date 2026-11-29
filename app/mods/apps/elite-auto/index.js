// A elite app. Its registered id stays 'auto', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { createApp } from '../../games/elite/_apps-base.js'

class AutoApp {
    static title = 'Auto (follows what you\'re doing)'
    static description = 'Wanted → Crime · docked → Market · route plotted → Route · in the SRV or on foot → Exploration · missions active → Missions · otherwise Ship'
    static live = true
    index = 0
    constructor(shared) {
        this.shared = shared
        this.apps = {}
        this.current = null
    }
    get views() { return this.missing ?? this.apps[this.current]?.views ?? [{ title: 'AUTO', subtitle: 'waiting for Elite', rows: [] }] }
    choose() {
        const g = this.shared.game, ctx = g.elite?.contexts ?? []
        if (g.wanted()) return 'crime'
        if (g.docked) return 'market'
        if (g.route.length) return 'route'
        if (ctx.includes('srv') || ctx.includes('foot') || ctx.includes('gui.fss') || ctx.includes('gui.saa')) return 'exploration'
        if (Object.keys(g.missions).length) return 'missions'
        return 'ship'
    }
    // Auto picks another app by name, and that app is a mod of its own that
    // may be switched off or not installed. Fall through to the next one that
    // is there, and say so plainly if none of them are.
    pick() {
        const wanted = [this.choose(), 'ship', 'market', 'route', 'crime', 'exploration', 'missions']
        for (const id of wanted) {
            if (this.apps[id]) return id
            const made = createApp(id, this.shared)
            if (made) { this.apps[id] = made; return id }
        }
        return null
    }

    async update() {
        const id = this.pick()
        if (id !== this.current) { this.current = id; this.index = 0 }
        if (!id) {
            this.missing = [{ title: 'AUTO', subtitle: 'no Elite app to show', rows: [], empty: 'Its apps are switched off in Settings → Mods' }]
            return
        }
        this.missing = null
        const app = this.apps[id]
        await app.update()
        this.index = app.index
    }
    tap() { this.apps[this.current]?.tap(); this.index = this.apps[this.current]?.index ?? 0 }
}

registerApps('elite', { 'auto': AutoApp })
