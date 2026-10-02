// On-screen alerts for game events: what EDDI would say aloud, flashed on a
// screen instead. toastFor() returns { text, sub, level } or null.
const fmt = n => Math.round(n).toLocaleString('en-US')
const VALUABLE = ['Earthlike body', 'Water world', 'Ammonia world']

export function toastFor(e, game) {
    switch (e.event) {
    case 'Interdicted': return { text: 'INTERDICTION', sub: e.Interdictor ? `by ${e.Interdictor}` : '', level: 'alert' }
    case 'EscapeInterdiction': return { text: 'ESCAPED', sub: e.Interdictor ?? '', level: 'good' }
    case 'UnderAttack': return { text: 'UNDER ATTACK', sub: e.Target ?? '', level: 'alert' }
    case 'HeatWarning': return { text: 'HEAT WARNING', sub: '', level: 'alert' }
    case 'HeatDamage': return { text: 'HEAT DAMAGE', sub: '', level: 'alert' }
    case 'ShieldState': return e.ShieldsUp ? { text: 'SHIELDS UP', sub: '', level: 'good' } : { text: 'SHIELDS DOWN', sub: '', level: 'alert' }
    case 'HullDamage': return e.PlayerPilot !== false && e.Health < 0.6 ? { text: `HULL ${Math.round(e.Health * 100)}%`, sub: 'hull damage', level: 'alert' } : null
    case 'CockpitBreached': return { text: 'CANOPY BREACH', sub: 'life support on reserve', level: 'alert' }
    case 'Died': return { text: 'SHIP DESTROYED', sub: game?.ship.rebuy ? `rebuy ${fmt(game.ship.rebuy)} cr` : '', level: 'alert' }
    case 'MissionCompleted': return { text: 'MISSION COMPLETE', sub: e.LocalisedName ?? e.Name ?? '', level: 'good' }
    case 'MissionFailed': return { text: 'MISSION FAILED', sub: e.LocalisedName ?? e.Name ?? '', level: 'alert' }
    case 'MissionAccepted': return { text: 'MISSION ACCEPTED', sub: e.DestinationSystem ? `to ${e.DestinationSystem}` : '', level: 'info' }
    case 'Bounty': return { text: `BOUNTY +${fmt(e.TotalReward ?? e.Reward ?? 0)}`, sub: e.Target_Localised ?? e.Target ?? '', level: 'good' }
    case 'CommitCrime': return { text: 'CRIME', sub: `${e.CrimeType}${e.Fine ? ` · fine ${fmt(e.Fine)}` : ''}${e.Bounty ? ` · bounty ${fmt(e.Bounty)}` : ''}`, level: 'alert' }
    case 'DockingGranted': return { text: `PAD ${e.LandingPad}`, sub: `docking granted · ${e.StationName}`, level: 'good' }
    case 'DockingDenied': return { text: 'DOCKING DENIED', sub: e.Reason ?? '', level: 'alert' }
    case 'FSSAllBodiesFound': return { text: 'SYSTEM COMPLETE', sub: `all bodies found in ${e.SystemName}`, level: 'good' }
    case 'Scan':
        if (VALUABLE.includes(e.PlanetClass)) return { text: `SCAN: ${e.PlanetClass.replace(' body', '').toUpperCase()}`, sub: `${e.BodyName}${e.WasDiscovered ? '' : ' · first discovery'}`, level: 'good' }
        if (e.TerraformState === 'Terraformable') return { text: 'TERRAFORMABLE', sub: e.BodyName, level: 'good' }
        return null
    case 'SAASignalsFound': {
        const bio = (e.Signals ?? []).find(s => /Biological/.test(s.Type))
        return bio ? { text: `${bio.Count} BIO SIGNAL${bio.Count > 1 ? 'S' : ''}`, sub: e.BodyName, level: 'info' } : null
    }
    case 'ScanOrganic': return e.ScanType === 'Analyse' ? { text: 'SAMPLE COMPLETE', sub: e.Species_Localised ?? e.Species, level: 'good' } : null
    case 'CarrierJumpRequest': return { text: 'CARRIER JUMP', sub: `to ${e.SystemName}`, level: 'info' }
    }
    return null
}

// Alerts from Status.json flags turning on (trigger ids from elite-events.js)
export const FLAG_TOASTS = {
    'flag.19.on': { text: 'FUEL LOW', sub: 'below 25%', level: 'alert' },
    'flag.20.on': { text: 'OVERHEATING', sub: '', level: 'alert' },
    'flag.16.on': { text: 'MASS LOCKED', sub: '', level: 'info' },
    'flag.23.on': { text: 'INTERDICTION', sub: 'being interdicted', level: 'alert' },
    'flag2.6.on': { text: 'LOW OXYGEN', sub: '', level: 'alert' },
    'flag2.7.on': { text: 'LOW HEALTH', sub: '', level: 'alert' },
}
