// Node side of the virtual keyboard: runs keyboard.py and sends it key combos.
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HELPER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'keyboard.py')

const ALIASES = {
    ctrl: 'LEFTCTRL', control: 'LEFTCTRL', lctrl: 'LEFTCTRL', rctrl: 'RIGHTCTRL',
    shift: 'LEFTSHIFT', lshift: 'LEFTSHIFT', rshift: 'RIGHTSHIFT',
    alt: 'LEFTALT', lalt: 'LEFTALT', ralt: 'RIGHTALT', altgr: 'RIGHTALT',
    super: 'LEFTMETA', win: 'LEFTMETA', meta: 'LEFTMETA',
    return: 'ENTER', escape: 'ESC', del: 'DELETE', ins: 'INSERT',
    pgup: 'PAGEUP', pgdn: 'PAGEDOWN', printscreen: 'SYSRQ',
    equals: 'EQUAL', period: 'DOT', '[': 'LEFTBRACE', ']': 'RIGHTBRACE',
    kpmultiply: 'KPASTERISK', kpdivide: 'KPSLASH', kpdecimal: 'KPDOT',
}

// "ctrl+shift+g" -> ["KEY_LEFTCTRL", "KEY_LEFTSHIFT", "KEY_G"]
export function parseCombo(combo) {
    return String(combo || '').split('+').map(s => s.trim().toLowerCase()).filter(Boolean)
        .map(k => `KEY_${ALIASES[k] ?? k.toUpperCase()}`)
}

export class VirtualKeyboard extends EventEmitter {
    status = 'starting'
    start() {
        this.proc = spawn('python3', [HELPER], { stdio: ['pipe', 'pipe', 'pipe'] })
        this.pending = []
        createInterface({ input: this.proc.stdout }).on('line', line => {
            if (line === 'ready') return this.setStatus('ready')
            const resolve = this.pending.shift()
            resolve?.(line === 'ok' ? null : line.replace(/^error /, ''))
        })
        let stderr = ''
        this.proc.stderr.on('data', d => { stderr += d })
        this.proc.on('exit', code => {
            this.setStatus(`stopped (${(stderr.trim().split('\n').pop() || `exit ${code}`).slice(0, 160)})`)
            for (const r of this.pending.splice(0)) r('keyboard helper stopped')
        })
    }
    setStatus(s) {
        this.status = s
        this.emit('status', s)
    }
    // Resolves to null on success or an error string
    send({ keys, mode = 'tap', hold = 60 }) {
        if (this.status !== 'ready') return Promise.resolve(`virtual keyboard ${this.status}`)
        const codes = parseCombo(keys)
        if (!codes.length) return Promise.resolve('no keys set')
        return new Promise(resolve => {
            this.pending.push(resolve)
            this.proc.stdin.write(JSON.stringify({ keys: codes, mode, hold }) + '\n')
        })
    }
    stop() {
        this.proc?.stdin.end()
    }
}
