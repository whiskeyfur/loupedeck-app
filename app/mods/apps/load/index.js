// The Load & uptime stat key. Its registered id stays 'sys-load', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp, MONITOR } from '../_shared/stat-app.js'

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

registerButtonApps('none', { 'sys-load': LoadApp })
