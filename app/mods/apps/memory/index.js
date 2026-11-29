// The Memory stat key. Its registered id stays 'sys-mem', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp, MONITOR, bytes } from '../_shared/stat-app.js'

class MemApp extends StatApp {
    static defaultActions = MONITOR('-p')
    static title = 'Memory'
    static description = 'Physical memory (RAM) in use'
    read() { const d = this.d; return ['RAM', d.mem ?? null, d.mem != null ? `${Math.round(d.mem)}%` : '–', d.memTotal ? `${bytes(d.memUsed)}/${bytes(d.memTotal)}` : ''] }
}

registerButtonApps('none', { 'sys-mem': MemApp })
