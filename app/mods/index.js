// The mod loader. Everything optional -- a game, an app, a deck -- is a
// directory under app/mods/<category>/<id> with a mod.json and an index.js.
// This finds them, drops the ones switched off or whose requirements aren't
// met, and imports the rest, in an order that puts a mod after whatever it
// needs.
//
// A mod's index.js registers itself through the same registries everything
// else uses (registerApps and friends), so nothing downstream knows a mod from
// a built-in: an app that isn't loaded simply never appears in any list, which
// is exactly how the app behaves when it was never written.
//
// Switching one off doesn't touch the profiles. A page that still refers to a
// mod that's gone keeps its record and draws nothing (createButtonApp returns
// null for a type nobody registered), so switching it back on puts the layout
// back as it was.
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const CATEGORIES = ['games', 'apps', 'decks', 'features']
const KINDS = ['game', 'micro-app', 'button-app', 'dial-app', 'deck', 'feature']

// "apps/memory" -- how a mod is named in settings and in `requires`
export const modKey = (category, id) => `${category}/${id}`

async function readManifest(category, dir) {
    const base = path.join(HERE, category, dir)
    let manifest
    try {
        manifest = JSON.parse(await readFile(path.join(base, 'mod.json'), 'utf8'))
    } catch (err) {
        return { key: modKey(category, dir), category, dir, broken: `mod.json: ${err.message}` }
    }
    const id = manifest.id || dir
    const mod = {
        key: modKey(category, id),
        category,
        dir,
        id,
        name: manifest.name || id,
        kind: manifest.kind,
        owner: manifest.owner ?? 'core',
        description: manifest.description ?? '',
        requires: Array.isArray(manifest.requires) ? manifest.requires : [],
        entry: path.join(base, manifest.entry || 'index.js'),
    }
    if (!KINDS.includes(mod.kind)) mod.broken = `kind should be one of ${KINDS.join(', ')}`
    return mod
}

export class Mods {
    found = [] // every mod directory seen, switched on or not
    loaded = new Set() // the keys that were imported this run
    skipped = {} // key -> why it wasn't

    constructor(settings) { this.settings = settings }

    // The on/off map, kept in settings.json. Absent means on: a mod that's
    // just been added works without being switched on by hand.
    get switches() { return this.settings?.get('mods') ?? {} }

    // A mod that's been renamed leaves its old switch behind, set for a key
    // nothing reads: the switch is lost and the setting is clutter. Old name
    // on the left, where it went on the right.
    static RENAMED = {
        'features/web-devices': 'decks/phone-tablet', // became a deck, not a feature
    }

    // Carry those over, once, when the mods are loaded. A value already set
    // under the new name wins -- it's the more recent thing the user said.
    async migrateSwitches(log = () => {}) {
        const now = this.switches
        const next = { ...now }
        let moved = 0
        for (const [was, is] of Object.entries(Mods.RENAMED)) {
            if (!(was in next)) continue
            if (!(is in next)) { next[is] = next[was]; log(`Mod ${was} is now ${is}, switch carried over`) }
            delete next[was]
            moved++
        }
        if (moved) await this.settings.set('mods', next)
        return moved
    }
    enabled(key) { return this.switches[key] !== false }

    // Is this mod held back by something it needs? Answered from the switches
    // as they are now, so a feature follows its deck the moment that changes.
    blockedByKey(key) {
        const byKey = Object.fromEntries(this.found.map(m => [m.key, m]))
        const mod = byKey[key]
        return mod ? this.blockedBy(mod, byKey) : 'not installed'
    }

    // Several at once, as one write: switching a game off takes its apps with
    // it, and that shouldn't be seventeen saves and seventeen redraws.
    async setMany(map) {
        const next = { ...this.switches }
        for (const [key, on] of Object.entries(map ?? {})) next[key] = Boolean(on)
        await this.settings.set('mods', next)
    }

    // Everything that needs this mod, directly or through another. Used when
    // switching one off: what it carries with it.
    dependents(key, seen = new Set()) {
        for (const mod of this.found) {
            if (seen.has(mod.key) || !mod.requires.includes(key)) continue
            seen.add(mod.key)
            this.dependents(mod.key, seen)
        }
        return [...seen]
    }

    // Every mod directory there is, with what's wrong with it if anything
    async discover() {
        const found = []
        for (const category of CATEGORIES) {
            const dirs = await readdir(path.join(HERE, category), { withFileTypes: true }).catch(() => [])
            for (const e of dirs) {
                if (!e.isDirectory() || e.name.startsWith('_') || e.name.startsWith('.')) continue
                found.push(await readManifest(category, e.name))
            }
        }
        found.sort((a, b) => a.key.localeCompare(b.key))
        this.found = found
        return found
    }

    // What stops a mod loading: itself switched off, a requirement that isn't
    // there, or one that's switched off in its turn
    blockedBy(mod, byKey) {
        if (mod.broken) return mod.broken
        if (!this.enabled(mod.key)) return 'switched off'
        for (const need of mod.requires) {
            const other = byKey[need]
            if (!other) return `needs ${need}, which isn't installed`
            if (!this.enabled(other.key)) return `needs ${need}, which is switched off`
            const deeper = this.blockedBy(other, byKey)
            if (deeper) return `needs ${need}, which ${deeper}`
        }
        return null
    }

    // Load everything that can be loaded. Requirements first, so a mod can
    // import from the game it belongs to and find it ready.
    async loadAll(log = () => {}) {
        await this.migrateSwitches(log)
        await this.discover()
        const byKey = Object.fromEntries(this.found.map(m => [m.key, m]))
        this.loaded = new Set()
        this.skipped = {}
        const order = []
        const seen = new Set()
        const visit = (mod, trail = new Set()) => {
            if (seen.has(mod.key) || trail.has(mod.key)) return
            trail.add(mod.key)
            for (const need of mod.requires) if (byKey[need]) visit(byKey[need], trail)
            seen.add(mod.key)
            order.push(mod)
        }
        for (const mod of this.found) visit(mod)

        for (const mod of order) {
            const why = this.blockedBy(mod, byKey)
            if (why) {
                this.skipped[mod.key] = why
                if (mod.broken) log(`Mod ${mod.key} ignored: ${why}`)
                continue
            }
            try {
                await import(pathToFileURL(mod.entry).href)
                this.loaded.add(mod.key)
            } catch (err) {
                // One bad mod shouldn't stop the rest: note it and carry on
                this.skipped[mod.key] = `failed to load: ${err.message}`
                log(`Mod ${mod.key} failed to load: ${err.message}`)
            }
        }
        return this.loaded
    }

    // For the settings page: every mod, whether it's on, and why not if not.
    // Loading only happens at start-up, so a change asks for a restart.
    list() {
        return this.found.map(m => ({
            key: m.key, category: m.category, id: m.id, name: m.name, kind: m.kind,
            owner: m.owner, description: m.description, requires: m.requires,
            enabled: this.enabled(m.key), loaded: this.loaded.has(m.key),
            skipped: this.skipped[m.key] ?? null, broken: m.broken ?? null,
        }))
    }
}
