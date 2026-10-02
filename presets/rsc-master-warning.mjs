// Builds the Razer Stream Controller's default profile: a "Master Warning"
// page (child of the blank master) of glanceable Elite warning lights.
//   node presets/rsc-master-warning.mjs > ~/.config/loupedeck-app/profile-rsc.json
//
// Keys and round-button lamps are bound to Status.json flags and only display;
// nothing on this page sends keys to the game. Each is dark and dim while all
// is well and lights up in its color when the warning condition is on.
import { defaultProfile, defaultState, newPage, CONTROL_BY_ID } from '../app/controls.js'
import { BINDING_BY_ID } from '../app/modules/elite/elite-bindings.js'

const RED = '#ff3030', AMBER = '#ffa000', BLUE = '#3a8cff', GREEN = '#30d060', YELLOW = '#ffe060'

function tint(hex, amount) {
    const n = parseInt(hex.slice(1), 16)
    return '#' + [16, 8, 0].map(sh => Math.round(((n >> sh) & 255) * amount).toString(16).padStart(2, '0')).join('')
}

// A control bound to a game state; `warn` is the state index that lights up
function lamp(id, binding, label, color, warn = 1) {
    const c = CONTROL_BY_ID[id]
    const b = BINDING_BY_ID[binding]
    const states = b.states.map((name, i) => {
        const lit = i === warn
        const s = { ...defaultState(c), name, actions: { press: [], release: [] } }
        if (c.display) Object.assign(s, {
            text: `${label}\n${name.toUpperCase()}`, font: 'narrow', bold: true, fontSize: label.length > 7 ? 15 : 17,
            ...(lit
                ? { bg: tint(color, 0.38), fg: '#ffffff', borderWidth: 3, borderColor: color, radius: 6, barPos: 'bottom', barColor: color, barSize: 9 }
                : { bg: '#0b0e11', fg: '#3c4650', borderWidth: 1, borderColor: '#1c232a', radius: 6, barPos: 'none' }),
        })
        if (c.led) s.led = lit ? color : '#000000'
        return s
    })
    return { current: 0, binding, states }
}

const profile = defaultProfile('rsc')
const page = { ...newPage('Master Warning', null), module: 'elite' }
const keys = [
    // Row 1: critical
    ['heat', 'HEAT', RED], ['lowfuel', 'FUEL', RED], ['danger', 'THREAT', RED], ['interdicted', 'INTERDICT', RED],
    // Row 2: flight & FSD
    ['fa', 'FLT ASSIST', RED], ['masslock', 'MASS LOCK', AMBER], ['fsdcharging', 'FSD', BLUE], ['fsdcooldown', 'FSD COOL', AMBER],
    // Row 3: ship configuration
    ['gear', 'GEAR', AMBER], ['hardpoints', 'WEAPONS', AMBER], ['scoop', 'SCOOP', AMBER], ['silent', 'SILENT', BLUE],
]
keys.forEach(([binding, label, color], i) => { page.keys[`key${i}`] = lamp(`key${i}`, binding, label, color) })
profile.pages = [page]
profile.page = 0

// Round buttons 1-8 as status lamps
const lamps = [
    ['docked', 'Docked', GREEN], ['landed', 'Landed', GREEN], ['lights', 'Lights', YELLOW], ['nightvision', 'Night vision', GREEN],
    ['scooping', 'Fuel scoop', AMBER], ['shields', 'Shields', RED, 0], ['lowoxygen', 'Oxygen', RED], ['lowhealth', 'Health', RED],
]
lamps.forEach(([binding, label, color, warn = 1], i) => { profile.controls[`btn${i}`] = lamp(`btn${i}`, binding, label, color, warn) })

process.stdout.write(JSON.stringify({ ...profile, model: 'rsc' }, null, 2))
