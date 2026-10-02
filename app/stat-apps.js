// Desktop button apps showing this computer's stats, one per key (1×1, can
// be made bigger): CPU, GPU, VRAM, RAM, disk, network, temperatures, load.
// Display only; redrawn as the numbers change (system-stats.js).
import { registerButtonApps } from './button-apps.js'
import { systemStats } from './system-stats.js'

const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'
function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}
const bytes = n => n == null ? '–' : n >= 1e12 ? `${(n / 1e12).toFixed(1)}T` : n >= 1e9 ? `${(n / 1e9).toFixed(1)}G` : n >= 1e6 ? `${(n / 1e6).toFixed(0)}M` : `${(n / 1e3).toFixed(0)}K`
const rate = n => n == null ? '–' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB/s` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} KB/s` : `${Math.round(n)} B/s`
// Gauge colour: the theme's until it runs hot
const level = (pct, t) => pct == null ? t.dim : pct >= 90 ? '#ff3030' : pct >= 70 ? '#ffb000' : t.main

class StatApp {
    static live = true
    static display = true
    static min = [1, 1]
    static max = [3, 3]
    static size = [1, 1]
    constructor(record) { this.record = record; systemStats.use() }
    get d() { return systemStats.data }
    // [label, percent for the arc (or null), big value, small line]
    read() { return ['', null, '–', ''] }
    state() { return { display: true, sig: JSON.stringify(this.read()) } }
    press() { return {} }
    // Drawn inside a margin: on Loupedeck-style touch screens the dividers
    // between keys cover the edges of each key's picture
    draw(ctx, w, h, t) {
        const [label, pct, value, sub] = this.read()
        ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h)
        const m = Math.min(w, h) * 0.13, iw = w - 2 * m, ih = h - 2 * m
        const cx = w / 2, cy = m + ih * 0.52, r = Math.min(iw, ih) * 0.33
        ctx.lineCap = 'round'; ctx.lineWidth = Math.max(3, r * 0.16)
        ctx.strokeStyle = t.dim; ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke()
        if (pct != null) { ctx.strokeStyle = level(pct, t); ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * Math.max(0.01, Math.min(1, pct / 100)))); ctx.stroke() }
        ctx.lineCap = 'butt'
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillStyle = t.main; fit(ctx, label, HUD, ih * 0.15, iw * 0.9); ctx.fillText(label, cx, m + ih * 0.08)
        ctx.fillStyle = t.hot; fit(ctx, value, HUD, r * 0.66, r * 1.55); ctx.fillText(value, cx, cy)
        if (sub) { ctx.fillStyle = t.accent ?? t.hot; fit(ctx, sub, MONO, ih * 0.12, iw * 0.98, 'normal'); ctx.fillText(sub, cx, m + ih * 0.93) }
    }
}

// What a press opens by default (changeable per app in the editor)
const MONITOR = proc => [{ type: 'command', command: `gnome-system-monitor ${proc}` }]

class CpuApp extends StatApp {
    static defaultActions = MONITOR('-p')
    static title = 'CPU'
    static description = 'CPU load, with its temperature'
    read() { const d = this.d; return ['CPU', d.cpu ?? null, d.cpu != null ? `${Math.round(d.cpu)}%` : '–', d.cpuTemp != null ? `${Math.round(d.cpuTemp)}°C` : `${d.cores ?? ''} cores`] }
}
class GpuApp extends StatApp {
    static defaultActions = [{ type: 'command', command: 'nvidia-settings' }]
    static title = 'GPU'
    static description = 'GPU load, with its temperature and power'
    read() { const d = this.d; return ['GPU', d.gpu ?? null, d.gpu != null ? `${Math.round(d.gpu)}%` : 'n/a', [d.gpuTemp != null ? `${Math.round(d.gpuTemp)}°C` : '', d.gpuPower ? `${Math.round(d.gpuPower)}W` : ''].filter(Boolean).join(' ')] }
}
class VramApp extends StatApp {
    static defaultActions = [{ type: 'command', command: 'nvidia-settings' }]
    static title = 'VRAM'
    static description = 'Graphics memory in use'
    read() { const d = this.d, pct = d.gpuMemTotal ? 100 * d.gpuMemUsed / d.gpuMemTotal : null; return ['VRAM', pct, pct != null ? `${Math.round(pct)}%` : 'n/a', d.gpuMemTotal ? `${bytes(d.gpuMemUsed)}/${bytes(d.gpuMemTotal)}` : ''] }
}
class MemApp extends StatApp {
    static defaultActions = MONITOR('-p')
    static title = 'Memory'
    static description = 'Physical memory (RAM) in use'
    read() { const d = this.d; return ['RAM', d.mem ?? null, d.mem != null ? `${Math.round(d.mem)}%` : '–', d.memTotal ? `${bytes(d.memUsed)}/${bytes(d.memTotal)}` : ''] }
}
class SwapApp extends StatApp {
    static defaultActions = MONITOR('-r')
    static title = 'Swap'
    static description = 'Swap space in use'
    read() { const d = this.d, pct = d.swapTotal ? 100 * d.swapUsed / d.swapTotal : null; return ['SWAP', pct, pct != null ? `${Math.round(pct)}%` : 'none', d.swapTotal ? `${bytes(d.swapUsed)}/${bytes(d.swapTotal)}` : 'no swap'] }
}
class DiskApp extends StatApp {
    static defaultActions = [{ type: 'command', command: 'baobab' }]
    static title = 'Disk'
    static description = 'The root disk: space used'
    read() { const d = this.d; return ['DISK', d.disk ?? null, d.disk != null ? `${Math.round(d.disk)}%` : '–', d.diskTotal ? `${bytes(d.diskTotal - d.diskUsed)} free` : ''] }
}
class NetApp extends StatApp {
    static defaultActions = MONITOR('-r')
    static title = 'Network'
    static description = 'Download and upload rates'
    read() { const d = this.d; return ['NET', null, `↓${rate(d.netDown).replace(' ', '')}`, `↑ ${rate(d.netUp)}`] }
}
class TempApp extends StatApp {
    static defaultActions = MONITOR('-r')
    static title = 'Temperatures'
    static description = 'CPU temperature, with the coolant (liquid cooler) or GPU'
    read() { const d = this.d; return ['TEMP', d.cpuTemp != null ? d.cpuTemp : null, d.cpuTemp != null ? `${Math.round(d.cpuTemp)}°` : '–', d.coolant != null ? `coolant ${d.coolant.toFixed(1)}°` : d.gpuTemp != null ? `gpu ${Math.round(d.gpuTemp)}°` : ''] }
}
class LoadApp extends StatApp {
    static defaultActions = MONITOR('-p')
    static title = 'Load & uptime'
    static description = 'Load average (1 minute) and how long the computer has been up'
    read() {
        const d = this.d, up = d.uptime ?? 0
        const upText = up > 86400 ? `${Math.floor(up / 86400)}d ${Math.floor(up / 3600) % 24}h` : `${Math.floor(up / 3600)}h ${Math.floor(up / 60) % 60}m`
        return ['LOAD', d.load && d.cores ? 100 * d.load[0] / d.cores : null, d.load ? d.load[0].toFixed(2) : '–', `up ${upText}`]
    }
}

// On Desktop pages ('none' is the Desktop module)
registerButtonApps('none', { 'sys-cpu': CpuApp, 'sys-gpu': GpuApp, 'sys-vram': VramApp, 'sys-mem': MemApp, 'sys-swap': SwapApp, 'sys-disk': DiskApp, 'sys-net': NetApp, 'sys-temp': TempApp, 'sys-load': LoadApp })
