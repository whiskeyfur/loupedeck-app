// Elite Dangerous button apps (see app/button-apps.js).
//
// Power distribution: SYS, ENG and WEP columns showing the pips from
// Status.json (a taller block shows each as a bar across its rows); pressing
// a column diverts power there, the fourth column resets to balanced.

export const COLS = [
    { name: 'SYS', action: 'IncreaseSystemsPower', color: '#3a8cff' },
    { name: 'ENG', action: 'IncreaseEnginesPower', color: '#ffb000' },
    { name: 'WEP', action: 'IncreaseWeaponsPower', color: '#ff4040' },
    { name: 'RST', action: 'ResetPowerDistribution', color: '#9aa6b2' },
]



// ---- display-only apps: one picture across the whole block ----
//
// Each draws its picture at the block's full size (draw(ctx, w, h, theme));
// every key shows its slice. state() only reports a signature of what's
// shown, so the keys are redrawn when the game data behind it changes.

export const flag = (s, bit) => Boolean((s?.Flags ?? 0) & (1 << bit))
export const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'
export function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}

export class DisplayApp {
    static live = true
    static display = true
    constructor(record, shared) { this.record = record; this.shared = shared }
    get s() { return this.shared.status?.status ?? null }
    get g() { return this.shared.game ?? null }
    data() { return {} }
    state() { return { display: true, sig: JSON.stringify(this.data()) } }
    press() { return {} }
}

// The power triangle: corners SYS, ENG, WEP; the dot sits where the pips put
// it (balanced = the middle). Bars for each, and a ring for the shields.

// The route: the jumps ahead as a line of stars (colour by class; a ring on
// the ones you can scoop fuel from), with names for the first few
export const STAR_COLORS = { O: '#9bb0ff', B: '#aabfff', A: '#cad7ff', F: '#f8f7ff', G: '#fff4ea', K: '#ffd2a1', M: '#ffad51', L: '#c86d3a', T: '#8b4a3a', Y: '#5a2e2e', N: '#d0d0ff', D: '#ffffff', H: '#000000' }
export const SCOOPABLE = /^[KGBFOAM]/

// Fuel: the main tank as a column, the reservoir as a thin bar; red when low

// Ship status lights: a panel of lamps from Status.json's flags
export const LAMPS = [
    ['GEAR', 2, '#30d060'], ['HARDPOINTS', 6, '#ff4040'], ['SCOOP', 9, '#ffb000'], ['LIGHTS', 8, '#fff4ea'],
    ['SILENT', 10, '#5fc8ff'], ['FA OFF', 5, '#ff7700'], ['MASS LOCK', 16, '#ff7700'], ['FSD CHARGE', 17, '#5fc8ff'],
    ['COOLDOWN', 18, '#9aa6b2'], ['OVERHEAT', 20, '#ff3030'], ['DANGER', 22, '#ff3030'], ['INTERDICT', 23, '#ff3030'],
]

// Hull and shields: hull as an arc gauge, shields as the ring's colour
