// Game states a control can be bound to, so its states follow Elite:
// a Status.json flag, two state names (flag clear, flag set), a label, an
// accent color for the "set" look, and the game action a press should send.
// Plain module (no Node imports) so the editor can use it too.

export const FLAGS = [
    'Docked', 'Landed', 'Landing gear down', 'Shields up', 'Supercruise', 'Flight assist off', 'Hardpoints deployed', 'In wing',
    'Lights on', 'Cargo scoop deployed', 'Silent running', 'Scooping fuel', 'SRV handbrake', 'SRV turret view', 'SRV turret retracted', 'SRV drive assist',
    'FSD mass locked', 'FSD charging', 'FSD cooldown', 'Low fuel', 'Overheating', 'Has lat/long', 'In danger', 'Being interdicted',
    'In main ship', 'In fighter', 'In SRV', 'HUD analysis mode', 'Night vision', 'Altitude from average radius', 'FSD jump', 'SRV high beam',
]

export const FLAGS2 = [
    'On foot', 'In taxi', 'In multicrew', 'On foot in station', 'On foot on planet', 'Aiming down sight', 'Low oxygen', 'Low health',
    'Cold', 'Hot', 'Very cold', 'Very hot', 'Glide mode', 'On foot in hangar', 'On foot in social space', 'On foot exterior',
    'Breathable atmosphere', 'Telepresence multicrew', 'Physical multicrew', 'FSD hyperdrive charging',
]

const CURATED = [
    // Ship
    ['gear', 'Gear', 'Flags', 2, ['Up', 'Down'], 'LandingGearToggle', '#ffb000'],
    ['lights', 'Lights', 'Flags', 8, ['Off', 'On'], 'ShipSpotLightToggle', '#ffe680'],
    ['scoop', 'Cargo scoop', 'Flags', 9, ['Closed', 'Open'], 'ToggleCargoScoop', '#ffb000'],
    ['hardpoints', 'Hardpoints', 'Flags', 6, ['Stowed', 'Deployed'], 'DeployHardpointToggle', '#ff4040'],
    ['fa', 'Flight assist', 'Flags', 5, ['On', 'Off'], 'ToggleFlightAssist', '#ff4040'],
    ['silent', 'Silent running', 'Flags', 10, ['Off', 'On'], 'ToggleButtonUpInput', '#40a0ff'],
    ['hud', 'HUD mode', 'Flags', 27, ['Combat', 'Analysis'], 'PlayerHUDModeToggle', '#40c8ff'],
    ['supercruise', 'Supercruise', 'Flags', 4, ['Normal', 'Cruise'], 'Supercruise', '#4080ff'],
    ['nightvision', 'Night vision', 'Flags', 28, ['Off', 'On'], null, '#60ff60'],
    ['shields', 'Shields', 'Flags', 3, ['Down', 'Up'], null, '#40ff90'],
    ['masslock', 'Mass lock', 'Flags', 16, ['Free', 'Locked'], null, '#ff8800'],
    ['fsdcharging', 'FSD', 'Flags', 17, ['Idle', 'Charging'], null, '#4080ff'],
    ['fsdcooldown', 'FSD cooldown', 'Flags', 18, ['Ready', 'Cooling'], null, '#ff8800'],
    ['lowfuel', 'Fuel', 'Flags', 19, ['OK', 'Low'], null, '#ff4040'],
    ['heat', 'Heat', 'Flags', 20, ['OK', 'Hot'], null, '#ff4040'],
    ['danger', 'Danger', 'Flags', 22, ['Safe', 'Danger'], null, '#ff4040'],
    ['interdicted', 'Interdiction', 'Flags', 23, ['Clear', 'Pulled'], null, '#ff4040'],
    ['docked', 'Docked', 'Flags', 0, ['No', 'Yes'], null, '#40ff90'],
    ['landed', 'Landed', 'Flags', 1, ['No', 'Yes'], null, '#40ff90'],
    ['scooping', 'Fuel scoop', 'Flags', 11, ['Idle', 'Scooping'], null, '#ffb000'],
    // SRV
    ['srvhandbrake', 'Handbrake', 'Flags', 12, ['Off', 'On'], 'AutoBreakBuggyButton', '#ffb000'],
    ['srvdriveassist', 'Drive assist', 'Flags', 15, ['Off', 'On'], 'ToggleDriveAssist', '#40a0ff'],
    ['srvturret', 'Turret', 'Flags', 13, ['Off', 'Turret'], 'ToggleBuggyTurretButton', '#ff4040'],
    ['srvlights', 'SRV lights', 'Flags', 8, ['Off', 'On'], 'HeadlightsBuggyButton', '#ffe680'],
    ['srvhighbeam', 'High beam', 'Flags', 31, ['Low', 'High'], null, '#ffe680'],
    // On foot
    ['lowoxygen', 'Oxygen', 'Flags2', 6, ['OK', 'Low'], null, '#ff4040'],
    ['lowhealth', 'Health', 'Flags2', 7, ['OK', 'Low'], null, '#ff4040'],
    ['glide', 'Glide', 'Flags2', 12, ['Off', 'Gliding'], null, '#40a0ff'],
    ['breathable', 'Air', 'Flags2', 16, ['Toxic', 'Breathable'], null, '#40ff90'],
]

const GROUPS = { gear: 'Ship', srvhandbrake: 'SRV', lowoxygen: 'On foot' }

// [{ id, group, label, key: 'Flags'|'Flags2', bit, states: [clear, set], action, color }]
export const ELITE_BINDINGS = (() => {
    const out = []
    let group = 'Ship'
    const taken = new Set()
    for (const [id, label, key, bit, states, action, color] of CURATED) {
        group = GROUPS[id] ?? group
        out.push({ id, group, label, key, bit, states, action, color })
        taken.add(`${key}.${bit}`)
    }
    FLAGS.forEach((name, bit) => { if (!taken.has(`Flags.${bit}`)) out.push({ id: `flag.${bit}`, group: 'Other status flags', label: name, key: 'Flags', bit, states: ['Off', 'On'], action: null, color: '#40a0ff' }) })
    FLAGS2.forEach((name, bit) => { if (!taken.has(`Flags2.${bit}`)) out.push({ id: `flag2.${bit}`, group: 'Other status flags', label: name, key: 'Flags2', bit, states: ['Off', 'On'], action: null, color: '#40a0ff' }) })
    return out
})()

export const BINDING_BY_ID = Object.fromEntries(ELITE_BINDINGS.map(b => [b.id, b]))

// Which state (0 = flag clear, 1 = flag set) the game is in for a binding
export function bindingState(binding, status) {
    const b = BINDING_BY_ID[binding]
    if (!b || !status) return null
    return (status[b.key] ?? 0) & (2 ** b.bit) ? 1 : 0
}
