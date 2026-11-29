// The Swap stat key. Its registered id stays 'sys-swap', so a page
// that already uses it keeps working whatever this directory is called.
import { registerButtonApps } from '../../../button-apps.js'
import { StatApp, MONITOR, bytes } from '../_shared/stat-app.js'

class SwapApp extends StatApp {
    static defaultActions = MONITOR('-r')
    static title = 'Swap'
    static description = 'Swap space in use'
    read() { const d = this.d, pct = d.swapTotal ? 100 * d.swapUsed / d.swapTotal : null; return ['SWAP', pct, pct != null ? `${Math.round(pct)}%` : 'none', d.swapTotal ? `${bytes(d.swapUsed)}/${bytes(d.swapTotal)}` : 'no swap'] }
}

registerButtonApps('none', { 'sys-swap': SwapApp })
