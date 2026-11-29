// Razer Stream Controller X: what the editor and the controller need to know about the
// shape of it. The driver that talks to the hardware stays in src/ --
// this is the descriptor, and it's what switching the deck off removes.
import { registerDeck, SIX_KNOBS } from '../../../controls.js'

registerDeck('rscx', { name: 'Razer Stream Controller X', keys: 15, cols: 5, keySize: 96, screen: [480, 288], keyX: 0, strips: false, knobs: [], round: 0 })
