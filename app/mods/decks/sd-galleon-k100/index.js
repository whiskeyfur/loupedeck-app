// Galleon K100 SD. Its shape comes from the @elgato-stream-deck library rather
// than from here; this says the app offers the model at all, so
// switching it off takes it out of the gallery and out of detection.
import { registerSdDeck } from '../../../controls.js'

registerSdDeck('galleon-k100')
