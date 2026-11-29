// The clock microapp: the time and the date, on whatever surface it's given.
import { registerApps } from '../../../microapps.js'

class ClockApp {
    static title = 'Clock'
    static description = 'Local time and date'
    static live = true
    index = 0
    views = []
    async update() {
        const d = new Date()
        this.views = [{ title: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), subtitle: d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), rows: [], short: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }]
    }
    tap() {}
}

registerApps('core', { clock: ClockApp })
