// The panel icon. The app keeps running with its window closed (it only needs
// the window to be edited, not to drive the devices), so the icon is how you
// get back to it, and the only thing that really quits it.
//
// On Linux this is an AppIndicator (a StatusNotifierItem) wherever one is
// supported, and those never report a plain click: the menu IS the icon's
// whole interaction. So "Show window" has to be a menu item, first in the
// list, rather than something you click the icon for. The click handler below
// is for the older GtkStatusIcon tray, which does report clicks.
import { Tray, Menu, nativeImage } from 'electron'

const CONNECTED = '●', OFF = '○'
// Device statuses can be a whole sentence ("not connected: no Loupedeck CT
// with serial ... plugged in"); the menu only has room for the gist
const short = (s, n = 44) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

export class AppTray {
    // devices() -> [{ id, name, status }] · game() -> the active game's name or null
    // show()/hide() the main window · visible() -> is it on screen
    // select(id) brings the window up on that device · quit() really quits
    constructor({ icon, devices, game, show, hide, visible, select, quit }) {
        Object.assign(this, { devices, game, show, hide, visible, select, quit })
        const image = nativeImage.createFromPath(icon)
        // Linux panels scale the icon themselves; macOS wants it as a template
        this.tray = new Tray(image)
        this.tray.setTitle?.('')
        this.tray.on('click', () => this.toggle())
        this.refresh()
    }

    toggle() {
        if (this.visible()) this.hide()
        else this.show()
    }

    refresh() {
        // Things still settle after the tray goes on the way out (the keyboard
        // helper's exit reports a status change, which redraws the device list),
        // and touching a destroyed Tray throws
        if (!this.tray || this.tray.isDestroyed()) return
        const list = this.devices()
        const connected = list.filter(d => d.status === 'connected')
        const game = this.game()
        const template = [
            { label: this.visible() ? 'Hide window' : 'Show window', click: () => this.toggle() },
            { type: 'separator' },
        ]
        if (list.length) {
            template.push({ label: list.length === 1 ? 'Device' : 'Devices', enabled: false })
            for (const d of list) {
                const mark = d.status === 'connected' ? CONNECTED : OFF
                const note = d.status === 'connected' ? (d.standIn ? 'on screen' : 'connected') : short(d.status)
                template.push({ label: `  ${mark}  ${d.name} — ${note}`, click: () => this.select(d.id) })
            }
            template.push({ type: 'separator' })
        }
        if (game) template.push({ label: `Game: ${game}`, enabled: false }, { type: 'separator' })
        template.push({ label: 'Quit Loupedeck', accelerator: 'CommandOrControl+Q', click: () => this.quit() })
        this.tray.setContextMenu(Menu.buildFromTemplate(template))
        const summary = list.length
            ? `${connected.length} of ${list.length} device${list.length === 1 ? '' : 's'} connected`
            : 'no devices yet'
        this.tray.setToolTip(`Loupedeck — ${summary}`)
    }

    destroy() {
        this.tray?.destroy()
        this.tray = null
    }
}
