// Is a program running, and which processes are it? Asked by the Program
// button app (mods/apps/program), which shows what's actually there rather than
// what it last did.
//
// Matching follows the same rule as the game detection in modules/index.js:
// only a process's program and its first argument count (that second part
// catches wine/proton style launchers), never the whole command line. Matching
// whole command lines would catch a shell, an editor or a grep that merely
// mentions the program — and since this also decides what gets stopped, that
// would mean killing them.
//
// Only patterns something asked about recently are polled: an app asks every
// time it draws, so a key that's no longer on screen stops being watched by
// itself, and the timer stops once nothing is asking.
import { EventEmitter } from 'node:events'
import { readdir, readFile } from 'node:fs/promises'
import { readdirSync, readFileSync } from 'node:fs'

const POLL_MS = 2000
// How long a pattern keeps being polled after the last time it was wanted
const STALE_MS = 30000

// The program and its first argument, as one string
const shorten = cmdline => cmdline.split('\0').slice(0, 2).join(' ').trim()
const isPid = name => /^\d+$/.test(name)
// Our own process is never a match: the app shouldn't offer to kill itself
const mine = pid => Number(pid) === process.pid

export function matches(cmd, pattern) {
    return Boolean(cmd) && cmd.toLowerCase().includes(String(pattern).toLowerCase())
}

class ProcessWatch extends EventEmitter {
    alive = {} // pattern -> true/false, missing until the first poll answers
    asked = {} // pattern -> when it was last wanted

    // What we know right now (null until the first poll), and a note that this
    // pattern is still wanted
    ask(pattern) {
        if (!pattern) return null
        this.asked[pattern] = Date.now()
        if (!this.timer) {
            this.timer = setInterval(() => this.poll(), POLL_MS)
            this.poll()
        }
        return this.alive[pattern] ?? null
    }

    // The processes matching a pattern, read as the call is made. Used when
    // something is about to be stopped, so it acts on what's there now rather
    // than on what a poll saw up to two seconds ago.
    pidsNow(pattern) {
        if (!pattern) return []
        const out = []
        for (const name of readdirSync('/proc').filter(isPid)) {
            if (mine(name)) continue
            try {
                if (matches(shorten(readFileSync(`/proc/${name}/cmdline`, 'latin1')), pattern)) out.push(Number(name))
            } catch {}
        }
        return out
    }

    async poll() {
        const now = Date.now()
        for (const [pattern, when] of Object.entries(this.asked)) {
            if (now - when > STALE_MS) { delete this.asked[pattern]; delete this.alive[pattern] }
        }
        const patterns = Object.keys(this.asked)
        if (!patterns.length) { clearInterval(this.timer); this.timer = null; return }
        const cmds = []
        for (const name of (await readdir('/proc').catch(() => [])).filter(isPid)) {
            if (mine(name)) continue
            try { cmds.push(shorten(await readFile(`/proc/${name}/cmdline`, 'latin1'))) } catch {}
        }
        let changed = false
        for (const pattern of patterns) {
            const alive = cmds.some(cmd => matches(cmd, pattern))
            if (alive !== this.alive[pattern]) { this.alive[pattern] = alive; changed = true }
        }
        if (changed) this.emit('update')
    }

    stop() {
        clearInterval(this.timer)
        this.timer = null
    }
}

export const processWatch = new ProcessWatch()
