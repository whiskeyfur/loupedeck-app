// Features: the optional behaviours of the app itself, as opposed to a game,
// an app or a deck. Each is a mod (mods/features/<id>), so one can be added
// without the base app knowing it exists, and one can need something else --
// the Galleon's backlight needs the Galleon's deck, and goes when it goes.
//
// A feature's switch is its mod's switch: there's one answer to "is this on",
// not two. Some take effect at once (the web server starts or stops); the
// rest, like anything else here, at the next restart.
export const FEATURES = {}

export function registerFeature(id, def) { FEATURES[id] = { ...def, id } }
