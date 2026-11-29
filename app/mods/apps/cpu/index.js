// The CPU stat key. Its registered id stays 'sys-cpu', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp, MONITOR } from '../_shared/stat-app.js'

class CpuApp extends StatApp {
    static defaultActions = MONITOR('-p')
    static title = 'CPU'
    static description = 'CPU load, with its temperature'
    read() { const d = this.d; return ['CPU', d.cpu ?? null, d.cpu != null ? `${Math.round(d.cpu)}%` : '–', d.cpuTemp != null ? `${Math.round(d.cpuTemp)}°C` : `${d.cores ?? ''} cores`] }
}

registerButtonApps('none', { 'sys-cpu': CpuApp })
