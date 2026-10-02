// Everything the game reports that can trigger actions, from the Status file
// and Player Journal docs (doc.elitedangereuse.fr, edcodex.info):
//  - Status.json flags turning on or off, GUI screen changes, legal state
//  - every Player Journal event
import { CONTEXTS } from './elite-status.js'

export const FLAGS = [
    'Docked', 'Landed', 'Landing gear down', 'Shields up', 'Supercruise', 'Flight assist off', 'Hardpoints deployed', 'In wing',
    'Lights on', 'Cargo scoop deployed', 'Silent running', 'Scooping fuel', 'SRV handbrake', 'SRV turret view', 'SRV turret retracted', 'SRV drive assist',
    'FSD mass locked', 'FSD charging', 'FSD cooldown', 'Low fuel', 'Overheating', 'Has lat/long', 'In danger', 'Being interdicted',
    'In main ship', 'In fighter', 'In SRV', 'HUD analysis mode', 'Night vision', 'Altitude from average radius', 'FSD jump', 'SRV high beam',
]

export const FLAGS2 = [
    'On foot', 'In taxi', 'In multicrew', 'On foot in station', 'On foot on planet', 'Aiming down sight', 'Low oxygen', 'Low health',
    'Cold', 'Hot', 'Very cold', 'Very hot', 'Glide mode', 'On foot in hangar', 'On foot in social space', 'On foot exterior',
    'Breathable atmosphere', 'Telepresence multicrew', 'Physical multicrew', 'FSD hyperdrive charging',
]

export const GUI_FOCUS = [
    'No panel', 'Right panel (internal)', 'Left panel (external)', 'Comms panel', 'Role panel', 'Station services',
    'Galaxy map', 'System map', 'Orrery', 'FSS', 'Surface scanner (DSS)', 'Codex',
]

export const LEGAL_STATES = ['Clean', 'IllegalCargo', 'Speeding', 'Wanted', 'Hostile', 'PassengerWanted', 'Warrant', 'Allied', 'Thargoid']

const JOURNAL = {
    'Startup': 'Cargo ClearSavedGame Commander Loadout Materials Missions NewCommander LoadGame Passengers Powerplay Progress Rank Reputation Statistics',
    'Travel': 'ApproachBody Docked DockingCancelled DockingDenied DockingGranted DockingRequested DockingTimeout FSDJump FSDTarget LeaveBody Liftoff Location StartJump SupercruiseEntry SupercruiseExit Touchdown Undocked NavRoute NavRouteClear',
    'Combat': 'Bounty CapShipBond Died EscapeInterdiction FactionKillBond FighterDestroyed HeatDamage HeatWarning HullDamage Interdicted Interdiction PVPKill ShieldState ShipTargeted SRVDestroyed UnderAttack',
    'Exploration': 'CodexEntry DiscoveryScan Scan FSSAllBodiesFound FSSBodySignals FSSDiscoveryScan FSSSignalDiscovered MaterialCollected MaterialDiscarded MaterialDiscovered MultiSellExplorationData NavBeaconScan BuyExplorationData SAAScanComplete SAASignalsFound ScanBaryCentre SellExplorationData Screenshot',
    'Trade': 'AsteroidCracked BuyTradeData CollectCargo EjectCargo MarketBuy MarketSell MiningRefined',
    'Station Services': 'BuyAmmo BuyDrones CargoDepot CommunityGoal CommunityGoalDiscard CommunityGoalJoin CommunityGoalReward CrewAssign CrewFire CrewHire EngineerApply EngineerContribution EngineerCraft EngineerLegacyConvert EngineerProgress FetchRemoteModule Market MassModuleStore MaterialTrade MissionAbandoned MissionAccepted MissionCompleted MissionFailed MissionRedirected ModuleBuy ModuleRetrieve ModuleSell ModuleSellRemote ModuleStore ModuleSwap Outfitting PayBounties PayFines PayLegacyFines RedeemVoucher RefuelAll RefuelPartial Repair RepairAll RestockVehicle ScientificResearch SearchAndRescue SellDrones SellShipOnRebuy SetUserShipName Shipyard ShipyardNew ShipyardSell ShipyardTransfer ShipyardSwap StoredModules StoredShips TechnologyBroker ClearImpound',
    'Odyssey': 'Backpack BackpackChange BookDropship BookTaxi BuyMicroResources BuySuit BuyWeapon CancelDropship CancelTaxi CollectItems CreateSuitLoadout DeleteSuitLoadout Disembark DropItems DropShipDeploy Embark FCMaterials LoadoutEquipModule LoadoutRemoveModule RenameSuitLoadout ScanOrganic SellMicroResources SellOrganicData SellSuit SellWeapon ShipLocker SwitchSuitLoadout TransferMicroResources TradeMicroResources UpgradeSuit UpgradeWeapon UseConsumable',
    'Fleet Carriers': 'CarrierJump CarrierBuy CarrierStats CarrierJumpRequest CarrierDecommission CarrierCancelDecommission CarrierBankTransfer CarrierDepositFuel CarrierCrewServices CarrierFinance CarrierShipPack CarrierModulePack CarrierTradeOrder CarrierDockingPermission CarrierNameChanged CarrierJumpCancelled',
    'Squadrons': 'AppliedToSquadron DisbandedSquadron InvitedToSquadron JoinedSquadron KickedFromSquadron LeftSquadron SharedBookmarkToSquadron SquadronCreated SquadronDemotion SquadronPromotion SquadronStartup WonATrophyForSquadron',
    'Powerplay': 'PowerplayCollect PowerplayDefect PowerplayDeliver PowerplayFastTrack PowerplayJoin PowerplayLeave PowerplaySalary PowerplayVote PowerplayVoucher',
    'Colonisation': 'Colonisation ColonisationConstructionDepot ColonisationContribution',
    'Other': 'AfmuRepairs ApproachSettlement ChangeCrewRole CockpitBreached CommitCrime Continued CrewLaunchFighter CrewMemberJoins CrewMemberQuits CrewMemberRoleChange CrimeVictim DatalinkScan DatalinkVoucher DataScanned DockFighter DockSRV EndCrewSession FighterRebuilt FuelScoop Friends JetConeBoost JetConeDamage JoinACrew KickCrewMember LaunchDrone LaunchFighter LaunchSRV ModuleInfo Music NpcCrewPaidWage NpcCrewRank Promotion ProspectedAsteroid QuitACrew RebootRepair ReceiveText RepairDrone ReservoirReplenished Resurrect Scanned SelfDestruct SendText Shutdown Synthesis SystemsShutdown USSDrop VehicleSwitch WingAdd WingInvite WingJoin WingLeave CargoTransfer SupercruiseDestinationDrop Fileheader GameModeChange',
}

// Trigger ids:
//   flag.<bit>.on|off, flag2.<bit>.on|off, gui.<n>, legal.<state>,
//   status.firegroup, status.pips, ctx.<situation>, journal.<Event>
export function triggerCatalogue() {
    const out = []
    FLAGS.forEach((name, bit) => {
        out.push({ id: `flag.${bit}.on`, group: 'Status: ship & SRV', label: `${name}: on` })
        out.push({ id: `flag.${bit}.off`, group: 'Status: ship & SRV', label: `${name}: off` })
    })
    FLAGS2.forEach((name, bit) => {
        out.push({ id: `flag2.${bit}.on`, group: 'Status: on foot & more', label: `${name}: on` })
        out.push({ id: `flag2.${bit}.off`, group: 'Status: on foot & more', label: `${name}: off` })
    })
    GUI_FOCUS.forEach((name, n) => out.push({ id: `gui.${n}`, group: 'Screen opened', label: name }))
    LEGAL_STATES.forEach(s => out.push({ id: `legal.${s}`, group: 'Legal state', label: s.replace(/([a-z])([A-Z])/g, '$1 $2') }))
    out.push({ id: 'status.firegroup', group: 'Status: values', label: 'Fire group changed' })
    out.push({ id: 'status.pips', group: 'Status: values', label: 'Power distribution (pips) changed' })
    for (const c of CONTEXTS) out.push({ id: `ctx.${c.id}`, group: 'Situation entered', label: c.label })
    for (const [cat, names] of Object.entries(JOURNAL)) {
        for (const name of names.split(' ')) out.push({ id: `journal.${name}`, group: `Journal: ${cat}`, label: name.replace(/([a-z])([A-Z])/g, '$1 $2') })
    }
    return out
}

// Triggers fired by a change from one status to the next
export function statusTriggers(prev, next) {
    const out = []
    const edges = (key, prefix, count) => {
        const a = prev?.[key] ?? 0, b = next[key] ?? 0
        for (let bit = 0; bit < count; bit++) {
            const was = Boolean(a & (1 << bit)), is = Boolean(b & (1 << bit))
            if (was !== is || !prev) if (is || prev) out.push(`${prefix}.${bit}.${is ? 'on' : 'off'}`)
        }
    }
    edges('Flags', 'flag', 32)
    edges('Flags2', 'flag2', 20)
    if (next.GuiFocus !== undefined && next.GuiFocus !== prev?.GuiFocus) out.push(`gui.${next.GuiFocus}`)
    if (next.LegalState && next.LegalState !== prev?.LegalState) out.push(`legal.${next.LegalState}`)
    if (prev && next.FireGroup !== undefined && next.FireGroup !== prev.FireGroup) out.push('status.firegroup')
    if (prev && next.Pips && String(next.Pips) !== String(prev.Pips)) out.push('status.pips')
    return out
}
