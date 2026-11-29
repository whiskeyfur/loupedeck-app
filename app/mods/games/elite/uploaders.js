// Sending game data to community services, like EDDI's responders. Each is
// off until switched on in Apps → Data sharing:
//   EDDN   the Elite Dangerous Data Network: system, body and market data that
//          sites like Inara, EDSM, Spansh and Ardent are built on (no account)
//   EDSM   your flight log on edsm.net (needs your EDSM API key)
//   Inara  your commander profile on inara.cz: travel, ship, credits (needs
//          your Inara personal API key)
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { JOURNAL_DIR } from './game-state.js'

const SOFTWARE = 'loupedeck-app'
const VERSION = '0.1.0'

// Personal or volatile fields EDDN's journal schema says to remove
const EDDN_DROP = ['ActiveFine', 'CockpitBreach', 'BoostUsed', 'FuelLevel', 'FuelUsed', 'JumpDist', 'Latitude', 'Longitude', 'Wanted', 'IsNewEntry', 'NewTraitsDiscovered', 'Traits', 'VoucherAmount']
const EDDN_FACTION_DROP = ['HappiestSystem', 'HomeSystem', 'MyReputation', 'SquadronFaction']
const EDDN_EVENTS = ['Docked', 'FSDJump', 'Scan', 'Location', 'SAASignalsFound', 'CarrierJump']

function stripLocalised(o) {
    if (Array.isArray(o)) return o.map(stripLocalised)
    if (!o || typeof o !== 'object') return o
    const out = {}
    for (const [k, v] of Object.entries(o)) if (!k.endsWith('_Localised')) out[k] = stripLocalised(v)
    return out
}

export class Uploaders {
    status = { eddn: '', edsm: '', inara: '' }

    constructor({ game, settings, log }) {
        this.game = game
        this.settings = settings
        this.log = log
        this.inaraQueue = []
        game.on('event', e => this.onEvent(e).catch(err => this.log(`Upload: ${err.message}`)))
        this.inaraTimer = setInterval(() => this.flushInara(), 60000)
    }

    stop() { clearInterval(this.inaraTimer) }

    conf(name) { return this.settings.get(name) ?? {} }

    async onEvent(e) {
        if (this.conf('eddn').enabled) await this.eddn(e)
        if (this.conf('edsm').enabled && this.conf('edsm').apiKey) await this.edsm(e)
        if (this.conf('inara').enabled && this.conf('inara').apiKey) this.inara(e)
    }

    setStatus(name, text) {
        this.status[name] = `${new Date().toLocaleTimeString()} ${text}`
    }

    // ---- EDDN ----

    async eddnSend(schemaRef, message) {
        const g = this.game
        const body = {
            $schemaRef: schemaRef,
            header: { uploaderID: g.commander ?? 'unknown', softwareName: SOFTWARE, softwareVersion: VERSION, gameversion: g.gameversion || undefined, gamebuild: g.build || undefined },
            message,
        }
        const res = await fetch('https://eddn.edcd.io:4430/upload/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) })
        const text = (await res.text()).slice(0, 120)
        this.setStatus('eddn', `${message.event ?? 'market'}: ${res.ok ? 'OK' : `rejected (${text})`}`)
    }

    async eddn(e) {
        const g = this.game
        if (EDDN_EVENTS.includes(e.event)) {
            const m = stripLocalised(e)
            for (const k of EDDN_DROP) delete m[k]
            for (const f of m.Factions ?? []) for (const k of EDDN_FACTION_DROP) delete f[k]
            // Events without location get it added, as the schema requires
            m.StarSystem ??= g.system
            m.StarPos ??= g.starPos
            m.SystemAddress ??= g.systemAddress
            if (!m.StarSystem || !m.StarPos) return
            m.horizons = true
            m.odyssey = true
            await this.eddnSend('https://eddn.edcd.io/schemas/journal/1', m)
        }
        if (e.event === 'Market') {
            try {
                const file = JSON.parse(await readFile(path.join(JOURNAL_DIR, 'Market.json'), 'utf8'))
                if (file.MarketID !== e.MarketID) return
                const commodities = file.Items.filter(i => i.Category !== '$MARKET_category_nonmarketable;').map(i => ({
                    name: i.Name.replace(/^\$|_name;$/g, '').toLowerCase(), meanPrice: i.MeanPrice, buyPrice: i.BuyPrice, stock: i.Stock, stockBracket: i.StockBracket,
                    sellPrice: i.SellPrice, demand: i.Demand, demandBracket: i.DemandBracket,
                }))
                await this.eddnSend('https://eddn.edcd.io/schemas/commodity/3', { systemName: file.StarSystem, stationName: file.StationName, marketId: file.MarketID, timestamp: file.timestamp, horizons: true, odyssey: true, commodities })
            } catch {}
        }
    }

    // ---- EDSM ----

    async edsmDiscard() {
        if (this.discard) return this.discard
        try {
            const res = await fetch('https://www.edsm.net/api-journal-v1/discard', { signal: AbortSignal.timeout(15000) })
            this.discard = new Set(await res.json())
        } catch { this.discard = new Set() }
        return this.discard
    }

    async edsm(e) {
        if ((await this.edsmDiscard()).has(e.event)) return
        const g = this.game, c = this.conf('edsm')
        const message = { ...e, _systemAddress: g.systemAddress, _systemName: g.system, _systemCoordinates: g.starPos, _marketId: g.station?.marketId, _stationName: g.station?.name, _shipId: g.ship.shipId }
        const form = new URLSearchParams({ commanderName: c.commander || g.commander || '', apiKey: c.apiKey, fromSoftware: SOFTWARE, fromSoftwareVersion: VERSION, fromGameVersion: g.gameversion, fromGameBuild: g.build, message: JSON.stringify(message) })
        const res = await fetch('https://www.edsm.net/api-journal-v1', { method: 'POST', body: form, signal: AbortSignal.timeout(20000) })
        const reply = await res.json().catch(() => ({}))
        this.setStatus('edsm', `${e.event}: ${reply.msg ?? res.status}`)
    }

    // ---- Inara (batched once a minute, as Inara asks) ----

    inara(e) {
        const g = this.game, ship = { shipType: g.ship.type, shipGameID: g.ship.shipId }
        const add = (eventName, eventData) => this.inaraQueue.push({ eventName, eventTimestamp: e.timestamp, eventData })
        if (e.event === 'FSDJump') add('addCommanderTravelFSDJump', { starsystemName: e.StarSystem, starsystemCoords: e.StarPos, jumpDistance: e.JumpDist, ...ship })
        if (e.event === 'Docked') add('addCommanderTravelDock', { starsystemName: e.StarSystem, stationName: e.StationName, marketID: e.MarketID, ...ship })
        if (e.event === 'LoadGame') add('setCommanderCredits', { commanderCredits: e.Credits, commanderLoan: e.Loan })
        if (e.event === 'Loadout') add('setCommanderShip', { shipType: e.Ship, shipGameID: e.ShipID, shipName: e.ShipName?.trim(), shipIdent: e.ShipIdent, isCurrentShip: true, shipHullValue: e.HullValue, shipModulesValue: e.ModulesValue, shipRebuyCost: e.Rebuy })
    }

    async flushInara() {
        const c = this.conf('inara')
        if (!this.inaraQueue.length || !c.enabled || !c.apiKey) return
        const events = this.inaraQueue.splice(0)
        try {
            const res = await fetch('https://inara.cz/inapi/v1/', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
                body: JSON.stringify({ header: { appName: SOFTWARE, appVersion: VERSION, isBeingDeveloped: true, APIkey: c.apiKey, commanderName: c.commander || this.game.commander, commanderFrontierID: this.game.fid }, events }),
            })
            const reply = await res.json().catch(() => null)
            this.setStatus('inara', reply ? `${events.length} event(s): ${reply.header?.eventStatusText ?? reply.header?.eventStatus}` : `HTTP ${res.status}`)
        } catch (err) {
            this.setStatus('inara', `failed: ${err.message}`)
        }
    }
}
