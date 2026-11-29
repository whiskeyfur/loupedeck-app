// Reads Elite Dangerous key bindings so actions can be picked by name
// ("Landing Gear Toggle") and sent with whatever key the game has bound.
//
// The game keeps the player's bindings in
//   <prefix>/AppData/Local/Frontier Developments/Elite Dangerous/Options/Bindings
// where StartPreset*.start names the active preset and <preset>*.binds holds it.
// Until the player saves custom controls that folder doesn't exist and the game
// uses one of its built-in presets from <install>/ControlSchemes.
import { readFile, readdir, stat } from 'node:fs/promises'
import os from 'node:os'
import { existsSync } from 'node:fs'
import path from 'node:path'

export const STEAM_ROOTS = ['.steam/debian-installation', '.steam/steam', '.local/share/Steam'].map(p => path.join(os.homedir(), p))
export const PREFIX_USER = 'steamapps/compatdata/359320/pfx/drive_c/users/steamuser'
const SAVED_GAMES = 'Saved Games/Frontier Developments/Elite Dangerous'

// Where the game writes its journal, Status.json, Cargo.json and the rest.
// Three files used to spell out one Steam layout, which is why a machine with
// Steam installed anywhere else reported nothing. The folder set in Settings
// wins; failing that, the first of the usual roots that's actually there;
// failing that, the first root, so the error says somewhere plausible.
let journalOverride = null
let journalCache = null

export function setJournalOverride(dir) {
    journalOverride = dir ? String(dir).trim() || null : null
    journalCache = null
}

export function journalDir() {
    if (journalOverride) return journalOverride
    if (journalCache) return journalCache
    const tries = STEAM_ROOTS.map(root => path.join(root, PREFIX_USER, SAVED_GAMES))
    journalCache = tries.find(dir => existsSync(dir)) ?? tries[0]
    return journalCache
}

const USER_BINDINGS = 'AppData/Local/Frontier Developments/Elite Dangerous/Options/Bindings'
const GAME_SCHEMES = 'steamapps/common/Elite Dangerous/Products/elite-dangerous-odyssey-64/ControlSchemes'
const DEFAULT_PRESET = 'KeyboardMouseOnly'

// Elite key name (minus "Key_") -> name understood by keyboard.js
const KEY_MAP = {
    LeftControl: 'ctrl', RightControl: 'rctrl', LeftShift: 'shift', RightShift: 'rshift', LeftAlt: 'alt', RightAlt: 'ralt',
    LeftWin: 'super', RightWin: 'rightmeta', Apps: 'compose', Escape: 'esc', Enter: 'enter', Tab: 'tab', Space: 'space',
    Backspace: 'backspace', CapsLock: 'capslock', NumLock: 'numlock', ScrollLock: 'scrolllock', SYSRQ: 'sysrq', Pause: 'pause',
    Minus: 'minus', Equals: 'equal', LeftBracket: 'leftbrace', RightBracket: 'rightbrace', SemiColon: 'semicolon',
    Apostrophe: 'apostrophe', Grave: 'grave', BackSlash: 'backslash', Comma: 'comma', Period: 'dot', Slash: 'slash',
    OEM_102: '102nd', UpArrow: 'up', DownArrow: 'down', LeftArrow: 'left', RightArrow: 'right', PageUp: 'pageup',
    PageDown: 'pagedown', Home: 'home', End: 'end', Insert: 'insert', Delete: 'delete',
    Numpad_Add: 'kpplus', Numpad_Subtract: 'kpminus', Numpad_Multiply: 'kpasterisk', Numpad_Divide: 'kpslash',
    Numpad_Decimal: 'kpdot', Numpad_Enter: 'kpenter', Numpad_Equals: 'kpequal', Numpad_Comma: 'kpcomma',
    Yen: 'yen', Kana: 'katakanahiragana', Convert: 'henkan', NoConvert: 'muhenkan', Kanji: 'zenkakuhankaku', AT: 'ro',
    Mute: 'mute', VolumeDown: 'volumedown', VolumeUp: 'volumeup', PlayPause: 'playpause', NextTrack: 'nextsong', PrevTrack: 'previoussong',
}

function keyName(edKey) {
    const k = edKey.replace(/^Key_/, '')
    if (KEY_MAP[k]) return KEY_MAP[k]
    if (/^[A-Z0-9]$/.test(k)) return k.toLowerCase()
    if (/^F\d+$/.test(k)) return k.toLowerCase()
    const m = k.match(/^Numpad_(\d)$/)
    if (m) return `kp${m[1]}`
    return /^[a-z]+$/.test(k) ? k : null
}

const attr = (s, name) => s.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? ''

// One <Primary>/<Secondary> binding -> { combo, label } if it's on the keyboard
function keyboardBinding(tag, body) {
    if (attr(tag, 'Device') !== 'Keyboard') return null
    const mods = [...(body || '').matchAll(/<Modifier\b([^>]*)\/>/g)].map(m => m[1]).filter(m => attr(m, 'Device') === 'Keyboard').map(m => attr(m, 'Key'))
    const keys = [...mods, attr(tag, 'Key')]
    const names = keys.map(keyName)
    return {
        combo: names.includes(null) ? null : names.join('+'),
        label: keys.map(k => k.replace(/^Key_/, '')).join('+'),
    }
}

function category(id) {
    if (/^Humanoid|_Humanoid$/.test(id)) return 'On foot'
    if (/Buggy|_Buggy$|^Steer|DriveAssist|VerticalThrusters/.test(id)) return 'SRV'
    if (/^(Cam|FreeCam|MoveFreeCam|Vanity|ToggleVanity|ToggleFreeCam|PitchCamera|YawCamera|RollCamera|FStop|FocusDistance|FixCamera|QuitCamera|ToggleRotationLock|ToggleAdvanceMode|PhotoCamera)/.test(id)) return 'Camera'
    if (/^MultiCrew/.test(id)) return 'Multicrew'
    if (/^Exploration|Codex/.test(id)) return 'Exploration'
    if (/^(UI_|Focus|QuickComms|CycleNextPanel|CyclePreviousPanel|CycleNextPage|CyclePreviousPage|GalaxyMap|SystemMap|HeadLook|UIFocus|Pause|PlayerHUD)/.test(id)) return 'Interface & maps'
    if (/^(Order|RecallDismiss|OpenOrders)/.test(id)) return 'Fighter orders'
    if (/^(Store|CommanderCreator|Colonisation|PlaceSettlement|RotateSettlement|ChangeConstruction|ExitSettlement|TriggerColonisation)/.test(id)) return 'Other'
    return 'Ship'
}

// Two-state game toggles: short label for the key plus the two state names,
// in the order the game starts in. Anything else with "Toggle" in its name
// (minus the cycles listed in NOT_TOGGLES) gets a generic OFF/ON pair.
const TOGGLES = {
    LandingGearToggle: ['GEAR', 'UP', 'DOWN'],
    ToggleCargoScoop: ['SCOOP', 'CLOSED', 'OPEN'],
    ToggleCargoScoop_Buggy: ['SCOOP', 'CLOSED', 'OPEN'],
    ShipSpotLightToggle: ['LIGHTS', 'OFF', 'ON'],
    HeadlightsBuggyButton: ['LIGHTS', 'OFF', 'ON'],
    DeployHardpointToggle: ['WEAPONS', 'STOWED', 'DEPLOYED'],
    ToggleFlightAssist: ['FLIGHT ASSIST', 'ON', 'OFF'],
    ToggleButtonUpInput: ['SILENT RUN', 'OFF', 'ON'],
    ToggleDriveAssist: ['DRIVE ASSIST', 'ON', 'OFF'],
    AutoBreakBuggyButton: ['HANDBRAKE', 'OFF', 'ON'],
    ToggleBuggyTurretButton: ['TURRET', 'OFF', 'ON'],
    PlayerHUDModeToggle: ['HUD', 'COMBAT', 'ANALYSIS'],
    OrbitLinesToggle: ['ORBIT LINES', 'ON', 'OFF'],
    DisableRotationCorrectToggle: ['ROT CORRECT', 'ON', 'OFF'],
    ToggleReverseThrottleInput: ['REVERSE', 'OFF', 'ON'],
    BuggyToggleReverseThrottleInput: ['REVERSE', 'OFF', 'ON'],
    HumanoidToggleNightVisionButton: ['NIGHT VISION', 'OFF', 'ON'],
    HumanoidToggleFlashlightButton: ['TORCH', 'OFF', 'ON'],
    HumanoidToggleShieldsButton: ['SHIELDS', 'OFF', 'ON'],
    PhotoCameraToggle: ['CAMERA', 'OFF', 'ON'],
    HeadLookToggle: ['HEAD LOOK', 'OFF', 'ON'],
}
const NOT_TOGGLES = new Set(['UI_Toggle', 'MultiCrewToggleMode', 'CommanderCreator_Rotation_MouseToggle', 'WeaponColourToggle', 'EngineColourToggle', 'StoreToggle', 'HumanoidToggleToolModeButton'])

function toggleInfo(id, name) {
    if (TOGGLES[id]) {
        const [label, off, on] = TOGGLES[id]
        return { label, states: [off, on] }
    }
    if (!/Toggle/.test(id) || NOT_TOGGLES.has(id)) return null
    return { label: name.replace(/\b(Toggle|Buggy)\b/g, '').replace(/\s+/g, ' ').trim().toUpperCase(), states: ['OFF', 'ON'] }
}

function friendlyName(id) {
    return id.replace(/^Humanoid(?=[A-Z])/, '').replace(/Button(?=$|_)/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/\s+/g, ' ').trim()
}

export function parseBinds(xml) {
    const actions = {}
    const re = /<(\w+)>\s*<Primary\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Primary>)\s*<Secondary\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Secondary>)/g
    for (const m of xml.matchAll(re)) {
        const [, id, pTag, pBody, sTag, sBody] = m
        const binding = keyboardBinding(pTag, pBody) || keyboardBinding(sTag, sBody)
        const name = friendlyName(id)
        actions[id] = { id, name, category: category(id), combo: binding?.combo ?? null, label: binding?.label ?? null, toggle: toggleInfo(id, name) }
    }
    return actions
}

async function exists(p) {
    try { return await stat(p) } catch { return null }
}

// Find the bindings file the game is using right now
async function locate() {
    for (const root of STEAM_ROOTS) {
        const userDir = path.join(root, PREFIX_USER, USER_BINDINGS)
        const gameDir = path.join(root, GAME_SCHEMES)
        if (!(await exists(gameDir)) && !(await exists(userDir))) continue
        let presets = []
        let files = []
        if (await exists(userDir)) {
            files = await readdir(userDir)
            const start = files.filter(f => /^StartPreset.*\.start$/.test(f)).sort().pop()
            if (start) presets = (await readFile(path.join(userDir, start), 'utf8')).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
        }
        if (!presets.length) presets = [DEFAULT_PRESET]
        const out = []
        for (const preset of [...new Set(presets)]) {
            // Custom presets are saved as e.g. "Custom.4.2.binds"; newest version wins
            const custom = files.filter(f => f.startsWith(`${preset}.`) && f.endsWith('.binds')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop()
            if (custom) out.push({ preset, file: path.join(userDir, custom), custom: true })
            else if (await exists(path.join(gameDir, `${preset}.binds`))) out.push({ preset, file: path.join(gameDir, `${preset}.binds`), custom: false })
        }
        if (out.length) return out
    }
    return []
}

let cache = { key: '', data: null }

// Returns { source, actions: { id: { id, name, category, combo, label } } }
export async function getEliteBindings() {
    const files = await locate()
    if (!files.length) return { source: 'Elite Dangerous bindings not found', actions: {} }
    const stamps = await Promise.all(files.map(async f => `${f.file}@${(await stat(f.file)).mtimeMs}`))
    const key = stamps.join('|')
    if (cache.key === key) return cache.data
    const actions = {}
    // When the game uses different presets per mode, the first one listed wins
    for (const f of [...files].reverse()) Object.assign(actions, parseBinds(await readFile(f.file, 'utf8')))
    const source = files.map(f => `${f.preset}${f.custom ? '' : ' (game default)'}`).join(', ')
    cache = { key, data: { source, actions } }
    return cache.data
}
