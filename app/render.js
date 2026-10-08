// Draws a control state (background, image, text) into a canvas.
// The same canvas goes to the device and, as a PNG, to the editor preview.
import { createCanvas, loadImage } from 'canvas'

const imageCache = new Map()

async function getImage(src) {
    if (!imageCache.has(src)) imageCache.set(src, loadImage(src).catch(() => null))
    return imageCache.get(src)
}

export const FONTS = {
    sans: 'DejaVu Sans', narrow: 'Nimbus Sans Narrow', serif: 'DejaVu Serif', mono: 'JetBrains Mono',
}

function roundedRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2))
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
}

// State look fields (all optional):
//   bg, bg2 (gradient to), fg, text, fontSize, font, bold, halign, valign, outline,
//   image, fit, imgScale (%), imgOpacity (%), borderWidth, borderColor, radius,
//   barColor, barPos (top/bottom/left/right), barSize
export async function renderState(state, w, h) {
    const canvas = createCanvas(w, h)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, w, h)

    // Background, clipped to the rounded frame
    const radius = Number(state.radius) || 0
    ctx.save()
    roundedRect(ctx, 0, 0, w, h, radius)
    ctx.clip()
    if (state.bg2) {
        const g = ctx.createLinearGradient(0, 0, 0, h)
        g.addColorStop(0, state.bg || '#000000')
        g.addColorStop(1, state.bg2)
        ctx.fillStyle = g
    } else ctx.fillStyle = state.bg || '#000000'
    ctx.fillRect(0, 0, w, h)

    const img = state.image ? await getImage(state.image) : null
    if (img) {
        const zoom = (Number(state.imgScale) || 100) / 100
        const scale = (state.fit === 'cover' ? Math.max : Math.min)(w / img.width, h / img.height) * zoom
        const iw = img.width * scale, ih = img.height * scale
        ctx.globalAlpha = (state.imgOpacity ?? 100) / 100
        ctx.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih)
        ctx.globalAlpha = 1
    }

    // A meter filling up from the bottom (button apps, like Elite's power pips)
    if (state.fillLevel > 0) {
        ctx.fillStyle = state.fillColor || '#00ff66'
        ctx.globalAlpha = 0.55
        ctx.fillRect(0, h * (1 - Math.min(1, state.fillLevel)), w, h * Math.min(1, state.fillLevel))
        ctx.globalAlpha = 1
    }

    // Indicator bar, e.g. a lit strip showing a toggle is on
    if (state.barPos && state.barPos !== 'none') {
        const size = Number(state.barSize) || Math.round(Math.min(w, h) / 10)
        ctx.fillStyle = state.barColor || '#00ff66'
        const rects = { top: [0, 0, w, size], bottom: [0, h - size, w, size], left: [0, 0, size, h], right: [w - size, 0, size, h] }
        ctx.fillRect(...rects[state.barPos])
    }
    ctx.restore()

    const borderWidth = Number(state.borderWidth) || 0
    if (borderWidth > 0) {
        ctx.lineWidth = borderWidth
        ctx.strokeStyle = state.borderColor || '#ffffff'
        roundedRect(ctx, borderWidth / 2, borderWidth / 2, w - borderWidth, h - borderWidth, Math.max(0, radius - borderWidth / 2))
        ctx.stroke()
    }

    const text = (state.text || '').replace(/\s+$/, '')
    if (text.trim()) {
        const lines = text.split('\n')
        // Text stays inside a margin (on Loupedeck-style screens the dividers
        // between keys cover the edges): too wide or tall, it's made smaller
        const pad = Math.max(4, borderWidth + 3, Math.round(Math.min(w, h) * 0.1))
        const font = s => `${state.bold === false ? '' : 'bold '}${s}px "${FONTS[state.font] || FONTS.sans}"`
        let size = state.fontSize || 20
        ctx.font = font(size)
        const widest = Math.max(...lines.map(l => ctx.measureText(l).width))
        const fitScale = Math.min(1, (w - 2 * pad) / Math.max(1, widest), (h - 2 * pad) / (size * 1.15 * lines.length))
        if (fitScale < 1) { size = Math.max(6, Math.floor(size * fitScale)); ctx.font = font(size) }
        const halign = state.halign || 'center'
        ctx.textAlign = halign
        ctx.textBaseline = 'middle'
        const lineH = size * 1.15
        const block = lineH * lines.length
        const valign = state.valign || 'middle'
        const top = valign === 'top' ? pad + lineH / 2 : valign === 'bottom' ? h - pad - block + lineH / 2 : h / 2 - (lineH * (lines.length - 1)) / 2
        const x = halign === 'left' ? pad : halign === 'right' ? w - pad : w / 2
        const outline = state.outline ?? Boolean(img)
        lines.forEach((line, i) => {
            if (outline) {
                ctx.lineWidth = Math.max(2, size / 6)
                ctx.strokeStyle = 'rgba(0,0,0,0.85)'
                ctx.lineJoin = 'round'
                ctx.strokeText(line, x, top + i * lineH)
            }
            ctx.fillStyle = state.fg || '#ffffff'
            ctx.fillText(line, x, top + i * lineH)
        })
    }
    return canvas
}

// Shrink a picked image file so profiles stay small; returns a PNG data URL
export async function normalizeImage(buffer, maxSide = 240) {
    const img = await loadImage(buffer)
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
    const canvas = createCanvas(Math.round(img.width * scale), Math.round(img.height * scale))
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
}

// How far through a hold a control is: a hollow ring that fills clockwise from
// the top and closes the circle as the hold fires. Drawn over the key's own
// picture, in the colours of the game showing (themes.js).
export function drawHoldRing(ctx, w, h, fraction, theme = {}) {
    const cx = w / 2, cy = h / 2
    const r = Math.min(w, h) * 0.34
    const width = Math.max(2, Math.min(w, h) * 0.08)
    const TOP = -Math.PI / 2
    const end = TOP + Math.PI * 2 * Math.max(0, Math.min(1, fraction))
    ctx.save()
    ctx.lineCap = 'butt'
    // The key's own picture steps back while the ring is over it
    ctx.fillStyle = 'rgba(0,0,0,0.3)'
    ctx.fillRect(0, 0, w, h)
    // A dark halo, so the ring reads over artwork of any colour
    ctx.lineWidth = width + Math.max(2, width * 0.5)
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()
    // The track, then the part filled in so far
    ctx.lineWidth = width
    ctx.strokeStyle = theme.dim ?? '#3a3a3a'
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = theme.main ?? '#ff7700'
    ctx.beginPath()
    ctx.arc(cx, cy, r, TOP, end)
    ctx.stroke()
    ctx.restore()
}
