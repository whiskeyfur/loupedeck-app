// Elite Dangerous dial apps: what the CT's round screen shows under the dial.
import { registerDialApps, face } from '../../../dial-apps.js'
import { bindingState } from './elite-bindings.js'

const TAU = Math.PI * 2
const TOP = -Math.PI / 2

function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}
const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'

// A ring that fills clockwise from the top, with its own track behind it
function ring(ctx, size, radius, width, fraction, color, track) {
    const r = size / 2
    ctx.lineCap = 'butt'
    ctx.lineWidth = width
    ctx.strokeStyle = track
    ctx.beginPath()
    ctx.arc(r, r, radius, 0, TAU)
    ctx.stroke()
    const part = Math.max(0, Math.min(1, fraction))
    if (part <= 0) return
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.arc(r, r, radius, TOP, TOP + part * TAU)
    ctx.stroke()
}

// Shields and hull as concentric rings: shields outside, hull inside, so the
// state of the ship reads at a glance without looking away from the screen
class ShipRingsDial {
    static title = 'Shields & hull'
    static description = 'Shields and hull as concentric rings, with fuel and cargo under them'
    static live = true

    constructor(record, shared) {
        this.record = record
        this.game = shared?.game ?? null
        this.status = shared?.status ?? null
    }

    // Shields come from the Status.json flag the module already knows about
    // (bit 3), hull from the journal's Loadout / HullDamage
    read() {
        const g = this.game
        const shields = bindingState('shields', this.status?.status ?? null, g)
        return {
            hull: g?.ship?.hull ?? null,
            shields: shields == null ? null : shields === 1,
            fuel: g?.fuelPercent?.() ?? null,
            cargo: g?.cargoPercent?.() ?? null,
        }
    }

    draw(ctx, size, theme) {
        const r = size / 2
        const d = this.read()
        face(ctx, size, theme)
        const width = size * 0.065
        const hull = d.hull == null ? null : Math.max(0, Math.min(1, d.hull))
        const track = theme.dim ?? '#5a2a00'
        const danger = v => v == null ? track : v <= 0.25 ? '#ff3030' : v <= 0.5 ? '#ffb000' : (theme.main ?? '#ff7700')
        // Shields are up or down rather than a number, so the whole ring lights
        // either way: the game's blue when they're up, red when they're not
        ring(ctx, size, r * 0.87, width, d.shields == null ? 0 : 1, d.shields ? (theme.accent ?? '#5fc8ff') : '#ff3030', track)
        ring(ctx, size, r * 0.71, width, hull ?? 0, danger(hull), track)

        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const hullText = hull == null ? '--' : `${Math.round(hull * 100)}%`
        ctx.fillStyle = theme.hot ?? '#ffd9a8'
        fit(ctx, hullText, HUD, size * 0.19, size * 0.4)
        ctx.fillText(hullText, r, r - size * 0.08)
        ctx.fillStyle = theme.main ?? '#ff7700'
        fit(ctx, 'HULL', HUD, size * 0.065, size * 0.3)
        ctx.fillText('HULL', r, r + size * 0.035)
        const shieldText = d.shields == null ? 'NO DATA' : d.shields ? 'SHIELDS UP' : 'SHIELDS DOWN'
        ctx.fillStyle = d.shields == null ? track : d.shields ? (theme.accent ?? '#5fc8ff') : '#ff3030'
        fit(ctx, shieldText, MONO, size * 0.058, size * 0.46, 'normal')
        ctx.fillText(shieldText, r, r + size * 0.115)
        const pct = v => v == null ? '--' : `${Math.round(v)}%`
        const line = `FUEL ${pct(d.fuel)}   CARGO ${pct(d.cargo)}`
        ctx.fillStyle = theme.hot ?? '#ffd9a8'
        fit(ctx, line, MONO, size * 0.05, size * 0.46, 'normal')
        ctx.fillText(line, r, r + size * 0.185)
    }
}

registerDialApps('elite', { 'elite-rings': ShipRingsDial })
