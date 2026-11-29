// A elite app. Its registered id stays 'galnet', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { GameApp } from '../../games/elite/_apps-base.js'

class GalnetApp extends GameApp {
    static title = 'Galnet'
    static description = 'The latest Galnet news; tap for the next article'
    build() {
        return this.game.galnet.map(a => ({ title: 'GALNET', subtitle: `${a.title} · ${a.date ?? ''}`, rows: [], text: a.body, short: a.title }))
    }
}

registerApps('elite', { 'galnet': GalnetApp })
