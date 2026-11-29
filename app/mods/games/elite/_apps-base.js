// Elite Dangerous microapps: market, route, exploration, missions, materials,
// ship, fleet carrier, Galnet, crime, and Auto (picks one by situation).
import { fmt, pretty, ago, createApp } from '../../../microapps.js'


// Apps over the game-state tracker (game-state.js). Each builds its views
// from `this.game`; `live` apps are redrawn every few seconds (countdowns).
export class GameApp {
    views = [{ title: 'WAITING', subtitle: 'for Elite', rows: [] }]
    index = 0
    constructor(shared) {
        this.game = shared.game
        this.settings = shared.settings
        this.market = shared.market
    }
    tap() { this.index = (this.index + 1) % this.views.length }
    async update() {
        const views = await this.build()
        this.views = views?.length ? views : [{ title: this.constructor.title.toUpperCase(), subtitle: this.game.system ?? 'waiting for Elite', rows: [], empty: this.constructor.empty ?? 'Nothing to show' }]
        this.index %= this.views.length
    }
}

export const SCOOPABLE = /^[KGBFOAM]/
export const left = iso => {
    const ms = Date.parse(iso) - Date.now()
    if (!(ms > 0)) return 'expired'
    const h = Math.floor(ms / 3.6e6), m = Math.floor(ms / 6e4) % 60
    return h >= 48 ? `${Math.floor(h / 24)}d` : h ? `${h}h ${m}m` : `${m}m ${Math.floor(ms / 1000) % 60}s`
}


export const fuelLine = g => g.fuelPercent() != null ? `fuel ${Math.round(g.fuelPercent())}% (${g.fuel.FuelMain.toFixed(1)} t)` : ''








// Picks the app that fits what you're doing right now

// Passed through so an app mod imports from one place
export { ago, createApp, fmt, pretty }
