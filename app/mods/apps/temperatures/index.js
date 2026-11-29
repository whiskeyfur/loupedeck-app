// The Temperatures stat key. Its registered id stays 'sys-temp', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp, MONITOR } from '../_shared/stat-app.js'

class TempApp extends StatApp {
    static defaultActions = MONITOR('-r')
    static title = 'Temperatures'
    static description = 'CPU temperature, with the coolant (liquid cooler) or GPU'
    read() { const d = this.d; return ['TEMP', d.cpuTemp != null ? d.cpuTemp : null, d.cpuTemp != null ? `${Math.round(d.cpuTemp)}°` : '–', d.coolant != null ? `coolant ${d.coolant.toFixed(1)}°` : d.gpuTemp != null ? `gpu ${Math.round(d.gpuTemp)}°` : ''] }
}

registerButtonApps('none', { 'sys-temp': TempApp })
