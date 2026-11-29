// Razer Stream Controller: what the editor and the controller need to know about the
// shape of it. The driver that talks to the hardware stays in src/ --
// this is the descriptor, and it's what switching the deck off removes.
import { registerDeck, SIX_KNOBS } from '../../../controls.js'

registerDeck('rsc', { name: 'Razer Stream Controller', keys: 12, cols: 4, keySize: 90, screen: [480, 270], keyX: 60, strips: true, knobs: SIX_KNOBS, round: 8 })
