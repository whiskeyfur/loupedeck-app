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
    sawWindow = false // whether anything real has ever been read

    // Whether this session can be asked at all, and why not if it can't.
    // Wayland has no general way to ask which window has focus; XWayland
    // answers for X11 clients only, and on a Wayland desktop there usually
    // aren't any, so pages that follow an app can't work there.
    status() {
        const wayland = (process.env.XDG_SESSION_TYPE ?? '').toLowerCase() === 'wayland'
        if (!process.env.DISPLAY) return { works: false, reason: 'no X display to ask' }
        if (this.sawWindow) return { works: true, reason: '' }
        if (wayland) return { works: false, reason: "this is a Wayland session, and there's no general way to ask Wayland which window has focus. Pages that follow an app only work on X11." }
        return { works: false, reason: 'no window has been in focus yet' }
    }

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
            // A window with no class, no title and no pid isn't an app: under
            // XWayland the root's _NET_ACTIVE_WINDOW points at an internal
            // window of the X server, which answers nothing. Taking it as the
            // focused app is how "the app last in focus" ended up empty.
            if (!win.instance && !win.cls && !win.title) return
            this.sawWindow = true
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
