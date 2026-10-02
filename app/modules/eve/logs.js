// EVE Online's local logs (Documents/EVE/logs): the game log has combat,
// mining and notification lines; the Local chat log says when you change
// system. Followed like the Elite journal: only lines written after start.
//
// Emits 'line' { kind: 'combat' | 'mining' | 'notify' | 'info' | 'system', text, raw, character }
import { EventEmitter } from 'node:events'
import { open, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const HOME = os.homedir()
export const LOG_DIRS = [
    path.join(HOME, '.steam/debian-installation/steamapps/compatdata/8500/pfx/drive_c/users/steamuser/Documents/EVE/logs'),
    path.join(HOME, '.steam/steam/steamapps/compatdata/8500/pfx/drive_c/users/steamuser/Documents/EVE/logs'),
    path.join(HOME, '.local/share/Steam/steamapps/compatdata/8500/pfx/drive_c/users/steamuser/Documents/EVE/logs'),
    path.join(HOME, 'Games/eve-online/drive_c/users', os.userInfo().username, 'Documents/EVE/logs'),
    path.join(HOME, '.wine/drive_c/users', os.userInfo().username, 'Documents/EVE/logs'),
]
const POLL_MS = 1000

const strip = s => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

// Chat logs are UTF-16; game logs are UTF-8
function decode(buf) {
    if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le')
    if (buf.length > 1 && buf[1] === 0 && buf[0] !== 0) return buf.toString('utf16le')
    return buf.toString('utf8')
}

export class EveLogs extends EventEmitter {
    dir = null
    files = {} // path -> { offset, rest, character }

    constructor(settings) {
        super()
        this.settings = settings
    }

    async findDir() {
        const custom = this.settings.get('eve')?.logDir
        for (const d of custom ? [custom, ...LOG_DIRS] : LOG_DIRS) {
            try { await stat(d); return d } catch {}
        }
        return null
    }

    start() {
        this.timer = setInterval(() => this.poll().catch(() => {}), POLL_MS)
        this.poll().catch(() => {})
    }

    stop() { clearInterval(this.timer) }

    // The log folder setting changed: look again
    restart() { this.dir = null; this.files = {} }

    // The newest game log and the newest Local chat log per character
    async newest(sub, prefix) {
        const dir = path.join(this.dir, sub)
        const names = (await readdir(dir).catch(() => [])).filter(f => f.startsWith(prefix) && f.endsWith('.txt')).sort()
        const byChar = {}
        for (const f of names) byChar[f.split('_').pop()] = path.join(dir, f) // keeps the newest per character id
        return Object.values(byChar)
    }

    async poll() {
        this.dir ??= await this.findDir()
        if (!this.dir) return
        const watch = [...await this.newest('Gamelogs', '2'), ...await this.newest('Chatlogs', 'Local_')]
        for (const file of watch) await this.follow(file)
    }

    async follow(file) {
        const { size } = await stat(file)
        let f = this.files[file]
        if (!f) {
            // Read the header (for the character name), then start at the end
            f = this.files[file] = { offset: size, rest: '', character: null, local: path.basename(file).startsWith('Local_') }
            const fh = await open(file, 'r')
            try {
                const buf = Buffer.alloc(Math.min(size, 4096))
                await fh.read(buf, 0, buf.length, 0)
                f.character = /Listener:\s*(.+)/.exec(decode(buf))?.[1]?.trim() ?? null
                // The last system mentioned before we started counts as "where you are"
                if (f.local) {
                    const tail = Buffer.alloc(Math.min(size, 65536))
                    await fh.read(tail, 0, tail.length, Math.max(0, size - tail.length))
                    const all = [...decode(tail).matchAll(/Channel changed to Local : (.+)/g)]
                    const name = all.pop()?.[1]?.trim()
                    if (name) this.emit('line', { kind: 'system', text: name, character: f.character, initial: true })
                }
            } finally { await fh.close() }
            return
        }
        if (size <= f.offset) return
        const fh = await open(file, 'r')
        try {
            const buf = Buffer.alloc(size - f.offset)
            await fh.read(buf, 0, buf.length, f.offset)
            f.offset = size
            const lines = (f.rest + decode(buf)).split(/\r?\n/)
            f.rest = lines.pop()
            for (const raw of lines) this.parse(raw, f)
        } finally { await fh.close() }
    }

    parse(raw, f) {
        if (f.local) {
            const m = /Channel changed to Local : (.+)/.exec(raw)
            if (m) this.emit('line', { kind: 'system', text: m[1].trim(), character: f.character, raw })
            return
        }
        const m = /^\[ [\d. :]+ \] \((\w+)\) (.*)$/.exec(raw.trim())
        if (!m) return
        const kind = m[1].toLowerCase()
        this.emit('line', { kind, text: strip(m[2]), html: m[2], character: f.character, raw })
    }
}
