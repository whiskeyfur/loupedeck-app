// Loupedeck+: what the editor and the controller need to know about the
// shape of it. The driver that talks to the hardware stays in src/ --
// this is the descriptor, and it's what switching the deck off removes.
import { registerDeck, SIX_KNOBS } from '../../../controls.js'

registerDeck('plus', { name: 'Loupedeck+', keys: 0, cols: 0, keySize: 0, screen: null, keyX: 0, strips: false, knobs: [], round: 0, plus: true })
