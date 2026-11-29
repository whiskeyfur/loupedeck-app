// The Network stat key. Its registered id stays 'sys-net', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp, MONITOR, rate } from '../_shared/stat-app.js'

class NetApp extends StatApp {
    static defaultActions = MONITOR('-r')
    static title = 'Network'
    static description = 'Download and upload rates'
    read() { const d = this.d; return ['NET', null, `↓${rate(d.netDown).replace(' ', '')}`, `↑ ${rate(d.netUp)}`] }
}

registerButtonApps('none', { 'sys-net': NetApp })
