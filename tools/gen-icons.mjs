// Generates the app's icons from one motif: a 3 x 3 block of keys, two of them
// lit, like a deck. Run with `npm run icons`; writes app/icons/.
//
//   tray.png      transparent background, for the panel's status area (it sits
//                 on whatever colour the panel is, so no backdrop and no very
//                 dark or very light cells)
//   app-<n>.png   the window and launcher icon: the same keys on the app's
//                 dark rounded tile
import { createCanvas } from 'canvas'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'icons')
const LIT = '#ff7700'
const APP_SIZES = [16, 24, 32, 48, 64, 128, 256]

// The lit keys, as [column, row] on the 3 x 3 grid: a diagonal, so the motif
// reads even at 16px
const ON = new Set(['1,0', '0,1', '2,1', '1,2'])

function keys(ctx, size, { dim, inset = 0.08 }) {
    const n = 3
    const pad = size * inset
    const gap = size * 0.07
    const cell = (size - pad * 2 - gap * (n - 1)) / n
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            ctx.fillStyle = ON.has(`${x},${y}`) ? LIT : dim
            ctx.beginPath()
            ctx.roundRect(pad + x * (cell + gap), pad + y * (cell + gap), cell, cell, cell * 0.2)
            ctx.fill()
        }
    }
}

async function tray(size = 64) {
    const c = createCanvas(size, size)
    // Mid grey for the unlit keys: readable on a dark or a light panel
    keys(c.getContext('2d'), size, { dim: '#9aa4ae', inset: 0.04 })
    await writeFile(path.join(OUT, 'tray.png'), c.toBuffer('image/png'))
    return 'tray.png'
}

async function appIcon(size) {
    const c = createCanvas(size, size), ctx = c.getContext('2d')
    ctx.fillStyle = '#0d1014'
    ctx.beginPath()
    ctx.roundRect(0, 0, size, size, size * 0.18)
    ctx.fill()
    keys(ctx, size, { dim: '#2a3540', inset: 0.14 })
    const name = `app-${size}.png`
    await writeFile(path.join(OUT, name), c.toBuffer('image/png'))
    return name
}

await mkdir(OUT, { recursive: true })
const written = [await tray(), ...await Promise.all(APP_SIZES.map(appIcon))]
console.log(`Wrote ${written.length} icons to app/icons/: ${written.join(', ')}`)
