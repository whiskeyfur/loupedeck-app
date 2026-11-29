// The desktop's output volume, for bars and anything else that wants it as a
// number (values.js). Read from WirePlumber (`wpctl`), falling back to
// PulseAudio's `pactl` -- whichever is there; nothing on a machine with
// neither, and the value simply stays null.
//
// Polled like system-stats.js rather than subscribed to: both tools can watch
// for changes, but that means holding a child process open for the life of the
// app to track one number, and a tap on a strip only redraws every few hundred
// milliseconds anyway.
import { EventEmitter } from 'node:events'
import { execFile } from 'node:child_process'

const SAMPLE_MS = 1000

const run = (cmd, args) => new Promise(resolve => {
    execFile(cmd, args, { timeout: 1500 }, (err, out) => resolve(err ? null : String(out)))
})

// `wpctl get-volume @DEFAULT_AUDIO_SINK@` -> "Volume: 0.40" (" [MUTED]" when muted)
function parseWpctl(out) {
    const m = /Volume:\s*([\d.]+)/.exec(out ?? '')
    if (!m) return null
    return { volume: Math.round(Number(m[1]) * 100), muted: /\[MUTED\]/.test(out) }
}

// `pactl get-sink-volume @DEFAULT_SINK@` -> "... front-left: 26214 /  40% / ..."
// Several channels: the loudest stands for the sink, the way a mixer shows it.
function parsePactl(volOut, muteOut) {
    const all = [...String(volOut ?? '').matchAll(/(\d+)%/g)].map(m => Number(m[1]))
    if (!all.length) return null
    return { volume: Math.max(...all), muted: /Mute:\s*yes/i.test(muteOut ?? '') }
}

class Volume extends EventEmitter {
    data = { volume: null, muted: false }
    users = 0
    tool = null // 'wpctl' | 'pactl' | 'none', settled on the first sample

    // Started by the first thing that needs it
    use() {
        if (this.users++ === 0) { this.timer = setInterval(() => this.sample(), SAMPLE_MS); this.sample() }
    }

    release() {
        if (this.users > 0 && --this.users === 0) { clearInterval(this.timer); this.timer = null }
    }

    async sample() {
        const got = await this.read()
        const before = JSON.stringify(this.data)
        this.data = got ?? { volume: null, muted: false }
        if (JSON.stringify(this.data) !== before) this.emit('update')
    }

    async read() {
        if (this.tool !== 'pactl') {
            const got = parseWpctl(await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']))
            if (got) { this.tool = 'wpctl'; return got }
            if (this.tool === 'wpctl') return null // it was there and has stopped answering
        }
        if (this.tool !== 'wpctl') {
            const got = parsePactl(await run('pactl', ['get-sink-volume', '@DEFAULT_SINK@']), await run('pactl', ['get-sink-mute', '@DEFAULT_SINK@']))
            if (got) { this.tool = 'pactl'; return got }
        }
        this.tool ??= 'none'
        return null
    }
}

export const volume = new Volume()
volume.setMaxListeners(0)
