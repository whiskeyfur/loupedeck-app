// This computer's vital signs for the Desktop stat button apps: CPU load and
// temperature, GPU load / memory / temperature (NVIDIA via nvidia-smi, or
// AMD via sysfs), RAM, swap, the root disk, network rates, load average,
// uptime and any liquid-cooler coolant temperature. Sampled every 2 s while
// something uses it; emits 'update'.
import { EventEmitter } from 'node:events'
import { readFile, readdir, statfs } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import os from 'node:os'

const SAMPLE_MS = 2000
const read = f => readFile(f, 'utf8').catch(() => null)
const nvidia = () => new Promise(resolve => execFile('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,name', '--format=csv,noheader,nounits'], { timeout: 1500 }, (err, out) => {
    if (err || !out) return resolve(null)
    const [util, used, total, temp, power, ...name] = out.split('\n')[0].split(',').map(s => s.trim())
    resolve({ util: Number(util), memUsed: Number(used), memTotal: Number(total), temp: Number(temp), power: Number(power), name: name.join(',') })
}))

class SystemStats extends EventEmitter {
    data = {}
    users = 0

    // Started by the first app that needs it
    use() {
        if (this.users++ === 0) { this.timer = setInterval(() => this.sample(), SAMPLE_MS); this.sample() }
    }

    async sample() {
        const d = {}
        // CPU: busy share of the time since the last sample
        const cpu = (await read('/proc/stat'))?.split('\n')[0].trim().split(/\s+/).slice(1).map(Number)
        if (cpu) {
            const idle = cpu[3] + (cpu[4] ?? 0), total = cpu.reduce((a, b) => a + b, 0)
            if (this.lastCpu) d.cpu = Math.max(0, Math.min(100, 100 * (1 - (idle - this.lastCpu.idle) / Math.max(1, total - this.lastCpu.total))))
            this.lastCpu = { idle, total }
        }
        // Memory and swap
        const mem = Object.fromEntries(((await read('/proc/meminfo')) ?? '').split('\n').map(l => l.split(':')).filter(p => p.length === 2).map(([k, v]) => [k, parseInt(v) * 1024]))
        if (mem.MemTotal) { d.memUsed = mem.MemTotal - mem.MemAvailable; d.memTotal = mem.MemTotal; d.mem = 100 * d.memUsed / d.memTotal }
        if (mem.SwapTotal) { d.swapUsed = mem.SwapTotal - mem.SwapFree; d.swapTotal = mem.SwapTotal }
        // Temperatures from the hardware sensors
        for (const h of await readdir('/sys/class/hwmon').catch(() => [])) {
            const name = (await read(`/sys/class/hwmon/${h}/name`))?.trim()
            const t = Number(await read(`/sys/class/hwmon/${h}/temp1_input`)) / 1000
            const label = (await read(`/sys/class/hwmon/${h}/temp1_label`))?.trim()
            if (!t) continue
            if (['k10temp', 'coretemp', 'zenpower'].includes(name)) d.cpuTemp ??= t
            else if (/coolant/i.test(label ?? '')) d.coolant = t
            else if (name === 'amdgpu') d.gpuTemp ??= t
            else if (name === 'nvme') d.diskTemp ??= t
        }
        // GPU
        const nv = await nvidia()
        if (nv) Object.assign(d, { gpu: nv.util, gpuMemUsed: nv.memUsed * 1048576, gpuMemTotal: nv.memTotal * 1048576, gpuTemp: nv.temp, gpuPower: nv.power, gpuName: nv.name })
        else {
            for (const c of await readdir('/sys/class/drm').catch(() => [])) {
                const busy = await read(`/sys/class/drm/${c}/device/gpu_busy_percent`)
                if (busy == null) continue
                d.gpu = Number(busy)
                d.gpuMemUsed = Number(await read(`/sys/class/drm/${c}/device/mem_info_vram_used`)) || undefined
                d.gpuMemTotal = Number(await read(`/sys/class/drm/${c}/device/mem_info_vram_total`)) || undefined
                break
            }
        }
        // Root disk
        try { const s = await statfs('/'); d.diskTotal = s.blocks * s.bsize; d.diskUsed = (s.blocks - s.bfree) * s.bsize; d.disk = 100 * d.diskUsed / d.diskTotal } catch {}
        // Network: bytes per second in and out, all interfaces but loopback
        const net = ((await read('/proc/net/dev')) ?? '').split('\n').slice(2).map(l => l.trim().split(/[:\s]+/)).filter(p => p[0] && p[0] !== 'lo')
        const rx = net.reduce((n, p) => n + Number(p[1] || 0), 0), tx = net.reduce((n, p) => n + Number(p[9] || 0), 0), now = Date.now()
        if (this.lastNet) { const dt = (now - this.lastNet.at) / 1000; d.netDown = Math.max(0, (rx - this.lastNet.rx) / dt); d.netUp = Math.max(0, (tx - this.lastNet.tx) / dt) }
        this.lastNet = { rx, tx, at: now }
        d.load = os.loadavg()
        d.cores = os.cpus().length
        d.uptime = os.uptime()
        this.data = d
        this.emit('update')
    }
}

export const systemStats = new SystemStats()
systemStats.setMaxListeners(0)
