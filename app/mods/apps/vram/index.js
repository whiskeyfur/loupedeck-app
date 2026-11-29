// The VRAM stat key. Its registered id stays 'sys-vram', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp, bytes } from '../_shared/stat-app.js'

class VramApp extends StatApp {
    static defaultActions = [{ type: 'command', command: 'nvidia-settings' }]
    static title = 'VRAM'
    static description = 'Graphics memory in use'
    read() { const d = this.d, pct = d.gpuMemTotal ? 100 * d.gpuMemUsed / d.gpuMemTotal : null; return ['VRAM', pct, pct != null ? `${Math.round(pct)}%` : 'n/a', d.gpuMemTotal ? `${bytes(d.gpuMemUsed)}/${bytes(d.gpuMemTotal)}` : ''] }
}

registerButtonApps('none', { 'sys-vram': VramApp })
