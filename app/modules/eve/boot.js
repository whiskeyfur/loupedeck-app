// EVE Online boot screen: the capsule coming online in New Eden's cool
// white and blue, hexagon emblem, and a welcome for the capsuleer (from the
// game logs, or the EVE login).
import { playBoot as play, THEMES } from '../../boot.js'

export function playBoot(controller, eve) {
    const name = eve.esi.conf().character ?? eve.character
    const ship = eve.ship?.type?.toUpperCase()
    const deck = ['DECK ' + controller.name.toUpperCase(), 'LINKED']
    return play(controller, {
        theme: THEMES.eve,
        info: {
            title: 'CAPSULE ONLINE', emblem: 'NEW EDEN', sub: eve.system ? eve.system.toUpperCase() : 'CAPSULEER',
            lines: [['CAPSULE', 'SEALED'], ['NEURAL LINK', 'SYNCHRONIZED'], ['CLONE BAY', 'STANDBY'], [ship ? `SHIP ${ship}` : 'SHIP INTERFACE', 'READY'], deck],
            extra: [['CAPACITOR', 'STABLE'], ['SENSORS', 'ONLINE'], ['WARP CORE', 'STABLE'], ['OVERVIEW', 'LOADED'], ['LOCAL', 'CONNECTED'], ['NEOCOM', 'ONLINE'], ['TRANQUILITY', 'LINKED']],
            welcome: name ? `WELCOME, CAPSULEER ${name.toUpperCase()}` : 'WELCOME, CAPSULEER',
            who: name ? name.toUpperCase() : 'CAPSULEER',
        },
    })
}
