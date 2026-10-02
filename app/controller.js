// Owns the device, the profile and the virtual keyboard. Turns device input
// into actions, and keeps the device's screens and LEDs in sync with the
// current state of every control.
import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import path from 'node:path'
import { openCT } from '../src/device.js'
import { CONTROLS, CONTROL_BY_ID, STRIP_SLOTS, defaultProfile, defaultState } from './controls.js'
import { renderState } from './render.js'
import { VirtualKeyboard } from './keyboard.js'
import { getEliteBindings } from './elite.js'

const RETRY_MS = 3000
const sleep = ms => new Promise(res => setTimeout(res, ms))

export class Controller extends EventEmitter {
    constructor({ profilePath }) {
        super()
        this.profilePath = profilePath
        this.device = null
        this.deviceStatus = 'connecting'
        this.keyboard = new VirtualKeyboard()
        this.keyboard.on('status', s => {
            this.emit('status', this.status())
            if (s !== 'ready') this.log(`Virtual keyboard ${s}`)
        })
        this.touchKeys = new Map() // touch id -> key control id
        this.drawQueue = Promise.resolve()
    }

    async start() {
        this.profile = await this.loadProfile()
        this.keyboard.start()
        this.connectLoop()
    }

    async stop() {
        this.stopping = true
        this.keyboard.stop()
        await this.drawQueue.catch(() => {})
        await this.device?.close()
    }

    status() {
        return { device: this.deviceStatus, keyboard: this.keyboard.status }
    }

    log(message) {
        this.emit('log', { time: Date.now(), message })
    }

    // ---- profile ----

    async loadProfile() {
        const fresh = defaultProfile()
        try {
            const saved = JSON.parse(await readFile(this.profilePath, 'utf8'))
            // Fill in any controls missing from an older profile
            for (const c of CONTROLS) if (!saved.controls?.[c.id]?.states?.length) (saved.controls ??= {})[c.id] = fresh.controls[c.id]
            return saved
        } catch (err) {
            if (err.code !== 'ENOENT') this.log(`Couldn't read profile (${err.message}); starting fresh`)
            return fresh
        }
    }

    saveProfile() {
        clearTimeout(this.saveTimer)
        this.saveTimer = setTimeout(async () => {
            await mkdir(path.dirname(this.profilePath), { recursive: true })
            const tmp = `${this.profilePath}.tmp`
            await writeFile(tmp, JSON.stringify(this.profile, null, 2))
            await rename(tmp, this.profilePath)
        }, 300)
    }

    updateControl(id, data) {
        const c = this.profile.controls[id]
        c.states = data.states.length ? data.states : [defaultState(CONTROL_BY_ID[id])]
        c.current = Math.min(Math.max(0, data.current ?? c.current), c.states.length - 1)
        this.saveProfile()
        return this.refresh(id)
    }

    setCurrent(id, index) {
        const c = this.profile.controls[id]
        const n = c.states.length
        c.current = ((index % n) + n) % n
        this.saveProfile()
        this.emit('current', { id, current: c.current })
        return this.refresh(id)
    }

    setBrightness(value) {
        this.profile.brightness = value
        this.saveProfile()
        return this.device?.setBrightness(value)
    }

    currentState(id) {
        const c = this.profile.controls[id]
        return c.states[c.current] ?? c.states[0]
    }

    // ---- rendering ----

    async preview(id) {
        const control = CONTROL_BY_ID[id]
        const states = this.profile.controls[id].states
        if (!control.display) return states.map(() => null)
        return Promise.all(states.map(async s => (await renderState(s, control.display.w, control.display.h)).toDataURL()))
    }

    async allPreviews() {
        const out = {}
        for (const c of CONTROLS) out[c.id] = await this.preview(c.id)
        return out
    }

    // Re-render one control in the editor and on the device
    async refresh(id) {
        this.emit('preview', { id, images: await this.preview(id) })
        await this.pushToDevice(id)
    }

    pushToDevice(id) {
        const job = async () => {
            const device = this.device
            if (!device) return
            const control = CONTROL_BY_ID[id]
            const state = this.currentState(id)
            if (control.led) await device.setButtonColor({ id: Number(id.slice(3)), color: state.led || '#000000' })
            if (!control.display) return
            const canvas = await renderState(state, control.display.w, control.display.h)
            const paint = ctx => ctx.drawImage(canvas, 0, 0)
            if (control.kind === 'key') await device.drawKey(Number(id.slice(3)), paint)
            else if (control.kind === 'dial') await device.drawScreen('knob', paint)
            else if (control.kind === 'knob') {
                const [screen, row] = STRIP_SLOTS[id]
                await device.drawCanvas({ id: screen, width: 60, height: 90, y: row * 90 }, paint)
            }
        }
        // One device write at a time so images never interleave
        this.drawQueue = this.drawQueue.then(job).catch(err => this.log(`Draw failed for ${id}: ${err.message}`))
        return this.drawQueue
    }

    async syncAll() {
        await this.device?.setBrightness(this.profile.brightness ?? 0.8)
        for (const c of CONTROLS) await this.pushToDevice(c.id)
    }

    // ---- device ----

    async connectLoop() {
        while (!this.stopping && !this.device) {
            try {
                const device = await openCT({ reconnectInterval: false })
                this.attach(device)
                const info = await Promise.race([device.getInfo(), sleep(2000).then(() => ({}))])
                this.setDeviceStatus('connected')
                this.log(`Connected to ${device.type}${info.version ? ` (firmware ${info.version})` : ''}`)
                await this.syncAll()
            } catch (err) {
                this.setDeviceStatus(`not connected: ${err.message}`)
                await sleep(RETRY_MS)
            }
        }
    }

    setDeviceStatus(s) {
        this.deviceStatus = s
        this.emit('status', this.status())
    }

    attach(device) {
        this.device = device
        device.on('down', ({ id }) => this.trigger(this.mapButton(id), 'press'))
        device.on('up', ({ id }) => this.trigger(this.mapButton(id), 'release'))
        device.on('rotate', ({ id, delta }) => {
            const trig = delta > 0 ? 'cw' : 'ccw'
            for (let i = 0; i < Math.abs(delta); i++) this.trigger(id, trig)
        })
        device.on('touchstart', ({ changedTouches }) => {
            for (const t of changedTouches) {
                if (t.target.screen !== 'center' || t.target.key === undefined) continue
                const id = `key${t.target.key}`
                this.touchKeys.set(t.id, id)
                this.trigger(id, 'press')
            }
        })
        device.on('touchend', ({ changedTouches }) => {
            for (const t of changedTouches) {
                const id = this.touchKeys.get(t.id)
                if (!id) continue
                this.touchKeys.delete(t.id)
                this.trigger(id, 'release')
            }
        })
        device.on('disconnect', err => {
            if (this.device !== device) return
            this.device = null
            this.touchKeys.clear()
            if (this.stopping) return
            this.setDeviceStatus('disconnected, retrying')
            this.log(`Device disconnected${err ? `: ${err.message}` : ''}`)
            setTimeout(() => this.connectLoop(), RETRY_MS)
        })
    }

    mapButton(id) {
        return typeof id === 'number' ? `btn${id}` : id
    }

    // ---- actions ----

    async trigger(id, trig) {
        if (!CONTROL_BY_ID[id]) return
        this.emit('input', { id, trigger: trig })
        const actions = this.currentState(id).actions?.[trig] ?? []
        for (const action of actions) {
            try {
                await this.runAction(id, action)
            } catch (err) {
                this.log(`${CONTROL_BY_ID[id].label} ${trig}: ${err.message}`)
            }
        }
    }

    async runAction(id, a) {
        switch (a.type) {
        case 'key': {
            const err = await this.keyboard.send({ keys: a.keys, mode: a.mode, hold: Number(a.hold) || 60 })
            if (err) throw new Error(`key "${a.keys}": ${err}`)
            break
        }
        case 'elite': {
            const { actions } = await getEliteBindings()
            const bound = actions[a.action]
            if (!bound) throw new Error(`Elite action "${a.action}" not found in your bindings`)
            if (!bound.combo) throw new Error(`Elite action "${bound.name}" has no keyboard key bound in the game`)
            const err = await this.keyboard.send({ keys: bound.combo, mode: a.mode, hold: Number(a.hold) || 60 })
            if (err) throw new Error(`Elite "${bound.name}" (${bound.combo}): ${err}`)
            break
        }
        case 'command':
            if (!a.command?.trim()) return
            spawn('sh', ['-c', a.command], { detached: true, stdio: 'ignore' }).on('error', e => this.log(`Command failed: ${e.message}`)).unref()
            break
        case 'state': {
            const c = this.profile.controls[a.target || id]
            if (!c) throw new Error(`no control ${a.target}`)
            const target = a.target || id
            if (a.op === 'next') await this.setCurrent(target, c.current + 1)
            else if (a.op === 'prev') await this.setCurrent(target, c.current - 1)
            else await this.setCurrent(target, Number(a.index) || 0)
            break
        }
        case 'delay':
            await sleep(Number(a.ms) || 0)
            break
        default:
            throw new Error(`unknown action type ${a.type}`)
        }
    }
}
