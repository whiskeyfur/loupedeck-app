// Everything the microapps, lamps and conditions need to know about the
// game, kept up to date from the journal and Status.json (the same sources
// EDDI's monitors use): route, scans, missions, materials, ship, cargo,
// crime, fleet carrier, plus the Galnet news feed.
//
// At startup it replays recent journals so it starts from where the game is.
// Emits 'update' (debounced) when anything changes, and 'event' for each new
// journal event (used for on-screen alerts and the uploaders).
import { EventEmitter } from 'node:events'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

export const JOURNAL_DIR = path.join(os.homedir(), '.steam/debian-installation/steamapps/compatdata/359320/pfx/drive_c/users/steamuser/Saved Games/Frontier Developments/Elite Dangerous')
const GALNET = 'https://cms.zaonce.net/en-GB/jsonapi/node/galnet_article?sort=-published_at&page%5Blimit%5D=8'
const ARDENT = 'https://api.ardent-insight.com/v2'

// Rough exploration values (the community "MattG" formula used by EDDI and
// others): enough to tell a 20k rock from a 3M earth-like
const BODY_K = { 'Metal rich body': [21790, 0], 'Ammonia world': [96932, 0], 'Sudarsky class I gas giant': [1656, 0], 'Sudarsky class II gas giant': [9654, 100677], 'High metal content body': [9654, 100677], 'Earthlike body': [64831, 116295], 'Water world': [64831, 116295] }
function bodyValue(b) {
    if (b.star) {
        const k = /^(N|H)$/.test(b.starType) ? 22628 : /^D/.test(b.starType) ? 14057 : 1200
        return Math.round(k + (b.mass ?? 1) * k / 66.25)
    }
    let [k, terra] = BODY_K[b.planetClass] ?? [300, 93328]
    if (b.terraformable) k += terra
    if (b.planetClass === 'Earthlike body') k += 0
    const q = 0.56591828
    let value = Math.max(500, k + k * q * Math.pow(b.mass ?? 1, 0.2))
    if (b.mapped) value *= 3.3333 * 1.25
    if (!b.discovered) value *= 2.6
    return Math.round(value)
}

export class GameState extends EventEmitter {
    commander = null; fid = null; credits = null; gameversion = ''; build = ''
    system = null; systemAddress = null; starPos = null
    station = null; docked = false
    route = []          // [{ system, starClass, address }]
    nextStarClass = null
    bodyCount = null; nonBodyCount = null; allFound = false
    bodies = {}         // name -> { name, star, starType, planetClass, terraformable, mass, discovered, mapped, landable, bio, value }
    organics = []       // [{ body, genus, species, scans }]
    missions = {}       // id -> { id, name, destSystem, destStation, expiry, reward, wing }
    materials = {}      // name -> { name, label, category, count }
    ship = {}           // { type, name, ident, hull, cargoCap, fuelCap, rebuy, maxJump }
    fuel = null; cargoCount = 0; cargo = []
    legal = 'Clean'; crimes = []   // [{ faction, fine, bounty }] in this system
    carrier = null      // { name, fuel, balance, jump: { system, body, departure } }
    galnet = []         // [{ title, date, body }]
    nearestFactors = null
    status = {}

    constructor(elite) {
        super()
        this.elite = elite
        elite.on('triggers', ({ data, initial }) => {
            if (!data?.event || initial) return
            this.apply(data)
            this.emit('event', data)
            this.changed()
        })
        elite.on('status', s => {
            this.status = s
            this.fuel = s.Fuel ?? this.fuel
            this.cargoCount = s.Cargo ?? this.cargoCount
            this.legal = s.LegalState ?? this.legal
            const docked = Boolean(s.Flags & 1)
            if (docked !== this.docked) { this.docked = docked; if (!docked) this.station = null }
            this.changed()
        })
    }

    changed() {
        clearTimeout(this.debounce)
        this.debounce = setTimeout(() => this.emit('update'), 150)
    }

    async start() {
        await this.replay()
        await this.readCargo()
        await this.readNavRoute()
        this.fetchGalnet()
        this.galnetTimer = setInterval(() => this.fetchGalnet(), 60 * 60 * 1000)
        this.cargoTimer = setInterval(() => this.readCargo(), 3000)
        this.changed()
    }

    stop() {
        clearInterval(this.galnetTimer)
        clearInterval(this.cargoTimer)
    }

    // Replay the last few journals, oldest first, so missions accepted in an
    // earlier session still have their destinations
    async replay() {
        try {
            const logs = (await readdir(JOURNAL_DIR)).filter(f => /^Journal\..*\.log$/.test(f)).sort().slice(-20)
            for (const f of logs) {
                for (const line of (await readFile(path.join(JOURNAL_DIR, f), 'utf8')).split('\n')) {
                    if (!line.trim()) continue
                    try { this.apply(JSON.parse(line), true) } catch {}
                }
            }
        } catch {}
    }

    apply(e, replaying = false) {
        switch (e.event) {
        case 'Fileheader': this.gameversion = e.gameversion; this.build = e.build; break
        case 'Commander': this.commander = e.Name; this.fid = e.FID; break
        case 'LoadGame':
            this.commander = e.Commander; this.fid = e.FID; this.credits = e.Credits
            this.gameversion = e.gameversion ?? this.gameversion; this.build = e.build ?? this.build
            this.ship = { ...this.ship, type: e.Ship_Localised ?? e.Ship, name: e.ShipName?.trim() || null, ident: e.ShipIdent?.trim() || null }
            break
        case 'Location': case 'FSDJump': case 'CarrierJump':
            if (e.StarSystem !== this.system) { this.bodies = {}; this.organics = []; this.bodyCount = null; this.allFound = false; this.crimes = []; this.nearestFactors = null }
            this.system = e.StarSystem; this.systemAddress = e.SystemAddress; this.starPos = e.StarPos
            if (e.Docked) { this.docked = true; this.station = { name: e.StationName, marketId: e.MarketID } }
            if (e.event === 'FSDJump') this.route = this.route.filter((r, i) => i > this.route.findIndex(x => x.system === e.StarSystem))
            break
        case 'Docked': this.docked = true; this.station = { name: e.StationName, marketId: e.MarketID, type: e.StationType }; break
        case 'Undocked': this.docked = false; this.station = null; break
        case 'StartJump': if (e.JumpType === 'Hyperspace') this.nextStarClass = e.StarClass; break
        case 'NavRoute': if (!replaying) this.readNavRoute(); break
        case 'NavRouteClear': this.route = []; break
        case 'FSSDiscoveryScan': this.bodyCount = e.BodyCount; this.nonBodyCount = e.NonBodyCount; break
        case 'FSSAllBodiesFound': this.allFound = true; break
        case 'Scan': {
            if (e.ScanType === 'NavBeaconDetail' && !e.StarSystem) break
            const b = this.bodies[e.BodyName] ?? { name: e.BodyName, bio: 0 }
            Object.assign(b, {
                star: Boolean(e.StarType), starType: e.StarType, planetClass: e.PlanetClass, terraformable: e.TerraformState === 'Terraformable',
                mass: e.MassEM ?? e.StellarMass, discovered: Boolean(e.WasDiscovered), mapped: b.mapped || false, landable: Boolean(e.Landable),
            })
            b.value = bodyValue(b)
            this.bodies[e.BodyName] = b
            break
        }
        case 'SAAScanComplete': { const b = this.bodies[e.BodyName]; if (b) { b.mapped = true; b.value = bodyValue(b) } break }
        case 'FSSBodySignals': case 'SAASignalsFound': {
            const bio = (e.Signals ?? []).find(s => /Biological/.test(s.Type))
            const b = (this.bodies[e.BodyName] ??= { name: e.BodyName, bio: 0, value: 0 })
            if (bio) b.bio = bio.Count
            break
        }
        case 'ScanOrganic': {
            const o = this.organics.find(x => x.body === e.Body && x.species === (e.Species_Localised ?? e.Species))
            const scans = e.ScanType === 'Log' ? 1 : e.ScanType === 'Sample' ? 2 : 3
            if (o) o.scans = Math.max(o.scans, scans)
            else this.organics.push({ body: e.Body, genus: e.Genus_Localised ?? e.Genus, species: e.Species_Localised ?? e.Species, scans })
            break
        }
        case 'MissionAccepted':
            this.missions[e.MissionID] = { id: e.MissionID, name: e.LocalisedName ?? e.Name, destSystem: e.DestinationSystem ?? null, destStation: e.DestinationStation ?? null, expiry: e.Expiry ?? null, reward: e.Reward ?? null, wing: Boolean(e.Wing) }
            break
        case 'MissionRedirected': { const m = this.missions[e.MissionID]; if (m) { m.destSystem = e.NewDestinationSystem; m.destStation = e.NewDestinationStation } break }
        case 'MissionCompleted': case 'MissionFailed': case 'MissionAbandoned': delete this.missions[e.MissionID]; break
        case 'Missions': {
            // The game's list of what's active: drop anything else
            const active = new Set((e.Active ?? []).map(m => m.MissionID))
            for (const id of Object.keys(this.missions)) if (!active.has(Number(id))) delete this.missions[id]
            for (const m of e.Active ?? []) this.missions[m.MissionID] ??= { id: m.MissionID, name: m.Name, destSystem: null, destStation: null, expiry: m.Expires ? new Date(Date.parse(e.timestamp) + m.Expires * 1000).toISOString() : null }
            break
        }
        case 'Materials':
            this.materials = {}
            for (const cat of ['Raw', 'Manufactured', 'Encoded']) for (const m of e[cat] ?? []) this.materials[m.Name.toLowerCase()] = { name: m.Name.toLowerCase(), label: m.Name_Localised ?? m.Name, category: cat, count: m.Count }
            break
        case 'MaterialCollected': this.addMaterial(e.Name, e.Name_Localised, e.Category, e.Count); break
        case 'MaterialDiscarded': this.addMaterial(e.Name, e.Name_Localised, e.Category, -e.Count); break
        case 'MaterialTrade':
            this.addMaterial(e.Paid.Material, e.Paid.Material_Localised, e.Paid.Category, -e.Paid.Quantity)
            this.addMaterial(e.Received.Material, e.Received.Material_Localised, e.Received.Category, e.Received.Quantity)
            break
        case 'EngineerCraft': case 'TechnologyBroker':
            for (const i of e.Ingredients ?? e.Materials ?? []) this.addMaterial(i.Name, i.Name_Localised, i.Category, -i.Count)
            break
        case 'Synthesis': for (const i of e.Materials ?? []) this.addMaterial(i.Name, null, null, -i.Count); break
        case 'Loadout':
            this.ship = { type: this.ship.type, ...this.ship, name: e.ShipName?.trim() || null, ident: e.ShipIdent?.trim() || null, hull: e.HullHealth, cargoCap: e.CargoCapacity, fuelCap: e.FuelCapacity?.Main, rebuy: e.Rebuy, maxJump: e.MaxJumpRange, shipId: e.ShipID }
            break
        case 'HullDamage': if (e.PlayerPilot !== false) this.ship.hull = e.Health; break
        case 'Repair': case 'RepairAll': this.ship.hull = 1; break
        case 'CommitCrime': this.crimes.push({ faction: e.Faction, fine: e.Fine ?? 0, bounty: e.Bounty ?? 0, crime: e.CrimeType }); break
        case 'PayFines': case 'PayBounties': this.crimes = []; break
        case 'CarrierStats': this.carrier = { ...this.carrier, name: e.Name, callsign: e.Callsign, fuel: e.FuelLevel, balance: e.Finance?.CarrierBalance }; break
        case 'CarrierJumpRequest': this.carrier = { ...this.carrier, jump: { system: e.SystemName, body: e.Body, departure: e.DepartureTime } }; break
        case 'CarrierJumpCancelled': if (this.carrier) this.carrier.jump = null; break
        case 'CarrierDepositFuel': if (this.carrier) this.carrier.fuel = e.Total; break
        }
    }

    addMaterial(name, label, category, delta) {
        const key = String(name).toLowerCase()
        const m = (this.materials[key] ??= { name: key, label: label ?? name, category: category ?? '', count: 0 })
        if (label) m.label = label
        m.count = Math.max(0, m.count + delta)
    }

    async readCargo() {
        try {
            const data = JSON.parse(await readFile(path.join(JOURNAL_DIR, 'Cargo.json'), 'utf8'))
            if (data.Vessel && data.Vessel !== 'Ship') return
            const cargo = (data.Inventory ?? []).map(i => ({ name: i.Name, label: i.Name_Localised ?? i.Name, count: i.Count, stolen: i.Stolen ?? 0, mission: Boolean(i.MissionID) }))
            if (JSON.stringify(cargo) !== JSON.stringify(this.cargo)) { this.cargo = cargo; this.cargoCount = data.Count ?? this.cargoCount; this.changed() }
        } catch {}
    }

    async readNavRoute() {
        try {
            const data = JSON.parse(await readFile(path.join(JOURNAL_DIR, 'NavRoute.json'), 'utf8'))
            this.route = (data.Route ?? []).map(r => ({ system: r.StarSystem, starClass: r.StarClass, address: r.SystemAddress })).filter(r => r.system !== this.system)
            this.changed()
        } catch {}
    }

    async fetchGalnet() {
        try {
            const res = await fetch(GALNET, { signal: AbortSignal.timeout(15000) })
            const data = await res.json()
            this.galnet = data.data.map(a => ({ title: a.attributes.title, date: a.attributes.field_galnet_date, body: (a.attributes.body?.value ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }))
            this.changed()
        } catch {}
    }

    // Nearest Interstellar Factors, looked up once per system
    async factors() {
        if (!this.system) return null
        if (this.nearestFactors?.system === this.system) return this.nearestFactors.station
        try {
            const res = await fetch(`${ARDENT}/system/name/${encodeURIComponent(this.system)}/nearest/interstellar-factors`, { signal: AbortSignal.timeout(15000) })
            const rows = await res.json()
            const s = rows.find(r => r.stationType !== 'FleetCarrier') ?? rows[0]
            this.nearestFactors = { system: this.system, station: s ? { station: s.stationName, system: s.systemName, distance: s.distance, ls: s.distanceToArrival } : null }
            return this.nearestFactors.station
        } catch { return null }
    }

    // ---- derived values for lamps and conditions ----

    fuelPercent() { return this.fuel && this.ship.fuelCap ? (100 * this.fuel.FuelMain) / this.ship.fuelCap : null }
    hullPercent() { return this.ship.hull != null ? this.ship.hull * 100 : null }
    cargoPercent() { return this.ship.cargoCap ? (100 * this.cargoCount) / this.ship.cargoCap : null }
    cargoFull() { return this.cargoPercent() != null && this.cargoPercent() >= 99.5 }
    stolenCargo() { return this.cargo.some(c => c.stolen > 0) }
    missionCargo() { return this.cargo.some(c => c.mission) }
    missionHere() { return Object.values(this.missions).some(m => m.destSystem && m.destSystem === this.system) }
    missionExpiring(hours = 1) { return Object.values(this.missions).some(m => m.expiry && Date.parse(m.expiry) - Date.now() < hours * 3.6e6 && Date.parse(m.expiry) > Date.now()) }
    wanted() { return this.legal !== 'Clean' && this.legal !== 'Allied' || this.crimes.some(c => c.bounty > 0 || c.fine > 0) }
    systemValue() { return Object.values(this.bodies).reduce((n, b) => n + (b.value ?? 0), 0) }
}
