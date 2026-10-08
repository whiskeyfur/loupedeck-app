// The Program button app: a key that starts a program when you tap it, asks it
// to close on the next tap, and kills it when you hold the key down.
//
// Unlike a key with two states, it doesn't guess: process-watch.js checks
// whether the program is really there, so a program that exits on its own (or
// was started from somewhere else) still shows the truth.
import { registerButtonApps } from './button-apps.js'
import { processWatch } from './process-watch.js'

// Stopping goes by process id, looked up as the key is pressed: a pattern good
// enough to recognise a program by isn't necessarily safe to hand to pkill.
export class LaunchApp {
    static title = 'Program'
    static description = 'Starts a program, asks it to close on the next tap, kills it when held. Shows whether it is really running.'
    static min = [1, 1]
    static max = [1, 1]
    static live = true
    static touchActions = false // its presses are its own
    // Acts on the tap rather than the moment the key goes down, so that holding
    // it can mean something else (see the button app branch in controller.js)
    static holdMs = 1500
    static config = [
        { key: 'command', label: 'Start', placeholder: 'e.g. firefox' },
        { key: 'match', label: 'Match', placeholder: 'defaults to the program it starts' },
        { key: 'label', label: 'Label', placeholder: 'defaults to the program' },
    ]

    constructor(record) {
        this.record = record
    }

    get cfg() { return this.record.config ?? {} }
    // What counts as "this program" when looking for it, and when stopping it
    get pattern() { return String(this.cfg.match || this.cfg.command || '').trim() }

    get label() {
        const own = String(this.cfg.label ?? '').trim()
        if (own) return own
        const first = String(this.cfg.command ?? '').trim().split(/\s+/)[0] ?? ''
        return (first.split('/').pop() || 'Program').slice(0, 14)
    }

    // true, false, or null before the first look
    running() { return this.pattern ? processWatch.ask(this.pattern) : null }

    state(_i, t = { main: '#3ad7b0', dim: '#103c31', hot: '#e8fff8', bg: '#030606' }) {
        const on = this.running()
        const unset = !this.cfg.command
        return {
            bg: on ? t.dim : '#14181d',
            fg: unset ? '#8a949e' : on ? t.hot : '#c8d2dc',
            text: unset ? 'Set a\ncommand' : this.label,
            fontSize: unset ? 13 : 18,
            font: 'sans',
            bold: true,
            radius: 6,
            borderWidth: 2,
            borderColor: on ? t.main : t.dim,
            // A lit bar along the bottom while it's running
            barPos: on ? 'bottom' : 'none',
            barColor: t.main,
            barSize: 5,
        }
    }

    // A tap: start it, or ask it to close
    press() {
        const { command } = this.cfg
        if (!command || !this.pattern) return {}
        const signal = this.signalAction('TERM')
        return signal ?? { action: { type: 'command', command }, redraw: true }
    }

    // Held: kill it outright
    hold() {
        return this.signalAction('KILL') ?? {}
    }

    // Signal whatever is running right now, by pid. Null when nothing is.
    signalAction(signal) {
        if (!this.pattern) return null
        const pids = processWatch.pidsNow(this.pattern)
        if (!pids.length) return null
        return { action: { type: 'command', command: `kill -${signal} ${pids.join(' ')} 2>/dev/null` }, redraw: true }
    }
}

registerButtonApps('core', { launch: LaunchApp })
