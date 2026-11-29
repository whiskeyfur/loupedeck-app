// A elite app. Its registered id stays 'ed-power', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerButtonApps } from '../../../button-apps.js'
import { COLS } from '../../games/elite/_button-base.js'

class PowerApp {
    static title = 'Power distribution'
    static description = 'SYS / ENG / WEP pips from the game; press to divert power, RST to balance'
    static min = [4, 1]
    static max = [4, 4]
    static live = true
    static touchActions = false // each column already diverts power

    constructor(record, shared) {
        this.record = record
        this.shared = shared
    }

    pips() {
        const p = this.shared.status?.status?.Pips
        return Array.isArray(p) && p.length === 3 ? p : null
    }

    // Slot i: column i % 4, row floor(i / 4) (row 0 at the top)
    state(i) {
        const col = i % 4, row = Math.floor(i / 4), rows = this.record.rows
        const c = COLS[col], pips = this.pips()
        const base = { bg: '#0b0f13', fg: '#e8eef3', font: 'narrow', bold: true, align: 'center', valign: 'middle', radius: 6 }
        if (col === 3) return row === rows - 1 ? { ...base, text: 'RST', fontSize: 24, fg: c.color, bg: '#1a2026', borderWidth: 2, borderColor: '#ff7700' } : { ...base, text: row === 0 && pips ? pips.map(v => v / 2).join(' ') : '', fontSize: 16, fg: '#8f9aa6' }
        // This row's share of the 0-8 half-pip bar (bottom row = lowest part)
        const v = pips ? pips[col] : 0
        const lo = (rows - 1 - row) * 8 / rows, hi = (rows - row) * 8 / rows
        const fill = Math.max(0, Math.min(1, (v - lo) / (hi - lo)))
        const label = row === rows - 1 ? `${c.name}${pips ? `\n${v / 2}` : ''}` : ''
        return { ...base, text: label, fontSize: rows === 1 ? 20 : 24, fillLevel: fill, fillColor: c.color, borderWidth: 2, borderColor: c.color }
    }

    press(i) {
        return { action: { type: 'elite', action: COLS[i % 4].action, mode: 'tap', hold: 60 } }
    }
}

registerButtonApps('elite', { 'ed-power': PowerApp })
