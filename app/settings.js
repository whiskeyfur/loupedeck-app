// App-wide settings (not per device): material targets and the data-sharing
// services. Saved to settings.json in the app's config folder.
import { EventEmitter } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'

export class Settings extends EventEmitter {
    data = {}
    constructor(file) {
        super()
        this.file = file
    }
    async load() {
        try { this.data = JSON.parse(await readFile(this.file, 'utf8')) } catch { this.data = {} }
        return this
    }
    get(key) { return this.data[key] }
    async set(key, value) {
        this.data[key] = value
        await writeFile(this.file, JSON.stringify(this.data, null, 2))
        this.emit('change', key)
    }
}
