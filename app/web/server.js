// The app's web server: a phone or tablet opens http://<this computer>:7483/
// and becomes a grid of buttons (web-device.js). It only talks to paired
// devices: pairing uses a short-lived one-time code (shown in the app as a QR
// code); a paired device then gets its own secret key, kept by the page (and
// in the address saved to the home screen). Only a hash of each key is stored.
import http from 'node:http'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import QRCode from 'qrcode'
import { createCanvas } from 'canvas'

const here = path.dirname(fileURLToPath(import.meta.url))
export const WEB_PORT = 7483
const PAIR_MINUTES = 10
const MAX_TRIES = 5
export const hashKey = key => crypto.createHash('sha256').update(String(key)).digest('hex')

// This computer's addresses on the local network
export function lanAddresses() {
    return Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a.address)
}

// A home-screen icon: the grid motif
function icon(size) {
    const c = createCanvas(size, size), ctx = c.getContext('2d')
    ctx.fillStyle = '#0d1014'; ctx.fillRect(0, 0, size, size)
    const n = 3, gap = size * 0.06, cell = (size - gap * (n + 1)) / n
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#ff7700' : '#2a3540'
        ctx.beginPath(); ctx.roundRect(gap + x * (cell + gap), gap + y * (cell + gap), cell, cell, cell * 0.18); ctx.fill()
    }
    return c.toBuffer('image/png')
}

export class WebServer {
    pairing = null // { code, expires, tries }

    // findClient(keyHash) -> controller id or null; pair({ screen, name }) -> { id, key }
    // connect(id, socket, hello); log(message)
    constructor({ findClient, pair, connect, log, port = WEB_PORT }) {
        Object.assign(this, { findClient, pair, connect, log, port })
    }

    async start() {
        // The page carries a version (its file's change time) so an open page
        // that's older than the file can be told to reload
        const pageFile = path.join(here, 'page.html')
        const page = async () => (await readFile(pageFile, 'utf8')).replace('__PAGE_VERSION__', await this.pageVersion())
        this.pageVersion = async () => String(Math.round((await stat(pageFile)).mtimeMs))
        const icons = { 180: icon(180), 512: icon(512) }
        this.server = http.createServer(async (req, res) => {
            const u = new URL(req.url, 'http://x')
            const send = (type, body, cache = 'no-store') => res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache }).end(body)
            if (u.pathname === '/') return send('text/html; charset=utf-8', await page())
            if (u.pathname === '/manifest.webmanifest') return send('application/manifest+json', JSON.stringify({
                name: 'Loupedeck buttons', short_name: 'Buttons', display: 'fullscreen', orientation: 'any',
                background_color: '#0d1014', theme_color: '#0d1014',
                // The home-screen icon keeps the paired key in its address
                start_url: u.searchParams.get('start') || '/',
                icons: [{ src: '/icon-180.png', sizes: '180x180', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
            }))
            const ic = /^\/icon-(180|512)\.png$/.exec(u.pathname)
            if (ic) return send('image/png', icons[ic[1]], 'max-age=86400')
            res.writeHead(404).end()
        })
        this.wss = new WebSocketServer({ server: this.server, path: '/ws', maxPayload: 64 * 1024 })
        this.wss.on('connection', socket => this.onSocket(socket))
        // ws passes the server's errors on; without a listener there, a busy
        // port would throw instead of failing the start
        const listening = new Promise((resolve, reject) => {
            this.wss.on('error', reject)
            this.server.once('error', reject)
            this.server.listen(this.port, '0.0.0.0', resolve)
        })
        await listening
        this.wss.removeAllListeners('error')
        this.wss.on('error', err => this.log(`Phone/tablet server: ${err.message}`))
        this.log(`Phone/tablet server on port ${this.port}`)
    }

    stop() {
        // Drop open pages too, so the port is free to start again
        for (const socket of this.wss?.clients ?? []) socket.terminate()
        this.wss?.close()
        this.server?.closeAllConnections?.()
        this.server?.close()
        this.wss = this.server = null
    }

    // A new one-time pairing code, with the address and QR code to open it
    async newPairing() {
        this.pairing = { code: String(crypto.randomInt(100000, 1000000)), expires: Date.now() + PAIR_MINUTES * 60000, tries: 0 }
        const urls = lanAddresses().map(ip => `http://${ip}:${this.port}/?pair=${this.pairing.code}`)
        return { code: this.pairing.code, urls, minutes: PAIR_MINUTES, qr: urls[0] ? await QRCode.toDataURL(urls[0], { margin: 1, width: 280 }) : null }
    }

    checkPairing(code) {
        const p = this.pairing
        if (!p || Date.now() > p.expires) return 'That pairing code has expired; make a new one in the app'
        if (String(code) !== p.code) {
            if (++p.tries >= MAX_TRIES) this.pairing = null
            return 'Wrong pairing code'
        }
        this.pairing = null // one use only
        return null
    }

    onSocket(socket) {
        let ready = false
        const reply = msg => socket.readyState === 1 && socket.send(JSON.stringify(msg))
        const timer = setTimeout(() => !ready && socket.close(), 15000)
        socket.on('message', async raw => {
            let msg
            try { msg = JSON.parse(raw) } catch { return }
            if (ready) return socket.emit('input', msg)
            if (msg.t !== 'hello') return
            // An old copy of the page: have it reload (it then says hello again)
            if (msg.version && msg.version !== await this.pageVersion()) { reply({ t: 'reload' }); return socket.close() }
            let id = msg.key ? this.findClient(hashKey(msg.key)) : null
            let key = msg.key
            if (!id && msg.pair) {
                const err = this.checkPairing(msg.pair)
                if (err) { reply({ t: 'denied', why: err }); return socket.close() }
                ;({ id, key } = await this.pair({ screen: msg.screen ?? {}, name: String(msg.name ?? 'Phone').slice(0, 40) }))
                reply({ t: 'paired', key })
            }
            if (!id) { reply({ t: 'denied', why: msg.key ? 'This device is no longer paired; pair it again from the app' : 'Pair this device from the app first' }); return socket.close() }
            ready = true
            clearTimeout(timer)
            this.connect(id, socket, msg)
        })
    }
}
