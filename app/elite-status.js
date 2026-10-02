// Watches Elite Dangerous' Status.json and works out where the player is
// (in the ship and docked, in the SRV, on foot in a station, on a map…),
// and tails the newest Player Journal for game events.
//
// Emits:
//   'contexts' (ids)                         where the player is, most specific first
//   'triggers' ({ ids, initial, data })      status changes, situations entered and
//                                            journal events (see elite-events.js)
// The game rewrites the file whenever anything changes, so polling its
// modification time is enough and works reliably through Proton.
import { EventEmitter } from 'node:events'
import { open, readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { STEAM_ROOTS, PREFIX_USER } from './elite.js'
import { statusTriggers } from './elite-events.js'

const STATUS_FILE = 'Saved Games/Frontier Developments/Elite Dangerous/Status.json'
const POLL_MS = 250

const F = bit => s => Boolean(s.Flags & (1 << bit))
const F2 = bit => s => Boolean((s.Flags2 ?? 0) & (1 << bit))
const GUI = n => s => s.GuiFocus === n

const DOCKED = F(0), LANDED = F(1), SUPERCRUISE = F(4), IN_SHIP = F(24), IN_FIGHTER = F(25), IN_SRV = F(26)
const ON_FOOT = F2(0), IN_TAXI = F2(1), FOOT_STATION = F2(3), FOOT_PLANET = F2(4), FOOT_HANGAR = F2(13), FOOT_SOCIAL = F2(14), FOOT_EXTERIOR = F2(15)

// Most specific first: when several match, a page set for an earlier one wins
export const CONTEXTS = [
    { id: 'gui.galaxymap', label: 'Galaxy map', test: GUI(6) },
    { id: 'gui.systemmap', label: 'System map', test: GUI(7) },
    { id: 'gui.fss', label: 'Full spectrum scanner (FSS)', test: GUI(9) },
    { id: 'gui.saa', label: 'Surface scanner (DSS)', test: GUI(10) },
    { id: 'gui.station', label: 'Station services', test: GUI(5) },
    { id: 'srv', label: 'In SRV', test: IN_SRV },
    { id: 'fighter', label: 'In fighter', test: IN_FIGHTER },
    { id: 'taxi', label: 'In taxi / shuttle', test: IN_TAXI },
    { id: 'foot.station', label: 'On foot: in a station', test: s => FOOT_STATION(s) || FOOT_HANGAR(s) || FOOT_SOCIAL(s) },
    { id: 'foot.planet', label: 'On foot: on a planet / settlement', test: s => FOOT_PLANET(s) || FOOT_EXTERIOR(s) },
    { id: 'foot', label: 'On foot: anywhere', test: ON_FOOT },
    { id: 'ship.docked', label: 'Ship: docked', test: s => IN_SHIP(s) && DOCKED(s) },
    { id: 'ship.landed', label: 'Ship: landed on a planet', test: s => IN_SHIP(s) && LANDED(s) },
    { id: 'ship.supercruise', label: 'Ship: supercruise', test: s => IN_SHIP(s) && SUPERCRUISE(s) },
    { id: 'ship.space', label: 'Ship: normal space', test: s => IN_SHIP(s) && !DOCKED(s) && !LANDED(s) && !SUPERCRUISE(s) },
    { id: 'ship', label: 'Ship: anywhere', test: IN_SHIP },
    { id: 'menu', label: 'Main menu / game closed', test: s => !s.Flags && !s.Flags2 },
]

export function contextsFor(status) {
    return CONTEXTS.filter(c => c.test(status)).map(c => c.id)
}

export class EliteStatus extends EventEmitter {
    status = null
    contexts = []

    async findFile() {
        // Lets tests point at a fake status file
        if (process.env.LOUPEDECK_ELITE_STATUS) return process.env.LOUPEDECK_ELITE_STATUS
        for (const root of STEAM_ROOTS) {
            const file = path.join(root, PREFIX_USER, STATUS_FILE)
            try { await stat(file); return file } catch {}
        }
        return null
    }

    start() {
        this.timer = setInterval(() => this.poll().catch(() => {}), POLL_MS)
        this.poll().catch(() => {})
    }

    stop() {
        clearInterval(this.timer)
    }

    async poll() {
        this.file ??= await this.findFile()
        if (!this.file) return
        await Promise.all([this.pollStatus(), this.pollJournal().catch(() => {})])
    }

    async pollStatus() {
        const { mtimeMs } = await stat(this.file)
        if (mtimeMs === this.mtime) return
        // The game may be mid-write; try again next poll if it isn't valid JSON yet
        const status = JSON.parse(await readFile(this.file, 'utf8'))
        this.mtime = mtimeMs
        const prev = this.status
        this.status = status
        this.emit('status', status)
        const contexts = contextsFor(status)
        const ids = statusTriggers(prev, status)
        for (const ctx of contexts) if (!this.contexts.includes(ctx)) ids.push(`ctx.${ctx}`)
        const changed = contexts.join() !== this.contexts.join()
        this.contexts = contexts
        if (changed) this.emit('contexts', contexts)
        // The first read describes the game as it already is, not something that just happened
        if (ids.length) this.emit('triggers', { ids, initial: !prev, data: status })
    }

    // Follow the newest Journal.*.log, reporting each event written after we started
    async pollJournal() {
        const dir = path.dirname(this.file)
        const newest = (await readdir(dir)).filter(f => /^Journal\..*\.log$/.test(f)).sort().pop()
        if (!newest) return
        const file = path.join(dir, newest)
        const { size } = await stat(file)
        if (file !== this.journal) {
            // Skip the history of the file that's current at startup; read new files from the top
            this.journalOffset = this.journal === undefined ? size : 0
            this.journal = file
            this.journalRest = ''
        }
        if (size <= this.journalOffset) return
        const fh = await open(file, 'r')
        try {
            const buf = Buffer.alloc(size - this.journalOffset)
            await fh.read(buf, 0, buf.length, this.journalOffset)
            this.journalOffset = size
            const lines = (this.journalRest + buf.toString('utf8')).split(/\r?\n/)
            this.journalRest = lines.pop()
            for (const line of lines) {
                if (!line.trim()) continue
                let entry
                try { entry = JSON.parse(line) } catch { continue }
                if (entry.event) this.emit('triggers', { ids: [`journal.${entry.event}`], initial: false, data: entry })
            }
        } finally {
            await fh.close()
        }
    }
}
