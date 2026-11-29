// EVE Online microapps: system, combat, mining, Jita prices, pilot (needs
// EVE login), server, and Auto (picks one by situation).
import { fmt, createApp } from '../../../microapps.js'

export const secColor = s => s >= 0.45 ? 'high' : s > 0 ? 'low' : 'null'

export class EveApp {
    views = []
    index = 0
    constructor(shared) { this.eve = shared.eve; this.settings = shared.settings }
    tap() { this.index = (this.index + 1) % Math.max(1, this.views.length) }
    async update() {
        this.views = (await this.build()) ?? []
        if (!this.views.length) this.views = [{ title: this.constructor.title.toUpperCase(), subtitle: 'waiting for EVE', rows: [], empty: this.constructor.empty ?? 'Start EVE and this fills in' }]
        this.index %= this.views.length
    }
}

// Passed through so an app mod imports from one place
export { createApp, fmt }
