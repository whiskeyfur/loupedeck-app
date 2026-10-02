// Colour schemes, one per game: what screen apps, alerts, button apps and the
// boot animation are drawn in. Elite is HUD orange, EVE is New Eden blue and
// white, and Desktop (no game) uses a colour the user picks in Games.
//   main: frames, headers, labels · dim: rules and quiet detail · hot: bright
//   text · bg: background · accent: values · glow: [r, g, b] for flashes
export const DEFAULT_DESKTOP_COLOR = '#3ad7b0'

export const GAME_THEMES = {
    elite: { main: '#ff7700', dim: '#5a2a00', hot: '#ffd9a8', bg: '#050302', accent: '#5fc8ff', glow: [255, 140, 30], shape: 'ring' },
    eve: { main: '#3fb8e8', dim: '#183a4a', hot: '#e8f4fa', bg: '#020507', accent: '#ffffff', glow: [120, 200, 255], shape: 'hex' },
}

const hex = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c ?? ''); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null }
const toHex = rgb => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)

// A whole scheme from one colour (Desktop)
export function themeFromColor(color) {
    const c = hex(color) ?? hex(DEFAULT_DESKTOP_COLOR)
    return { main: toHex(c), dim: toHex(mix(c, [0, 0, 0], 0.72)), hot: toHex(mix(c, [255, 255, 255], 0.8)), bg: toHex(mix(c, [0, 0, 0], 0.97)), accent: '#ffffff', glow: c, shape: 'square' }
}

// The scheme for a game: 'elite', 'eve', or anything else (Desktop)
export function themeFor(game, settings) {
    return GAME_THEMES[game] ?? themeFromColor(settings?.get?.('desktopColor'))
}
