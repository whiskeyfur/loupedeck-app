// Market data for the market microapp: what the player carries (Cargo.json),
// where they are (journal), the market they're docked at, and nearby prices,
// from Ardent Insight (api.ardent-insight.com: a free API over the same EDDN
// market data that Inara and other sites use).
//
// Emits 'update' when anything changes. Ardent replies are cached.
import { EventEmitter } from 'node:events'
import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const JOURNAL_DIR = path.join(os.homedir(), '.steam/debian-installation/steamapps/compatdata/359320/pfx/drive_c/users/steamuser/Saved Games/Frontier Developments/Elite Dangerous')
const API = 'https://api.ardent-insight.com/v2'
const CACHE_MS = 10 * 60 * 1000
const NEARBY_LY = 40

export class MarketData extends EventEmitter {
    cargo = []          // [{ name, label, count }]
    system = null       // current star system
    station = null      // { name, marketId } while docked
    docked = false
    local = null        // the docked station's market: [{ name, buy, sell, mean, stock, demand }]
    cache = new Map()

    constructor(elite) {
        super()
        this.elite = elite
        elite.on('triggers', ({ ids, data, initial }) => { if (!initial) this.onEvent(ids, data) })
        elite.on('status', s => {
            const docked = Boolean(s.Flags & 1)
            if (docked !== this.docked) { this.docked = docked; if (!docked) { this.station = null; this.local = null } this.changed() }
        })
    }

    async start() {
        await this.readLastLocation()
        await this.readCargo()
        this.timer = setInterval(() => this.readCargo().catch(() => {}), 3000)
        if (this.station) this.loadLocal()
    }

    stop() {
        clearInterval(this.timer)
    }

    changed() {
        clearTimeout(this.debounce)
        this.debounce = setTimeout(() => this.emit('update'), 100)
    }

    onEvent(ids, e) {
        if (!e?.event) return
        if (['Location', 'FSDJump', 'CarrierJump'].includes(e.event)) this.system = e.StarSystem ?? this.system
        if (e.event === 'Location' && e.Docked || e.event === 'Docked') {
            this.station = { name: e.StationName, marketId: e.MarketID }
            this.system = e.StarSystem ?? this.system
            this.docked = true
            this.loadLocal()
        }
        if (e.event === 'Undocked') { this.station = null; this.local = null; this.docked = false }
        if (e.event === 'Market') this.loadLocal(true)
        this.changed()
    }

    // The last place the newest journal put us
    async readLastLocation() {
        try {
            const logs = (await readdir(JOURNAL_DIR)).filter(f => /^Journal\..*\.log$/.test(f)).sort().reverse()
            for (const f of logs.slice(0, 5)) {
                for (const line of (await readFile(path.join(JOURNAL_DIR, f), 'utf8')).split('\n').reverse()) {
                    if (!/"event":"(Location|FSDJump|CarrierJump|Docked|Undocked)"/.test(line)) continue
                    const e = JSON.parse(line)
                    this.system = e.StarSystem ?? null
                    if (e.event === 'Undocked') return
                    if (e.Docked || e.event === 'Docked') {
                        // Only trust "docked" if the game still says so
                        this.docked = true
                        this.station = { name: e.StationName, marketId: e.MarketID }
                    }
                    return
                }
            }
        } catch {}
    }

    async readCargo() {
        const file = path.join(JOURNAL_DIR, 'Cargo.json')
        const { mtimeMs } = await stat(file)
        if (mtimeMs === this.cargoTime) return
        this.cargoTime = mtimeMs
        const data = JSON.parse(await readFile(file, 'utf8'))
        if (data.Vessel && data.Vessel !== 'Ship') return
        this.cargo = (data.Inventory ?? []).map(i => ({ name: i.Name.toLowerCase(), label: i.Name_Localised ?? i.Name, count: i.Count })).sort((a, b) => b.count - a.count)
        this.changed()
    }

    // The docked station's market: the game's Market.json if it's for this
    // station, else Ardent's copy
    async loadLocal(fromGame = false) {
        const id = this.station?.marketId
        if (!id) return
        try {
            const file = JSON.parse(await readFile(path.join(JOURNAL_DIR, 'Market.json'), 'utf8'))
            if (file.MarketID === id) {
                this.local = file.Items.map(i => ({ name: i.Name.replace(/^\$|_name;$/g, '').toLowerCase(), label: i.Name_Localised, buy: i.BuyPrice, sell: i.SellPrice, mean: i.MeanPrice, stock: i.Stock, demand: i.Demand }))
                return this.changed()
            }
        } catch {}
        if (fromGame) return
        const rows = await this.get(`/market/${id}/commodities`)
        if (rows && this.station?.marketId === id) {
            this.local = rows.map(r => ({ name: r.commodityName, label: null, buy: r.buyPrice, sell: r.sellPrice, mean: r.meanPrice, stock: r.stock, demand: r.demand }))
            this.changed()
        }
    }

    async get(url) {
        const hit = this.cache.get(url)
        if (hit && Date.now() - hit.at < CACHE_MS) return hit.data
        try {
            const res = await fetch(API + url, { headers: { 'User-Agent': 'loupedeck-app (Elite microapps)' }, signal: AbortSignal.timeout(15000) })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const data = await res.json()
            this.cache.set(url, { at: Date.now(), data })
            return data
        } catch (err) {
            this.emit('error', `market data: ${err.message}`)
            return hit?.data ?? null
        }
    }

    // Best places within NEARBY_LY to sell a commodity, best price first
    async bestSells(name) {
        if (!this.system) return []
        const rows = await this.get(`/system/name/${encodeURIComponent(this.system)}/commodity/name/${encodeURIComponent(name)}/nearby/imports?maxDistance=${NEARBY_LY}`)
        return (rows ?? []).filter(r => r.sellPrice > 0 && r.demand > 0 && r.stationType !== 'FleetCarrier')
            .sort((a, b) => b.sellPrice - a.sellPrice).slice(0, 5)
            .map(r => ({ price: r.sellPrice, station: r.stationName, system: r.systemName, distance: r.distance, pad: r.maxLandingPadSize, demand: r.demand, updated: r.updatedAt }))
    }

    // Trade ideas from the docked station: the best discounted goods here,
    // each with where nearby pays the most for it
    async tradeIdeas() {
        if (!this.local) return []
        const candidates = this.local.filter(i => i.stock > 0 && i.buy > 0 && i.mean > 0)
            .sort((a, b) => (b.mean - b.buy) / b.mean - (a.mean - a.buy) / a.mean).slice(0, 6)
        const names = await this.names()
        const bests = await Promise.all(candidates.map(c => this.bestSells(c.name)))
        const ideas = []
        candidates.forEach((c, i) => {
            const best = bests[i][0]
            if (best && best.price > c.buy) ideas.push({ name: c.name, label: c.label ?? names[c.name], buy: c.buy, stock: c.stock, ...best, profit: best.price - c.buy })
        })
        return ideas.sort((a, b) => b.profit - a.profit)
    }

    // Display names: Ardent lists each commodity both as "advanced catalysers"
    // and "advancedcatalysers"; the spaced one, title-cased, names the other
    async names() {
        if (this.nameMap) return this.nameMap
        const rows = await this.get('/commodities')
        if (!rows) return {}
        const map = {}
        for (const r of rows) if (r.commodityName.includes(' ')) map[r.commodityName.replace(/ /g, '')] = r.commodityName.replace(/\b\w/g, c => c.toUpperCase())
        return (this.nameMap = map)
    }
}
