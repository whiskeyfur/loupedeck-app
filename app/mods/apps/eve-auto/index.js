// A eve app. Its registered id stays 'eve-auto', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { createApp } from '../../games/eve/_apps-base.js'

class EveAutoApp {
    static title = 'EVE: Auto (follows what you\'re doing)'
    static description = 'In combat → Combat · mining → Mining · otherwise System'
    static live = true
    index = 0
    constructor(shared) { this.shared = shared; this.apps = {}; this.current = null }
    get views() { return this.missing ?? this.apps[this.current]?.views ?? [{ title: 'EVE', subtitle: 'waiting for EVE', rows: [] }] }
    async update() {
        const e = this.shared.eve
        const wanted = e.inCombat() ? 'eve-combat' : e.minedLog.some(x => Date.now() - x.at < 120000) ? 'eve-mining' : 'eve-system'
        // Each of those is a mod of its own and may be switched off
        let id = null
        for (const want of [wanted, 'eve-system', 'eve-combat', 'eve-mining', 'eve-pilot', 'eve-server']) {
            if (this.apps[want]) { id = want; break }
            const made = createApp(want, this.shared)
            if (made) { this.apps[want] = made; id = want; break }
        }
        if (id !== this.current) { this.current = id; this.index = 0 }
        if (!id) { this.missing = [{ title: 'EVE', subtitle: 'no EVE app to show', rows: [], empty: 'Its apps are switched off in Settings → Mods' }]; return }
        this.missing = null
        const app = this.apps[id]
        await app.update()
        this.index = app.index
    }
    tap() { this.apps[this.current]?.tap(); this.index = this.apps[this.current]?.index ?? 0 }
}

registerApps('eve', { 'eve-auto': EveAutoApp })
