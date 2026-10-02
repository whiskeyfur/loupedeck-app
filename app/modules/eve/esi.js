// EVE Online's ESI web API: public data (no login) and, after an EVE SSO
// login, the character's location, ship, wallet and skill queue.
//
// SSO uses the PKCE flow for desktop apps: you register a free app at
// developers.eveonline.com (callback http://localhost:7482/callback) and give
// the app its Client ID; no secret is needed. If the app was registered with
// another callback address, the browser lands there after login and you paste
// that address back into the app; if it has a secret, it's sent with token
// requests (both live only in local settings). Any number of
// characters can be logged in (an account has several); their tokens are kept
// in the app's local settings (eve.characters), never in the repo.
import http from 'node:http'
import crypto from 'node:crypto'

const ESI = 'https://esi.evetech.net/latest'
const SSO = 'https://login.eveonline.com/v2/oauth'
export const CALLBACK_PORT = 7482
export const CALLBACK = `http://localhost:${CALLBACK_PORT}/callback`
export const SCOPES = ['esi-location.read_location.v1', 'esi-location.read_ship_type.v1', 'esi-location.read_online.v1', 'esi-wallet.read_character_wallet.v1', 'esi-skills.read_skillqueue.v1', 'esi-skills.read_skills.v1']

const b64url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export class Esi {
    cache = new Map()
    access = {} // character id -> { token, expires }

    constructor(settings) {
        this.settings = settings
    }

    conf() {
        const c = this.settings.get('eve') ?? {}
        // Before several characters: one login at the top level
        if (c.refreshToken && c.characterId) return { ...c, characters: { ...c.characters, [c.characterId]: { name: c.character, refreshToken: c.refreshToken } } }
        return c
    }
    async saveConf(patch) {
        const { refreshToken, characterId, character, ...rest } = this.conf()
        await this.settings.set('eve', { ...rest, ...patch })
    }

    // Logged-in characters: [{ id, name }]
    characters() { return Object.entries(this.conf().characters ?? {}).map(([id, c]) => ({ id: Number(id), name: c.name })) }

    // auth: the character id whose login to use
    async get(path, { auth = null, ttl = 60000 } = {}) {
        const key = path
        const hit = this.cache.get(key)
        if (hit && Date.now() - hit.at < ttl) return hit.data
        const headers = { 'User-Agent': 'loupedeck-app (EVE module)' }
        if (auth) headers.Authorization = `Bearer ${await this.token(auth)}`
        const res = await fetch(ESI + path, { headers, signal: AbortSignal.timeout(15000) })
        if (!res.ok) throw new Error(`ESI ${path}: HTTP ${res.status}`)
        const data = await res.json()
        this.cache.set(key, { at: Date.now(), data })
        return data
    }

    async post(path, body) {
        const res = await fetch(ESI + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'loupedeck-app (EVE module)' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })
        if (!res.ok) throw new Error(`ESI ${path}: HTTP ${res.status}`)
        return res.json()
    }

    // Names → ids (systems, items), cached
    async ids(names) {
        const key = 'ids:' + names.join('|')
        if (this.cache.has(key)) return this.cache.get(key).data
        const data = await this.post('/universe/ids/', names)
        this.cache.set(key, { at: Date.now(), data })
        return data
    }

    async systemInfo(name) {
        const id = (await this.ids([name])).systems?.[0]?.id
        if (!id) return null
        return this.systemById(id)
    }

    async systemById(id) {
        const sys = await this.get(`/universe/systems/${id}/`, { ttl: 864e5 })
        const con = await this.get(`/universe/constellations/${sys.constellation_id}/`, { ttl: 864e5 })
        const reg = await this.get(`/universe/regions/${con.region_id}/`, { ttl: 864e5 })
        return { id, name: sys.name, security: sys.security_status, constellation: con.name, region: reg.name }
    }

    // Best sell and buy in Jita 4-4 (The Forge) for an item name
    async jita(name) {
        const id = (await this.ids([name])).inventory_types?.[0]?.id
        if (!id) return null
        const orders = await this.get(`/markets/10000002/orders/?type_id=${id}&order_type=all`, { ttl: 300000 })
        const jita = orders.filter(o => o.location_id === 60003760)
        const sells = jita.filter(o => !o.is_buy_order).map(o => o.price), buys = jita.filter(o => o.is_buy_order).map(o => o.price)
        return { name, sell: sells.length ? Math.min(...sells) : null, buy: buys.length ? Math.max(...buys) : null }
    }

    // ---- SSO ----

    loggedIn(id = null) { return id ? Boolean(this.conf().characters?.[id]) : this.characters().length > 0 }

    // Start a login: returns the URL to open in the browser. Resolves `done`
    // when EVE redirects back to the local callback.
    // The callback registered for the EVE app (default: the local one)
    callback() { return this.conf().callback || CALLBACK }
    localCallback() {
        const u = new URL(this.callback())
        return ['localhost', '127.0.0.1'].includes(u.hostname) ? u : null
    }

    // Start a login: returns the URL to open in the browser. `done` resolves
    // when the browser comes back to this computer: straight from EVE with the
    // local callback, or forwarded by your own callback page to
    // http://localhost:7482/callback (no port forwarding needed: the browser
    // is on this computer). With another callback `paste` is true as well:
    // finish(addressTheBrowserLandedOn) works if nothing forwards it.
    login() {
        const { clientId } = this.conf()
        if (!clientId) throw new Error('Set your EVE app Client ID first')
        const verifier = b64url(crypto.randomBytes(32))
        const challenge = b64url(crypto.createHash('sha256').update(verifier).digest())
        const state = b64url(crypto.randomBytes(12))
        const callback = this.callback()
        const url = `${SSO}/authorize?response_type=code&redirect_uri=${encodeURIComponent(callback)}&client_id=${clientId}&scope=${encodeURIComponent(SCOPES.join(' '))}&code_challenge=${challenge}&code_challenge_method=S256&state=${state}`
        this.pending = { state, verifier, clientId }
        const local = this.localCallback() ?? new URL(CALLBACK)
        this.server?.close()
        const done = new Promise((resolve, reject) => {
            const server = this.server = http.createServer(async (req, res) => {
                const u = new URL(req.url, callback)
                if (u.pathname !== local.pathname) { res.writeHead(404).end(); return }
                const ok = u.searchParams.get('state') === state && u.searchParams.get('code')
                res.writeHead(200, { 'Content-Type': 'text/html' }).end(ok ? '<h2>Back in the Loupedeck app: finishing the EVE login there. You can close this tab.</h2>' : '<h2>Login failed.</h2>')
                server.close()
                this.server = null
                if (!ok) return reject(new Error('EVE login was cancelled or didn\'t match'))
                try { resolve(await this.finish(u.href)) } catch (err) { reject(err) }
            })
            server.on('error', reject)
            server.listen(Number(local.port) || 80, '127.0.0.1')
            setTimeout(() => { server.close(); reject(new Error('EVE login timed out')) }, 5 * 60000).unref()
        })
        return { url, done, paste: !this.localCallback() }
    }

    // Finish a login from the address EVE sent the browser to (?code=…&state=…)
    async finish(address) {
        const p = this.pending
        if (!p) throw new Error('start the EVE login first')
        let u
        try { u = new URL(address.trim().replace(/&amp;/g, '&')) } catch { throw new Error("that isn't a web address") }
        const code = u.searchParams.get('code')
        if (!code) throw new Error('that address has no login code in it (it should contain ?code=)')
        if (u.searchParams.get('state') !== p.state) throw new Error("that address is from a different login attempt; start again")
        this.pending = null
        this.server?.close()
        this.server = null
        return this.tokenRequest({ grant_type: 'authorization_code', code, client_id: p.clientId, code_verifier: p.verifier })
    }

    async tokenRequest(params) {
        const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Host: 'login.eveonline.com' }
        // Apps registered with a secret authenticate with it
        const { clientId, clientSecret } = this.conf()
        if (clientSecret) headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`
        const res = await fetch(`${SSO}/token`, { method: 'POST', headers, body: new URLSearchParams(params), signal: AbortSignal.timeout(15000) })
        if (!res.ok) throw new Error(`EVE SSO: HTTP ${res.status} ${(await res.text()).slice(0, 100)}`)
        const t = await res.json()
        // The access token is a JWT naming the character
        const claims = JSON.parse(Buffer.from(t.access_token.split('.')[1], 'base64url').toString())
        const characterId = Number(String(claims.sub).split(':').pop())
        this.access[characterId] = { token: t.access_token, expires: Date.now() + (t.expires_in - 30) * 1000 }
        await this.saveConf({ characters: { ...this.conf().characters, [characterId]: { name: claims.name, refreshToken: t.refresh_token } } })
        return claims.name
    }

    async token(id) {
        const a = this.access[id]
        if (a && Date.now() < a.expires) return a.token
        const { characters, clientId } = this.conf()
        const c = characters?.[id]
        if (!c) throw new Error('that character isn\'t logged in to EVE')
        await this.tokenRequest({ grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: clientId })
        return this.access[id].token
    }

    async logout(id) {
        delete this.access[id]
        const characters = { ...this.conf().characters }
        delete characters[id]
        await this.saveConf({ characters })
    }
}
