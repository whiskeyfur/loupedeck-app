// The Disk stat key. Its registered id stays 'sys-disk', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp, bytes } from '../_shared/stat-app.js'

class DiskApp extends StatApp {
    static defaultActions = [{ type: 'command', command: 'baobab' }]
    static title = 'Disk'
    static description = 'The root disk: space used'
    read() { const d = this.d; return ['DISK', d.disk ?? null, d.disk != null ? `${Math.round(d.disk)}%` : '–', d.diskTotal ? `${bytes(d.diskTotal - d.diskUsed)} free` : ''] }
}

registerButtonApps('none', { 'sys-disk': DiskApp })
