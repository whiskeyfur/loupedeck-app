// A elite app. Its registered id stays 'market', so profiles that
// already use it keep working. The game it belongs to is in mod.json.
import { registerApps } from '../../../microapps.js'
import { ago, fmt, pretty } from '../../games/elite/_apps-base.js'

class MarketApp {
    static title = 'Market'
    static description = 'Where to sell your cargo, and trade ideas from the station you\'re docked at'
    views = [{ title: 'MARKET', subtitle: 'waiting for Elite', rows: [], footer: '' }]
    index = 0

    constructor(shared) {
        this.market = shared.market
    }

    async update() {
        const m = this.market
        const views = []
        if (!m.system) views.push({ title: 'MARKET', subtitle: 'waiting for Elite', rows: [{ label: 'No location yet', value: '', note: 'Start the game and the market follows you' }] })
        if (m.docked && m.station) {
            const ideas = await m.tradeIdeas()
            views.push({
                title: `TRADE FROM ${m.station.name.toUpperCase()}`, subtitle: `${m.system} · best buys here, sold within 40 ly`,
                rows: ideas.slice(0, 3).map(i => ({ label: i.label ?? pretty(i.name), value: `+${fmt(i.profit)}/t`, short: `+${fmt(i.profit)}`, note: `buy ${fmt(i.buy)} → ${fmt(i.price)} at ${i.station} (${i.system}, ${Math.round(i.distance)} ly, pad ${'SML'[i.pad - 1] ?? '?'})` })),
                empty: m.local ? 'Nothing here sells for more nearby' : 'Loading this market…',
                footer: ideas[0] ? `prices ${ago(ideas[0].updated)} · Ardent / EDDN` : '',
            })
        }
        const cargo = m.cargo.slice(0, 5)
        const allBest = await Promise.all(cargo.map(c => m.bestSells(c.name)))
        const names = await m.names()
        for (const [k, c] of cargo.entries()) {
            const label = c.label ?? names[c.name] ?? pretty(c.name)
            const here = m.docked ? m.local?.find(i => i.name === c.name) : null
            const best = allBest[k]
            const rows = []
            if (here?.sell) rows.push({ label: 'Here', value: `${fmt(here.sell)}`, short: fmt(here.sell), note: `${m.station?.name} · galactic mean ${fmt(here.mean)}` })
            for (const b of best.slice(0, here ? 2 : 3)) rows.push({ label: `${Math.round(b.distance)} ly`, value: fmt(b.price), short: fmt(b.price), note: `${b.station} (${b.system}) · pad ${'SML'[b.pad - 1] ?? '?'} · demand ${fmt(b.demand)}` })
            views.push({ title: `SELL ${label.toUpperCase()} ×${c.count}`, subtitle: `best prices within 40 ly of ${m.system}`, rows, empty: 'No buyers nearby', footer: best[0] ? `prices ${ago(best[0].updated)} · Ardent / EDDN` : '' })
        }
        if (m.system && !m.docked && !m.cargo.length) views.push({ title: 'MARKET', subtitle: m.system, rows: [{ label: 'Hold empty', value: '', note: 'Dock at a station for trade ideas' }] })
        this.views = views.length ? views : this.views
        this.index %= this.views.length
    }

    tap() {
        this.index = (this.index + 1) % this.views.length
    }
}

registerApps('elite', { 'market': MarketApp })
