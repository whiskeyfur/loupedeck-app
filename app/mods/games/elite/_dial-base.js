// Elite Dangerous dial apps: what the CT's round screen shows under the dial.
import { registerDialApps, face } from '../../../dial-apps.js'
import { bindingState } from './elite-bindings.js'

export const TAU = Math.PI * 2
export const TOP = -Math.PI / 2

export function fit(ctx, text, family, max, width, weight = 'bold') {
    let size = Math.max(6, Math.round(max))
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 1 } while (ctx.measureText(text).width > width && size > 6)
}
export const HUD = '"Nimbus Sans Narrow"', MONO = '"JetBrains Mono"'

// A ring that fills clockwise from the top, with its own track behind it
export function ring(ctx, size, radius, width, fraction, color, track) {
    const r = size / 2
    ctx.lineCap = 'butt'
    ctx.lineWidth = width
    ctx.strokeStyle = track
    ctx.beginPath()
    ctx.arc(r, r, radius, 0, TAU)
    ctx.stroke()
    const part = Math.max(0, Math.min(1, fraction))
    if (part <= 0) return
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.arc(r, r, radius, TOP, TOP + part * TAU)
    ctx.stroke()
}

// Shields and hull as concentric rings: shields outside, hull inside, so the
// state of the ship reads at a glance without looking away from the screen

// Passed through so an app mod imports from one place
export { bindingState, face, registerDialApps }
