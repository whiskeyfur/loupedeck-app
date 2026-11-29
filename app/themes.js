// Colour schemes: what screen apps, alerts, button apps and the boot
// animation are drawn in. A game brings its own -- it declares `theme` on its
// module and registers it as its mod loads -- and Desktop (no game) uses a
// colour the user picks in Games. Nothing here names a game: a mod for a game
// this app has never heard of gets its colours the same way.
//   main: frames, headers, labels · dim: rules and quiet detail · hot: bright
//   text · bg: background · accent: values · glow: [r, g, b] for flashes
export const DEFAULT_DESKTOP_COLOR = '#3ad7b0'

export const GAME_THEMES = {}

// Called as a game's mod loads. `shape` is the motif the boot animation and
// the alert frames use ('ring', 'hex', 'square', ...).
export function registerTheme(game, theme) { GAME_THEMES[game] = theme }

const hex = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c ?? ''); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null }
const toHex = rgb => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)

// A whole scheme from one colour (Desktop)
export function themeFromColor(color) {
    const c = hex(color) ?? hex(DEFAULT_DESKTOP_COLOR)
    return { main: toHex(c), dim: toHex(mix(c, [0, 0, 0], 0.72)), hot: toHex(mix(c, [255, 255, 255], 0.8)), bg: toHex(mix(c, [0, 0, 0], 0.97)), accent: '#ffffff', glow: c, shape: 'square' }
}

// The scheme for a game, or Desktop's when that game brought none
export function themeFor(game, settings) {
    return GAME_THEMES[game] ?? themeFromColor(settings?.get?.('desktopColor'))
}
