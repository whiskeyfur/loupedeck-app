// Values the desktop itself can supply, named the way a game module names its
// own (modules/index.js): an id, a label, and a number when asked for one.
// They feed the bar strips (mods/apps/bars) and the "If value" action, and unlike
// a game module's they're there whatever is running.
//
// Each carries the range it normally moves in, so anything that draws it as a
// bar can offer sensible limits before the user sets their own. A value that
// has no natural ceiling (bytes a second, seconds of uptime) gives the span it
// is usually worth watching, not a true maximum -- the limits are editable.
import { systemStats } from './system-stats.js'
import { volume } from './volume.js'

const pct = (used, total) => total > 0 ? (100 * used) / total : null
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)

// id, label, where it comes from, and the range to offer as default limits
const CORE = [
    ['volume', 'Volume %', 'audio', 0, 100],
    ['cpu', 'CPU load %', 'stats', 0, 100],
    ['mem', 'Memory %', 'stats', 0, 100],
    ['swap', 'Swap %', 'stats', 0, 100],
    ['gpu', 'GPU load %', 'stats', 0, 100],
    ['vram', 'VRAM %', 'stats', 0, 100],
    ['disk', 'Disk used %', 'stats', 0, 100],
    ['cpuTemp', 'CPU temperature', 'stats', 20, 100],
    ['gpuTemp', 'GPU temperature', 'stats', 20, 100],
    ['diskTemp', 'Disk temperature', 'stats', 20, 80],
    ['coolant', 'Coolant temperature', 'stats', 20, 60],
    ['gpuPower', 'GPU power (W)', 'stats', 0, 450],
    ['netDown', 'Network down (B/s)', 'stats', 0, 12500000],
    ['netUp', 'Network up (B/s)', 'stats', 0, 12500000],
    ['load1', 'Load (1 min)', 'stats', 0, 8],
]

class CoreValues {
    id = 'core'
    name = 'Desktop'
    started = {} // source -> true, so a source only starts once something wants it

    get values() {
        return CORE.map(([id, label, , min, max]) => ({ id, label, min, max }))
    }

    hasValue(id) { return CORE.some(([v]) => v === id) }

    // The range a value normally moves in, for the editor's default limits
    rangeOf(id) {
        const row = CORE.find(([v]) => v === id)
        return row ? { min: row[3], max: row[4] } : { min: 0, max: 100 }
    }

    // Start whatever supplies this value, once. Nothing releases them: a bar
    // that's been asked for once is likely to be asked for again, and both
    // sources are a timer apiece.
    start(id) {
        const source = CORE.find(([v]) => v === id)?.[2]
        if (!source || this.started[source]) return
        this.started[source] = true
        if (source === 'stats') systemStats.use()
        if (source === 'audio') volume.use()
    }

    valueOf(id) {
        if (!this.hasValue(id)) return null
        this.start(id)
        const d = systemStats.data
        switch (id) {
        case 'volume': return num(volume.data.volume)
        case 'swap': return pct(d.swapUsed, d.swapTotal)
        case 'vram': return pct(d.gpuMemUsed, d.gpuMemTotal)
        // The three load averages arrive as one string; the first is the one
        // worth watching on a bar
        case 'load1': return num(Number(String(d.load ?? '').split(',')[0]))
        default: return num(d[id])
        }
    }
}

export const coreValues = new CoreValues()
