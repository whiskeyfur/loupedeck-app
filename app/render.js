// Draws a control state (background, image, text) into a canvas.
// The same canvas goes to the device and, as a PNG, to the editor preview.
import { createCanvas, loadImage } from 'canvas'

const imageCache = new Map()

async function getImage(src) {
    if (!imageCache.has(src)) imageCache.set(src, loadImage(src).catch(() => null))
    return imageCache.get(src)
}

export async function renderState(state, w, h) {
    const canvas = createCanvas(w, h)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = state.bg || '#000000'
    ctx.fillRect(0, 0, w, h)

    const img = state.image ? await getImage(state.image) : null
    if (img) {
        const scale = (state.fit === 'cover' ? Math.max : Math.min)(w / img.width, h / img.height)
        const iw = img.width * scale, ih = img.height * scale
        ctx.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih)
    }

    const text = (state.text || '').trim()
    if (text) {
        const lines = text.split('\n')
        const size = state.fontSize || 20
        ctx.font = `bold ${size}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const lineH = size * 1.15
        const top = h / 2 - (lineH * (lines.length - 1)) / 2
        lines.forEach((line, i) => {
            if (img) {
                ctx.lineWidth = Math.max(2, size / 6)
                ctx.strokeStyle = 'rgba(0,0,0,0.8)'
                ctx.strokeText(line, w / 2, top + i * lineH)
            }
            ctx.fillStyle = state.fg || '#ffffff'
            ctx.fillText(line, w / 2, top + i * lineH)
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
