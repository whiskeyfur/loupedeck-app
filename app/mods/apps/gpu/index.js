// The GPU stat key. Its registered id stays 'sys-gpu', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp } from '../_shared/stat-app.js'

class GpuApp extends StatApp {
    static defaultActions = [{ type: 'command', command: 'nvidia-settings' }]
    static title = 'GPU'
    static description = 'GPU load, with its temperature and power'
    read() { const d = this.d; return ['GPU', d.gpu ?? null, d.gpu != null ? `${Math.round(d.gpu)}%` : 'n/a', [d.gpuTemp != null ? `${Math.round(d.gpuTemp)}°C` : '', d.gpuPower ? `${Math.round(d.gpuPower)}W` : ''].filter(Boolean).join(' ')] }
}

registerButtonApps('none', { 'sys-gpu': GpuApp })
