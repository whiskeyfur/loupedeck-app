// Only useful on a phone or tablet, which reports which way it's held.
import { registerApps } from '../../../microapps.js'

// Which way a phone or tablet is turned, as the device reports it: angle,
// portrait or landscape, upside down, screen size, and which profile it's on
class OrientationApp {
    static title = 'Device orientation'
    static description = 'Which way a phone or tablet is turned (angle, screen size, profile in use)'
    static live = true
    index = 0
    views = []
    constructor(shared) { this.shared = shared }
    async update() {
        const d = this.shared.device?.()
        if (!d?.screen) {
            this.views = [{ title: 'ORIENTATION', subtitle: d?.web ? 'waiting for the device' : 'only phones and tablets report this', rows: [], short: '—' }]
            return
        }
        const { w, h, angle = 0, dpr = 1 } = d.screen
        const way = w > h ? 'Landscape' : 'Portrait'
        const flipped = angle === 180 || angle === 270
        const arrow = { 0: '↑', 90: '←', 180: '↓', 270: '→' }[angle] ?? '?'
        this.views = [{
            title: `${arrow} ${way.toUpperCase()}${flipped ? ' (FLIPPED)' : ''}`, subtitle: d.name, short: `${angle}°`,
            rows: [
                { label: 'Angle', value: `${angle}°`, short: `${angle}°`, note: 'from the natural way up' },
                { label: 'Screen', value: `${Math.round(w)} × ${Math.round(h)}`, note: `${Math.round(w * dpr)} × ${Math.round(h * dpr)} pixels` },
                { label: 'Profile', value: d.orientation ?? '?', note: 'each orientation has its own pages' },
            ],
        }]
    }
    tap() {}
}

registerApps('core', { orientation: OrientationApp })
