// The picture a program shows in the desktop's own menus, for the Program
// button app (mods/apps/program): find the .desktop entry that starts the same
// program, then turn its Icon= into a file the renderer can load.
//
// Asked the way process-watch.js is asked: state() wants an answer while it's
// drawing, so the lookup runs once in the background, the answer is kept, and
// 'update' says a redraw is now worth doing. A miss is kept too (for a while),
// or every redraw would walk the icon theme again.
import { EventEmitter } from 'node:events'
import { loadImage } from 'canvas'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

// canvas is built against librsvg here, so SVG counts; XPM it can't read
const EXTS = ['png', 'svg']
// Icons are looked for nearest this size: big enough that a key (about 90px)
// downscales cleanly, small enough not to decode a 512px sheet for nothing
const WANT = 256
// How long "there is no icon for this" is believed, so a program installed
// after the key was set up is still picked up without a restart
const MISS_MS = 300000

const uniq = list => [...new Set(list.filter(Boolean))]
const base = p => String(p).split('/').pop() ?? ''

function dataDirs() {
    const home = os.homedir()
    return uniq([
        process.env.XDG_DATA_HOME || path.join(home, '.local/share'),
        ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':'),
        // Usually in XDG_DATA_DIRS already, but not when the app is started
        // from a session that never had them set (a systemd unit, say)
        '/var/lib/flatpak/exports/share',
        path.join(home, '.local/share/flatpak/exports/share'),
    ])
}

const appDirs = () => uniq(dataDirs().map(d => path.join(d, 'applications')))
const iconRoots = () => uniq([path.join(os.homedir(), '.icons'), ...dataDirs().map(d => path.join(d, 'icons'))])
const flatIconDirs = () => uniq(dataDirs().map(d => path.join(d, 'pixmaps')))

const dirs = async d => (await readdir(d, { withFileTypes: true }).catch(() => []))
    .filter(e => e.isDirectory() || e.isSymbolicLink()).map(e => e.name)
const isFile = async f => Boolean(await stat(f).then(s => s.isFile()).catch(() => false))
// Being an icon file isn't enough: the renderer has to be able to draw it, and
// librsvg turns down an SVG sized only by its viewBox (most of breeze is), which
// would otherwise leave a blank key. Ask it, rather than guess from the markup.
const loads = async f => Boolean(await loadImage(f).then(() => true).catch(() => false))

// A theme's size directory: 48x48, 48, scalable, or symbolic (monochrome, so
// only ever a last resort). -1 when it isn't one.
function sizeOf(name) {
    if (name === 'scalable') return WANT
    if (name === 'symbolic') return 1
    const m = /^(\d+)(x(\d+))?$/.exec(name)
    return m ? Number(m[1]) : -1
}

// Just the [Desktop Entry] group, first value for each key wins
function parseEntry(text) {
    const out = {}
    let here = false
    for (const raw of text.split('\n')) {
        const line = raw.trim()
        if (line.startsWith('[')) { here = line === '[Desktop Entry]'; continue }
        if (!here || !line || line.startsWith('#')) continue
        const eq = line.indexOf('=')
        if (eq < 0) continue
        const key = line.slice(0, eq).trim()
        if (!(key in out)) out[key] = line.slice(eq + 1).trim()
    }
    return out
}

// The tokens of a command line, quotes stripped, Exec field codes (%U) dropped
const tokens = cmd => (String(cmd).match(/"[^"]*"|'[^']*'|\S+/g) ?? [])
    .map(t => t.replace(/^["']|["']$/g, '')).filter(t => t && !t.startsWith('%'))

// What a command actually runs: past `env` and VAR=value, to the program
function program(cmd) {
    for (const t of tokens(cmd)) {
        if (t === 'env' || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) continue
        return t
    }
    return ''
}

// Programs that only start something else. A command of theirs says nothing
// about which program it is -- every flatpak entry's Exec runs `flatpak` --
// so they're never indexed by it, and never stand in as an icon name.
const WRAPPERS = new Set(['flatpak', 'snap', 'env', 'sh', 'bash', 'zsh', 'dash', 'sudo', 'pkexec',
    'python', 'python3', 'perl', 'ruby', 'node', 'wine', 'wine64', 'proton', 'gamemoderun', 'nohup', 'setsid'])

// Past the wrappers to the program they start, so `sudo kate` and
// `sh -c firefox` still name something. Flags and their like are skipped.
function innerProgram(cmd) {
    for (const t of tokens(cmd)) {
        if (t.startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) continue
        const name = base(t).toLowerCase()
        if (name && !WRAPPERS.has(name) && name !== 'run') return t
    }
    return ''
}

// `flatpak run com.example.App` -> com.example.App, whose desktop entry and
// icon are both named after the app id
function flatpakId(cmd) {
    const t = tokens(cmd)
    if (base(program(cmd)) !== 'flatpak') return ''
    const words = t.filter(w => !w.startsWith('-'))
    const run = words.indexOf('run')
    const id = run >= 0 ? words[run + 1] : words.find(w => w.includes('.'))
    return id && id.includes('.') && !id.includes('/') ? id : ''
}

class AppIcons extends EventEmitter {
    found = {} // command -> { file, when }
    pending = new Set()
    index = null // the desktop entries, read once
    leaves = null // icon directories worth looking in, largest first

    // The icon file for a command, or null while nothing is known yet. Safe to
    // call on every redraw: the work happens once.
    ask(command) { return this.lookup(`cmd:${String(command ?? '').trim()}`, c => this.resolve(c)) }

    // The same for an icon named outright: a file path, or a name in the
    // themes, as a desktop entry's Icon= would give it. Falling back to the
    // program lookup, because "dolphin" plainly means dolphin's icon even
    // though the icon itself is called org.kde.dolphin.
    askIcon(icon) { return this.lookup(`icon:${String(icon ?? '').trim()}`, async i => (await this.iconFile(i)) || (await this.resolve(i))) }

    lookup(cacheKey, work) {
        const key = cacheKey.slice(cacheKey.indexOf(':') + 1)
        if (!key) return null
        const got = this.found[cacheKey]
        if (got && (got.file || Date.now() - got.when < MISS_MS)) return got.file || null
        if (this.pending.has(cacheKey)) return got?.file || null
        this.pending.add(cacheKey)
        Promise.resolve().then(() => work(key)).catch(() => null).then(file => {
            this.pending.delete(cacheKey)
            const before = this.found[cacheKey]?.file
            this.found[cacheKey] = { file: file || '', when: Date.now() }
            if ((file || '') !== (before || '')) this.emit('update')
        })
        return got?.file || null
    }

    // Forget what was found, e.g. when the icon theme may have changed
    clear() {
        this.found = {}
        this.index = null
        this.leaves = null
    }

    // Every .desktop entry, by the names a command might be recognised under
    async entries() {
        if (this.index) return this.index
        const byName = {}, byExec = {}
        for (const dir of appDirs()) {
            for (const name of await readdir(dir).catch(() => [])) {
                if (!name.endsWith('.desktop')) continue
                const entry = parseEntry(await readFile(path.join(dir, name), 'utf8').catch(() => ''))
                if (!entry.Icon || entry.Hidden === 'true') continue
                // An entry that the menus hide is still better than no icon,
                // so it's kept -- just never over one that they show
                const rank = entry.NoDisplay === 'true' ? 1 : 0
                const put = (map, k) => {
                    if (!k) return
                    const at = k.toLowerCase()
                    if (!map[at] || map[at].rank > rank) map[at] = { icon: entry.Icon, rank }
                }
                const prog = base(program(entry.Exec))
                put(byName, name.slice(0, -'.desktop'.length))
                // A flatpak entry is known by its app id, not by `flatpak`
                put(byName, flatpakId(entry.Exec))
                if (!WRAPPERS.has(prog.toLowerCase())) {
                    put(byExec, base(entry.TryExec))
                    put(byExec, prog)
                }
            }
        }
        return (this.index = { byName, byExec })
    }

    // Which theme a directory belongs to matters more than its size: hicolor
    // is where a program installs its own icon, so it's the one that actually
    // looks like the program. A desktop theme's stand-in (breeze draws every
    // terminal as the same grey chevron) is a last resort, and a category
    // other than apps/ more of one again.
    static themeRank(theme, cat) {
        const base = theme === 'hicolor' ? 0 : 2
        return base + (cat === 'apps' || cat === 'applications' ? 0 : 1)
    }

    // Directories that hold app icons, best first. Both theme layouts appear
    // in the wild: <size>/apps and apps/<size>.
    async iconDirs() {
        if (this.leaves) return this.leaves
        const out = []
        for (const root of iconRoots()) {
            for (const theme of await dirs(root)) {
                const themeDir = path.join(root, theme)
                for (const a of await dirs(themeDir)) {
                    const aDir = path.join(themeDir, a)
                    for (const b of await dirs(aDir)) {
                        const sizeA = sizeOf(a)
                        const size = sizeA >= 0 ? sizeA : sizeOf(b)
                        const cat = sizeA >= 0 ? b : a
                        if (size < 0) continue
                        out.push({ dir: path.join(aDir, b), size, rank: AppIcons.themeRank(theme, cat) })
                    }
                }
            }
        }
        // pixmaps is where a program drops its own icon when it ships no theme
        for (const dir of flatIconDirs()) out.push({ dir, size: 48, rank: 1 })
        out.sort((x, y) => x.rank - y.rank || Math.abs(x.size - WANT) - Math.abs(y.size - WANT))
        return (this.leaves = out)
    }

    // An Icon= value: a path of its own, or a name to look up in the themes
    async iconFile(icon) {
        if (!icon) return ''
        if (icon.includes('/')) return (await isFile(icon)) && (await loads(icon)) ? icon : ''
        // A name with an extension on it still means the name (the spec says
        // to drop it), but try it as given first in case it really is a file
        const names = uniq([icon, icon.replace(/\.(png|svg|xpm)$/i, '')])
        for (const { dir } of await this.iconDirs()) {
            for (const name of names) {
                for (const ext of EXTS) {
                    const file = path.join(dir, `${name}.${ext}`)
                    // Keep looking past one the renderer can't draw: the next
                    // theme along usually has a version that works
                    if (await isFile(file) && await loads(file)) return file
                }
            }
        }
        return ''
    }

    async resolve(command) {
        const { byName, byExec } = await this.entries()
        const id = flatpakId(command)
        const prog = base(program(command)).toLowerCase()
        // `flatpak` names no program, so only the app id speaks for it
        const own = (prog && !WRAPPERS.has(prog) ? prog : base(innerProgram(command)).toLowerCase()) || ''
        const hit = (id && byName[id.toLowerCase()]) || (own && (byName[own] || byExec[own]))
        // Failing an entry, the program's own name: plenty of programs ship
        // an icon called after themselves without a desktop entry to match
        return (hit && await this.iconFile(hit.icon)) || (id && await this.iconFile(id)) || (own && await this.iconFile(own)) || ''
    }
}

export const appIcons = new AppIcons()
