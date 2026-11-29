# Mods

Everything optional lives here, one directory per piece: a game, an app, a
deck. Each has a `mod.json` saying what it is and an `index.js` that registers
it. The loader (`app/mods/index.js`) finds them at start-up, skips the ones
switched off in **Settings → Mods**, and imports the rest.

Nothing else knows a mod exists. An app's `index.js` calls the same
`registerApps` / `registerButtonApps` / `registerDialApps` the app has always
used, so the editor lists, the controller and the profiles are unchanged — the
only difference is that the registration happens because a directory is there
and switched on, rather than because a file was imported by hand.

A mod that's missing or switched off leaves no trace: its app never appears in
any list, and a profile that still refers to it is left alone (the key draws
empty) so that switching it back on brings the layout back exactly.

## mod.json

```json
{
  "id": "memory",
  "name": "Memory",
  "kind": "button-app",
  "owner": "none",
  "description": "RAM in use, as a gauge",
  "requires": ["games/elite"]
}
```

- `kind` — `game`, `micro-app`, `button-app`, `dial-app` or `deck`.
- `owner` — which module the registries file it under: `core` (always there),
  `none` (the desktop, no game), or a game's id.
- `requires` — other mods (`<category>/<id>`) that must be present and on;
  an app of a game's names that game, so switching the game off takes its apps
  with it.
