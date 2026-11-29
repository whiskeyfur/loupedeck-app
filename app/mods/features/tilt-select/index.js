// Tilt to switch. The feature id stays 'tiltSelect', so settings written before
// this was a mod still mean the same thing.
import { registerFeature } from '../../../features.js'

registerFeature('tiltSelect', { mod: 'features/tilt-select', label: "Tilt to switch", description: "Lets a phone or tablet treat upside down as \"tilted to switch pages\" with the picture kept readable. iPadOS reports it unreliably. Pick it per device: right-click a phone or tablet, then \"Upside down means...\"." })
