// Galleon keyboard backlight. The feature id stays 'keyboardBacklight', so settings written before
// this was a mod still mean the same thing.
import { registerFeature } from '../../../features.js'

registerFeature('keyboardBacklight', { mod: 'features/galleon-backlight', label: "Galleon keyboard backlight", description: "Adds the Galleon keyboard's backlight to the Brightness action. Works, but the keyboard responded more slowly while it was in use. Needs 72-galleon-backlight.rules installed." })
