// Loupedeck Live S: what the editor and the controller need to know about the
// shape of it. The driver that talks to the hardware stays in src/ --
// this is the descriptor, and it's what switching the deck off removes.
import { registerDeck, SIX_KNOBS } from '../../../controls.js'

registerDeck('lives', { name: 'Loupedeck Live S', keys: 15, cols: 5, keySize: 90, screen: [480, 270], keyX: 15, strips: false, knobs: ['knobTL', 'knobCL'], round: 4 })
