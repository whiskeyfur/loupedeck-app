// Elite Dangerous boot screens: the cockpit coming online (HUD orange), and
// for the SRV, on foot and the fighter their own sequences (boot-modes.js),
// with a welcome for the commander from the game's journal.
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { playBoot as play, THEMES } from '../../boot.js'
import { modeFrames, MODE_NAMES } from './boot-modes.js'

// What the journals say about the player: commander, ship (type, name,
// ident), and the last SRV and suit used. Newest journals first.
async function pilot() {
    const dir = path.join(os.homedir(), '.steam/debian-installation/steamapps/compatdata/359320/pfx/drive_c/users/steamuser/Saved Games/Frontier Developments/Elite Dangerous')
    const out = {}
    try {
        const logs = (await readdir(dir)).filter(f => /^Journal\..*\.log$/.test(f)).sort().reverse()
        for (const f of logs.slice(0, 10)) {
            for (const line of (await readFile(path.join(dir, f), 'utf8')).split('\n').reverse()) {
                if (!line.includes('"event"')) continue
                let e
                try { e = JSON.parse(line) } catch { continue }
                if (e.event === 'LoadGame' && !out.cmdr) {
                    out.cmdr = e.Commander
                    out.ship ??= (e.ShipName?.trim() || e.Ship_Localised || e.Ship)
                }
                if (e.event === 'Loadout' && !out.ship) out.ship = e.ShipName?.trim() || undefined
                if (e.event === 'Loadout' && !out.ident) out.ident = e.ShipIdent?.trim() || undefined
                if (e.event === 'LaunchSRV' && !out.srv) out.srv = e.SRVType_Localised || e.SRVType
                if (e.event === 'SuitLoadout' && !out.suit) out.suit = e.SuitName_Localised || e.SuitName
            }
            if (out.cmdr) break
        }
    } catch {}
    return out
}

// The boot log and emblem for what the player just got into
function bootScript(vehicle, p, deckName) {
    const deck = ['DECK ' + deckName.toUpperCase(), 'LINKED']
    if (vehicle === 'srv') return {
        title: 'SRV LINK ESTABLISHED', emblem: 'SRV', sub: (p.srv ?? 'SCARAB').toUpperCase(),
        lines: [['DRIVE TRAIN', 'ONLINE'], ['WHEEL ASSEMBLY', 'NOMINAL'], ['TURRET', 'READY'], ['LIFE SUPPORT', 'NOMINAL'], ['SENSORS', 'ACTIVE'], deck],
        extra: [['FUEL CELLS', 'CHARGED'], ['HEADLIGHTS', 'READY'], ['WAVE SCANNER', 'ONLINE'], ['HULL', 'INTACT'], ['COMMS', 'OPEN'], ['NAV', 'LOCKED']],
    }
    if (vehicle === 'foot') return {
        title: 'SUIT LINK ESTABLISHED', emblem: 'SUIT', sub: (p.suit ?? 'FLIGHT SUIT').toUpperCase(),
        lines: [['SUIT SEALS', 'ENGAGED'], ['OXYGEN', 'NOMINAL'], ['SHIELD', 'CHARGED'], ['BATTERY', '100%'], ['HELMET HUD', 'ONLINE'], deck],
        extra: [['PROFILE ANALYSER', 'READY'], ['ENERGYLINK', 'READY'], ['COMMS', 'OPEN'], ['NIGHT VISION', 'STANDBY'], ['TORCH', 'READY'], ['NAV', 'LOCKED']],
    }
    if (vehicle === 'fighter') return {
        title: 'FIGHTER LINK ESTABLISHED', emblem: 'SLF', sub: 'SHIP-LAUNCHED FIGHTER',
        lines: [['TELEPRESENCE', 'STABLE'], ['THRUSTERS', 'ONLINE'], ['WEAPONS', 'ARMED'], ['SENSORS', 'ACTIVE'], deck],
        extra: [['SHIELDS', 'ONLINE'], ['MOTHERSHIP LINK', 'OK'], ['COMMS', 'OPEN'], ['ORDERS', 'READY'], ['FUEL', 'NOMINAL'], ['NAV', 'LOCKED'], ['HULL', 'INTACT']],
    }
    const ship = p.ship ? p.ship.toUpperCase() : null
    return {
        title: 'COCKPIT LINK ESTABLISHED', emblem: 'ELITE', sub: ship ? `${ship}${p.ident ? '  ' + p.ident.toUpperCase() : ''}` : 'DANGEROUS',
        lines: [['POWER PLANT', 'ONLINE'], ['LIFE SUPPORT', 'NOMINAL'], ['SENSORS', 'ACTIVE'], [ship ? `VESSEL ${ship}` : 'VESSEL', ship ? 'READY' : 'STANDBY'], deck],
        extra: [['THRUSTERS', 'NOMINAL'], ['FRAME SHIFT DRIVE', 'READY'], ['SHIELDS', 'ONLINE'], ['POWER DIST.', 'BALANCED'], ['COMMS', 'OPEN'], ['NAV', 'LOCKED'], ['CARGO', 'SECURED']],
    }
}

// vehicle: 'ship' | 'srv' | 'foot' | 'fighter' (what the player just got
// into) or undefined (the device just connected)
export async function playBoot(controller, vehicle) {
    const p = await pilot()
    const info = {
        ...bootScript(vehicle ?? 'ship', p, controller.name), cmdr: p.cmdr,
        welcome: p.cmdr ? `WELCOME, CMDR ${p.cmdr.toUpperCase()}` : null,
        who: p.cmdr ? `CMDR ${p.cmdr.toUpperCase()}` : null,
    }
    const modes = MODE_NAMES.includes(vehicle) ? { frames: opts => modeFrames(vehicle, opts) } : null
    return play(controller, { theme: THEMES.elite, info, modes })
}
