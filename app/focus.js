// Which app window has focus, for pages that show while an app is in front
// (X11: reads _NET_ACTIVE_WINDOW with xprop; on Wayland there's no general
// way to ask, so nothing is reported). Emits 'focus' { cls, instance, title, pid }
// when the focused window changes. Our own windows don't count, so clicking
// into the editor doesn't switch pages.
import { EventEmitter } from 'node:events'
import { execFile } from 'node:child_process'

const POLL_MS = 700
const xprop = args => new Promise(resolve => execFile('xprop', args, { timeout: 1500 }, (err, out) => resolve(err ? '' : out)))

export class FocusWatcher extends EventEmitter {
    current = null   // the focused window, ours included
    lastOther = null // the last focused window that isn't ours

    start() {
        if (!process.env.DISPLAY) return
        this.timer = setInterval(() => this.poll(), POLL_MS)
        this.poll()
    }

    stop() { clearInterval(this.timer) }

    async poll() {
        if (this.polling) return
        this.polling = true
        try {
            const id = /window id # (0x[0-9a-f]+)/i.exec(await xprop(['-root', '_NET_ACTIVE_WINDOW']))?.[1]
            if (!id || id === '0x0') return
            const out = await xprop(['-id', id, 'WM_CLASS', '_NET_WM_NAME', '_NET_WM_PID'])
            const cls = /WM_CLASS\(\w+\) = "([^"]*)", "([^"]*)"/.exec(out)
            const win = {
                id,
                instance: cls?.[1] ?? '',
                cls: cls?.[2] ?? '',
                title: /_NET_WM_NAME\(\w+\) = "(.*)"/.exec(out)?.[1] ?? '',
                pid: Number(/_NET_WM_PID\(\w+\) = (\d+)/.exec(out)?.[1]) || null,
            }
            const key = `${win.id}|${win.title}`
            if (key === this.lastKey) return
            this.lastKey = key
            this.current = win
            if (win.pid === process.pid) return
            const changed = win.cls !== this.lastOther?.cls || win.title !== this.lastOther?.title
            this.lastOther = win
            if (changed) this.emit('focus', win)
        } finally { this.polling = false }
    }
}

// Does a window match a page's rule { field: 'class' | 'title', value }?
// Case-insensitive "contains"; class matches either part of WM_CLASS.
export function focusMatches(rule, win) {
    const v = String(rule.value ?? '').trim().toLowerCase()
    if (!v || !win) return false
    if (rule.field === 'title') return win.title.toLowerCase().includes(v)
    return win.cls.toLowerCase().includes(v) || win.instance.toLowerCase().includes(v)
}
