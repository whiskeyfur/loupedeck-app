# loupedeck-app

Controls the Loupedeck CT (USB `2ec2:0007`, firmware 0.1.2) and the Razer
Stream Controller (USB `1532:0d06`, a rebadged Loupedeck Live) from Linux.
Any number of each can be plugged in at once: units are told apart by serial
number, listed in `devices.json`, and get their own tab and profile file.
New units are added automatically as "Loupedeck CT #2" and so on; double-click
a tab to rename it. Right-click a device tab for Rename, Play boot animation,
Duplicate into a virtual device (same model, copy of its profile), Show/Open
window and Delete (virtual devices; the profile is set aside as
`.deleted-<time>`, not erased), or Forget (an unplugged real unit).
**View → Decks…** shows every model the app supports as a scrolling list of
pictures; click one to add it as a virtual deck. A virtual button grid and a
phone or tablet are added from the foot of the same list.
An unplugged real unit also offers **Show on screen for now**: it stands in as
an on-screen window with its own profile and pages, until you close the window
or plug the unit in (the window then closes and the real one takes over).
**Show on screen when unplugged** (a tick on the tab's right-click menu, set any
time, kept in `devices.json`) does that by itself whenever the unit is
unplugged; closing the window by hand keeps it closed until the unit has been
plugged in again.

Supported models: Loupedeck CT, Loupedeck Live, Loupedeck Live S, Razer Stream
Controller, Razer Stream Controller X, the older Loupedeck+, every Elgato Stream
Deck (Original/MK.2, Mini, XL, +, + XL, Neo, Studio, Pedal, modules) and the
Corsair Galleon 100 SD's built-in deck. Stream Decks go through the
[@elgato-stream-deck](https://github.com/Julusian/node-elgato-stream-deck)
library over HID; their layouts come from it (`tools/gen-sd-models.mjs` →
`app/sd-models.js`). Don't run the separate galleon-deck service at the same
time, or both will fight over the Galleon's screens. (12 or 15 keys, with whichever knobs,
round buttons, dial and square buttons the model has).

The **Loupedeck+** has no screens or LEDs; it's a USB MIDI device, read
directly from ALSA (`/dev/snd/midiC*D0`). Loupedeck never published its MIDI
map, so the one in `app/controls.js` comes from darktable's Loupedeck
shortcuts; anything it sends that isn't mapped is reported in the log.

**Virtual devices** ("+ Virtual" next to the device tabs) are on-screen copies
of any of those models in their own windows, for testing without hardware:
click keys and buttons; click a knob or the dial to press it, drag it left or
right to turn it (scrolling works too). "Virtual button grid…" makes a
keys-only device of any size up to 100 × 100, asking for the size first.
They behave like real units (own profile, pages, triggers, LEDs). Closing the
window disconnects one; right-click its tab to reopen or forget it. The Razer has the 12 touch keys, 6 knobs and 8 round
buttons, without the CT's dial and square buttons.
Node.js, built on the open-source [`loupedeck`](https://github.com/foxxyz/loupedeck)
library, which talks to the device over its USB serial port using a
websocket-style framing.

## Versioning

Semantic versioning, against a public interface that is **the mod interface**:
what `app/mods/README.md` describes — `mod.json`, the registries a mod calls
(`registerApps`, `registerButtonApps`, `registerDialApps`, `registerGame`,
`registerDeck`, `registerSdDeck`, `registerTheme`, `registerBootTheme`,
`registerFeature`) and the module interface in `app/modules/index.js`
(`settingsPanel`, `callable`, `valueOf`, `triggerCatalogue` and the rest).

A mod written against a given major version keeps working across every minor
and patch release of it. Nothing else is promised: the editor's layout, the
profile and settings files, and which features exist are all free to change
between minor versions, and do.

## Mods

Everything optional is a directory under `app/mods`: a game, an app, a deck.
Each has a `mod.json` saying what it is and an `index.js` that registers it.
The loader (`app/mods/index.js`) finds them at start-up, drops the ones
switched off or whose requirements aren't met, and imports the rest,
requirements first. **Settings → Mods** lists them with a switch each.

A mod registers itself through the same registries everything else uses
(`registerApps`, `registerButtonApps`, `registerDialApps`, `registerGame`), so
nothing downstream can tell a mod from a built-in. An app that isn't loaded was
never registered, so it appears in no list, no picker and no gallery — which is
what "as though it was never installed" means in practice.

Switching one off leaves the profiles alone. A page that still uses it keeps
its record and draws nothing (`createButtonApp` answers null for a type nobody
registered, and every caller already handled that), so switching it back on
brings the layout back exactly as it was. Loading happens once at start-up, so
a change in Settings takes effect on the next run and says so.

```
app/mods/
  games/elite/        the game, its state, boot animation and bindings
  games/eve/          plus _apps-base.js: what its apps share
  apps/memory/        mod.json + index.js
  apps/elite-market/  requires games/elite
  apps/bars/  apps/program/  apps/keyboard/  apps/clock/ …
  apps/_shared/       what several apps share (the leading _ is not a mod)
  decks/ct/           the shape of one model
  decks/live/  decks/lives/  decks/rsc/  decks/rscx/  decks/plus/
  decks/sd-galleon-k100/  decks/sd-xl/  decks/sd-plus/ …  one per Stream Deck
```

A **deck mod** is the descriptor only — the keys, knobs, screens and strips of
one model. The driver that talks to the hardware stays in `src/`, where the
standalone tools can still reach it. Switching a deck off takes its model out
of the Decks gallery, out of the virtual-device menu, and out of detection:
an attached unit of that model is left alone rather than adopted. A profile
written for it reads as an empty deck, never as another model's shape.

Every Stream Deck is a deck mod too, the Galleon's built-in one included
(`decks/sd-galleon-k100`). The shape of those still comes from the
`@elgato-stream-deck` library rather than from the directory — the mod decides
whether this app offers the model at all, not what it looks like.

The editor is a sandboxed renderer and can't read the mods directory, so the
main process sends it the decks it loaded (`decks:list`) before the first
device is drawn.

`mod.json` takes `id`, `name`, `kind` (`game`, `micro-app`, `button-app`,
`dial-app`, `deck`), `owner` (`core`, `none` for the desktop, or a game's id),
`description`, and `requires` — other mods that must be there and on, which is
how a game's apps go away with the game.

A mod's registered id is not its directory name: `mods/apps/memory` still
registers `sys-mem`, so profiles written before any of this keep working.

## Setup

1. Allow your user to open the device (once), then replug it:

   ```bash
   sudo cp 70-loupedeck.rules /etc/udev/rules.d/ && sudo udevadm control --reload-rules && sudo udevadm trigger
   ```

2. `npm install`
3. Install the Python binding the **Keyboard** action needs, so its helper
   (`app/keyboard.py`) can open `/dev/uinput`:

   ```bash
   sudo dnf install python3-evdev     # Fedora
   sudo apt install python3-evdev     # Debian/Ubuntu/Mint
   ```

   Without it the helper dies on import with `ModuleNotFoundError: No module
   named 'evdev'` and every key combo silently does nothing, while the rest of
   the app carries on as normal. `/dev/uinput` itself needs no rule of its own:
   logind already hands the logged-in user an ACL on it.
4. Quit the official Loupedeck software if it's running; only one program can hold the port.

## Desktop app

```bash
npm start        # or: npm run app
```

(Also in the Cinnamon menu as "Loupedeck CT".) The window shows the CT layout;
controls light up as you use them on the device, and pressing one opens its
settings (untick "Select control when pressed" to stop that).

For each control you can:

- **States**: add alternate looks. Touch keys and the big dial get text, colors and
  an image; knobs get a label on the side strip next to them; round buttons get an
  LED color. "● live" marks the state currently on the device.
- **Pages**: tabs above the device picture. Each page has its own 12 touch
  keys; knobs, the dial and the buttons are shared by all pages. Double-click a
  tab to rename it; "Duplicate" copies the current page.
- **Apps** (header button): microapps for the screens that aren't keys: the
  side strips of Loupedeck-style devices (replacing the knob labels there) or a
  Stream Deck's own screen (the Galleon's). They follow the game; tap the screen
  on the device to flip through views. Click a screen in the picture for its
  details: the game's app there, and the app on the page showing (the game's,
  none, or its own, switched with the page). **Market**: trade ideas from the station
  you're docked at (the best discounted goods here and where within 40 ly pays
  most for them, profit per ton), and where to sell each commodity you carry
  (here vs the best nearby, with pad size and demand). Data from the game's
  Cargo.json / Market.json and [Ardent Insight](https://ardent-insight.com)
  (EDDN market data). Inara's API only takes commander data in, so it isn't
  used for prices. **Bars** (`app/bar-app.js`): up to three gauges on a strip,
  one per knob slot, each reading a named value between a lower and an upper
  limit you set, filling **vertically or horizontally** as you choose, with its
  own short name if the value's own is too long for a 60px strip. Tapping the
  strip switches between the knobs and the bars: in knob mode the app hands the
  strip back and the knob labels are drawn as usual, so nothing is lost by
  leaving it there. Bars are kept per game, like the apps themselves, so a strip
  can carry fuel and hull for Elite and volume and CPU on the desktop without
  one overwriting the other.
  The values come from `app/values.js` (the desktop's own: volume, CPU, memory,
  swap, GPU, VRAM, disk, temperatures, GPU power, network, load — always there,
  whatever is running) and from the game modules (Elite's fuel, hull, cargo,
  shields and the rest). They're the same values the **If value** action reads.
  Volume is read through `wpctl`, falling back to `pactl` (`app/volume.js`).
  Note that Elite reports **shields** only as up or down, never a strength, so
  a shields bar reads full or empty and never part way.
  Core apps go in `app/microapps.js`, game apps in
  `app/modules/<game>/apps.js`.
  More apps (all fed by `app/modules/elite/game-state.js`, which follows the journal like
  EDDI's monitors): **Auto** (switches by situation: wanted → Crime, docked →
  Market, route → Route, SRV/on foot → Exploration, missions → Missions,
  else Ship), **Route** (next jumps, fuel stars), **Exploration** (scan
  progress, valuable bodies with estimated values, bio signals and samples),
  **Missions** (destinations, countdowns, ★ when you're there), **Materials**
  (below the targets you set), **Ship** (hull, fuel, cargo, rebuy),
  **Fleet carrier** (jump countdown, tritium, balance), **Galnet** (news),
  **Crime** (legal status, fines/bounties, nearest Interstellar Factors).
  **Alerts**: pick a screen and game events flash on it (interdiction, fuel
  low, shields down, mission complete, valuable scans, docking pad…).
  **Data sharing** (EDDN, EDSM, Inara) is off until switched on there.
- **Dial apps** (the CT's round screen under the dial): click the dial in the
  picture and pick what its screen shows, per game. **Clock** is an analogue
  face with the date, and an optional second hand. **Wedges** splits the dial
  into one, two, three or four buttons with divider lines, each with its own
  label, colour and actions — they start at the top and go clockwise, the first
  centred on twelve o'clock. Each wedge is a button in its own right: a **tap**
  runs when you lift your finger, and **holding** one past the threshold (set
  for the app, 0.6 s by default) runs its Hold actions instead, with the ring
  filling on the dial while you hold. The wedges do *all* the pressing: the dial
  can't be pressed in without touching its face, so with wedges up its own
  Press / Release / Hold would fire as well and race them. Turning the dial is
  still its own, and the editor hides what no longer applies — with any dial app
  the state's text, colours and image go (the app draws the screen), and with
  wedges only Turn right and Turn left are left under Actions.
  Elite adds **Shields & hull**: shields and hull as concentric rings (blue when
  shields are up, red when they're down; the hull ring turns amber then red as
  it goes), with fuel and cargo under them. With no app the dial shows its own
  states as before, and turning or pressing it still runs its actions. Core apps
  go in `app/dial-apps.js`, a game's in `modules/<game>/dial-apps.js`.
- **Switch app** action: put a chosen app, the next app, or none on a screen
  of this or another device (e.g. a key that cycles the Galleon screen).
- **If value…** action: compare fuel %, hull %, cargo, jumps left, credits,
  missions, system, station or legal state, and run nested actions.
- More bindable lamps (Game data): wanted/fined, cargo hold full, stolen or
  mission cargo aboard, mission destination here, mission expiring.
- **Screen alignment** (decks with a screen above the keys, like the Galleon):
  click the screen in the picture → "Calibrate on the device…". The screen
  shows two lines and the outer key columns show a line down their middle;
  turn the first dial to move the left line and the second dial for the right
  one until they continue the key lines, then press a dial or any key to save.
  The editor picture then sizes and places the screen to match.
- **Boot animation** (header: "Boot animation", "▶ Boot"): plays when a device
  connects and whenever you board your ship, deploy the SRV, launch a fighter or
  step out on foot, with a log for that vehicle (ship systems, SRV drive train,
  suit seals…) and names from the journal (ship and ident, SRV type, suit).
  Each mode has its own sequence (`app/boot-modes.js`): the SRV sweeps a radar
  over a terrain grid in amber and its keys are uncovered by a scan line moving
  left to right; on foot a visor iris opens on a hex grid in suit blue, vitals
  fill up and the keys open from the centre outwards; the fighter starts as
  static, acquires a signal and the rolling picture locks in while the keys
  resolve out of the noise. The ship (and connecting a device) uses the
  cockpit boot below.
  On a deck with its own screen (the Galleon) the screen powers on like a CRT,
  types the boot log, an Elite-style emblem glitches in and "WELCOME, CMDR …"
  types out while the keys decrypt from ciphertext. On the Loupedeck/Razer touch
  screens, whose dividers would cut through a full-screen picture, each key
  boots as its own tile and reports in, the side strips fill like power bars and
  then read "WELCOME / CMDR …", and the CT's dial shows the emblem. Adapted from
  galleon-deck's boot animation, in Elite HUD orange. Any press or turn skips it.
- **Game state** (per control): bind a key, knob, dial or round button to a
  game state, e.g. Gear. Its states become the game's (Up / Down), the label
  defaults to "Gear", the clear state is dark and the set state lit in the
  state's color (round buttons light their LED), a press sends the game's
  toggle, and the state follows Status.json live and at startup. 53 states:
  gear, lights, cargo scoop, hardpoints, flight assist, silent running, HUD
  mode, supercruise, shields, mass lock, FSD, fuel, heat, danger, SRV
  handbrake/drive assist/turret, on-foot oxygen/health… plus every other flag.
- **Parent pages**: a page can name a parent ("+ Child page", or the Parent
  page picker). Keys the page doesn't set show its parent's key, shadowed in
  the editor, through any number of levels; pages with no parent fall back to
  a hidden page of blank keys. "Customize on this page" gives a page its own
  copy of a key; "Revert to parent's key" drops it again. Deleting a page
  hands its children to its own parent.
- **Auto pages**: under the tabs, "Edit…" picks the Elite situations that
  show the current page (ship docked / landed / supercruise / normal space,
  SRV, fighter, taxi, on foot in a station or on a planet, galaxy/system map,
  FSS, DSS, station services, main menu). The app watches the game's
  `Status.json` and switches page when your situation changes; the most
  specific match wins. Untick "Auto pages" in the header to turn it off.
- **Button apps** (top of the Apps view): apps made of buttons. Drag one onto
  the device picture and it takes the block of buttons starting where you drop
  it, on the page showing (as big as fits, up to its maximum). **Keyboard**
  needs at least 8 × 3 buttons: it types into the app in focus, with letters
  (QWERTY rows when 10 or more wide), then numbers and symbols in layers, and
  Shift, the layer key, Space, Backspace and Enter on the bottom row. Drag
  any of its keys to move it; select one of its keys to resize or remove it. Games add their own: **Power distribution**
  (Elite, 4 columns × 1 to 4 rows) shows the SYS / ENG / WEP pips from
  Status.json as bars (taller blocks give taller bars); pressing a column
  diverts power there and RST balances it. The list shows the keyboard plus
  the apps of the page's game. **Display apps** draw one picture across their
  whole block (each key shows its slice) and update as the game changes:
  Elite has **Power triangle** (SYS / ENG / WEP as a triangle with the dot
  where the pips put it, shields as a ring), **Route map** (jumps ahead,
  star classes, scoopable stars ringed green, destination), **Fuel tank**
  (main tank, reservoir, low fuel, scooping), **Status lights** (gear,
  hardpoints, scoop, lights, silent running, FA off, mass lock, FSD charge
  and cooldown, overheating, danger, interdiction) and **Hull & shields**.
  Each drops at a sensible size and can be resized. **Desktop** pages get
  1×1 stat apps for this computer (`app/stat-apps.js`, sampled every 2 s by
  `app/system-stats.js`): **CPU** (load, temperature), **GPU** (load,
  temperature, power; NVIDIA via nvidia-smi or AMD via sysfs), **VRAM**,
  **Memory** (RAM), **Swap**, **Disk** (root, space free), **Network** (down/up),
  **Temperatures** (CPU, plus a liquid cooler's coolant if it reports one)
  and **Load & uptime**; the arcs turn amber at 70% and red at 90%.
  **Program** (any page) starts a program when you tap it, asks it to close on
  the next tap, and kills it when you hold the key; the key shows whether the
  program is really running, so one that exits on its own (or was started
  elsewhere) still reads true. Set the command, and optionally what to match it
  by, under Settings when its key is selected. Matching follows the same rule as
  the game detection: the text has to be in the program's own name or its first
  argument, so a shell or editor that merely mentions it doesn't count, and
  stopping goes by process id looked up as you press rather than by pattern.
  The key wears **the program's own icon**, the one the desktop's menus use:
  the `.desktop` entry that starts the same program is looked up, and its
  `Icon=` resolved through the icon themes (`app/app-icon.js`), `flatpak run
  <app id>` and wrappers like `sudo` included. The icon dims while the program
  isn't running, next to the lit border and bar. **Icon** under Settings takes
  a file or an icon name instead, or `none` to go back to the plain label; a
  label you set by hand sits under the icon rather than replacing it. A program
  with no icon the renderer can draw just shows its label as before.
  Any button app can run actions when pressed: select one of its keys and
  use **When pressed**. The stat apps come set up to open the matching tool
  (CPU, Memory and Load: System Monitor's processes; GPU and VRAM:
  nvidia-settings; Disk: Disk Usage Analyzer; Network and Temperatures:
  System Monitor's resources), which you can change or remove. On a phone or tablet,
  display apps go on the **screen space** instead (no buttons needed): drop
  one on any cells and it's drawn there seamlessly, buttons it lands on
  turning into its screen space on that page (they keep their keys, hidden); drag
  it to move it, select it to resize or remove it. (It uses spare keys of the
  device's grid behind the scenes, so a big one may need a bigger Grid size.) Other button apps (the
  keyboard, say) dropped on screen space make the cells they land on buttons,
  on that page only; a button cell they cover keeps its key, hidden, so the
  other buttons don't move. The device gets more keys by itself if it needs them.
  A page can also start from **All buttons (no screen space)**, picked as its
  Parent page: every cell is a button there, whatever the buttons set-up says,
  and its child pages are laid out the same way (apps can still take cells). Code: `app/button-apps.js`, and each game's
  `modules/<game>/button-apps.js`.
- **Brightness** action: brighter or dimmer by a step, or set to a level, on this device, another one, or all of them. The Galleon keyboard's backlight can be picked too when **Settings → Galleon keyboard backlight** is on. (It was left out for a while because the device's response times suffered while it was in use; switch it off there if that happens.)
- **Game triggers** (header button): "when this happens in Elite → run
  actions". Triggers cover every Status.json flag turning on/off (52), the
  GUI screen opened, legal state, fire group and pip changes, the auto-page
  situations, and every Player Journal event (255, per
  doc.elitedangereuse.fr), with an optional "field = value" filter for
  journal events (e.g. Docked where StationType = FleetCarrier). A live feed
  shows recent game events; click one to make a trigger from it. At startup
  the game's current status only syncs pages and key states, never keys.
- **Look** per state: text with a symbol palette, font, bold, outline, text
  position, background with optional fade, border and rounded corners, an
  indicator strip (e.g. a lit bar when a toggle is on), and an image with size
  and opacity.
- **Hold** (long press): held past its threshold, a control runs its **Hold**
  actions *instead of* the Release ones, so a tap and a long press can do
  different things — a key that starts a program on a tap, stops it gently on
  the next tap, and kills it when held. The threshold is set per state next to
  the Hold actions (0.6 s by default); Press still runs either way, as soon as
  the control goes down, so put what a tap should do on Release.
  **"also run Release"** (next to the threshold) keeps the Release actions as
  well, instead of replacing them. A charge action needs this: Press sends
  "Key down" and Release sends "Key up", so a hold that swallowed the release
  would leave the game key stuck down. With it ticked you can buzz when the
  charge completes (Hold → *Vibrate*, an `ascend` or `rise/fall` pattern) and
  still let the key go — Elite's discovery scan, for instance. The editor warns
  if a state is set up the stuck way.
  While a control is held, its screen shows a **ring filling clockwise from the
  top**, closing just as the hold fires, in the colours of the game showing. It
  needs a screen, so touch keys and the CT's dial have it and the round and
  square buttons don't; untick "ring" next to the threshold to turn it off.
- **Actions** per state and per trigger (press, release, hold, turn right, turn left):
  - *Send keys*: a combo such as `ctrl+shift+g` (or click Record and press it).
    Sent through a virtual uinput keyboard, so games under Proton see real key
    presses. "Tap" presses and releases; "Key down"/"Key up" let you hold a key
    for as long as the control is held.
  - *Elite Dangerous*: pick any game action (grouped by Ship, SRV, On foot,
    Camera…) and the app sends whatever key Elite has bound to it. Bindings are
    read from your saved controls in the game's Proton prefix
    (`Options/Bindings`), falling back to the built-in "KeyboardMouseOnly"
    preset until you've saved custom controls, and re-read whenever they change.
    Actions bound only to a joystick or mouse show "(no key)" and can't be sent.
    Game toggles (landing gear, lights, cargo scoop…) are marked ⇄; picking one
    on a single-state control gives it two states (e.g. GEAR UP / GEAR DOWN)
    that send the key and flip to each other.
  - *Switch page*: next, previous or a named page, on this device or another
    one (e.g. a game trigger on the CT can switch the Razer's page).
  - *Change state*: next, previous or a specific state, on this or another control.
  - *Run command*: any shell command.
  - *Wait*: pause for a number of seconds.
  - *Vibrate*: buzz the deck, with a pattern (short, rumble, rise/fall…). Only
    the Loupedeck-protocol decks (CT, Live, Live S, the Razers) have a motor;
    phones and tablets buzz through the browser and Stream Decks ignore it. On
    a game trigger it works as a stick shaker: a buzz when the game says
    something is wrong.
  - *If game state…*: run nested actions only when a game state (gear, mass
    lock, cargo scoop…) is a given value, e.g. "If Mass lock is Locked → Stop".
  - *Stop*: skip every action after it.

Settings save automatically to `~/.config/loupedeck-app/profile.json`.
Only one program can use the device at a time, so close the app before running
the scripts below.

## Panel icon and running it as a service

The window is only for editing: the devices are driven by the app itself, so
closing the window doesn't stop anything. **Closing it hides the app in the
panel** instead, behind an icon with a menu:

- **Show window** (first item) brings the editor back.
- Each device, with whether it's connected; clicking one opens the editor on
  that device's tab.
- Which game is active.
- **Quit Loupedeck** (Ctrl+Q), which is the only thing that really stops it.

On Linux the icon is an AppIndicator, and those report no plain click — the
menu is the whole interaction, which is why "Show window" is in it.

To have it **start with your desktop session**:

```bash
npm run service          # install and start it
npm run service:remove   # take it off again
```

That writes a systemd user service (`~/.config/systemd/user/loupedeck-app.service`,
from `tools/loupedeck-app.service.in`), an autostart entry that starts it with
your session (`~/.config/autostart/`), a launcher entry under **Loupedeck**
with its own icon, and the icons themselves into `~/.local/share/icons`. It
needs no root: everything is per-user. The service starts the app with its
window closed (`--hidden`), so logging in just puts the icon in the panel and
the decks come up by themselves.

**Why an autostart entry and not `systemctl --user enable`**: the app needs an
X display, and neither systemd target you'd enable it against is dependable.
With lingering on, `default.target` is reached at boot, long before a session
exists, so the app would start with no display and fail; and Cinnamon never
activates `graphical-session.target` at all, so a unit enabled against that
one simply never starts. The autostart entry runs inside the session, hands
systemd the display (`import-environment DISPLAY XAUTHORITY`) and then starts
the unit — so the unit itself has no `[Install]` section on purpose.

```bash
systemctl --user status loupedeck-app     # is it running?
systemctl --user restart loupedeck-app    # after changing the code
journalctl --user -u loupedeck-app -f     # its log
```

Note that the journal only carries systemd's own lines: the app's console
output doesn't reach it. To see what it did on the way up or down, set
`LOUPEDECK_TRACE=/path/to/log` (an `Environment=` line in the unit, or a drop-in
under `loupedeck-app.service.d/`) and it writes a timestamped trace there.

**Stopping it** goes through `ExecStop`, which launches a second copy with
`--quit` and waits for the running one to go. That matters: a signal can't stop
it cleanly. Chromium takes SIGTERM before the app ever sees it, and although
that does fire the app's `before-quit`, it ignores the `preventDefault` and
destroys the process about a second later, part-way through closing the decks —
SIGTRAP, a core dump, and serial sessions left open, on every stop and every
logout. Asking for a real quit closes the decks first and exits 0.

Only one copy can run at a time (it takes a lock and owns the devices), so
starting it from the menu while the service has it just brings the running
copy's window up. The other way round, the service won't start while a copy
you started by hand is running: quit that one first, then
`systemctl --user restart loupedeck-app`.

This **supersedes the separate galleon-deck service**: it drives the Galleon's
deck itself, and only one program can. The unit says
`Conflicts=galleon-deck.service`, so starting this one stops that one (and the
other way round). Take the old one out of your session with
`systemctl --user disable --now galleon-deck.service`.

Icons are generated (`npm run icons` → `tools/gen-icons.mjs` → `app/icons/`):
`tray.png` for the panel, `app-<size>.png` for the window and the launcher.

## Settings

The **Settings** button lists features you can switch on or off, each taking
effect straight away (kept in `settings.json` under `features`; all on unless
switched off): phones and tablets, tilt to switch, and the Galleon keyboard
backlight in the Brightness action.

## Phones and tablets

Switched on or off under **Settings** ("Phones and tablets"). Off means no web
server, no pairing, and paired devices are kept in `devices.json` but not
shown; switching it back on brings them back.

"+ Virtual → Phone or tablet…" shows a QR code: scan it with an iPhone,
iPad or Android device on the same network (or open the address it shows and
type the code) and the device becomes a grid of buttons, with its own tab,
profile and pages like any other device. The app's web server listens on port
7483 (`app/web/`). It only talks to paired devices: the pairing code works
once, for 10 minutes, and each paired device gets its own key (only a hash
of it is stored). The page reports its screen size and pixel density; the
grid starts at 4 columns on a phone (6 or 8 on a tablet) with as many rows as
fit, and "Grid size…" on the device tab's right-click menu changes it. "Button size…" there does the same with a slider: pick how big the buttons
should be, and the grid becomes as many as fit at that size. Button apps
on the plain grid keep their row and column (pulled back in if they would run
off the smaller grid); pages on a buttons set-up keep their own cells. Keys
are drawn at the screen's real resolution.

Each of the **four ways up** (portrait, portrait upside down, landscape,
landscape the other way) has its **own profile** (pages, keys, button apps):
turning the device tells the app, which switches to that way's profile (the
first time, a copy of the one before), since the buttons and dead areas sit
in different places. The editor shows which one you're editing next to the
page tabs. Button set-ups are per way up too; turned round 180°, a set-up
not done for that way is reused turned round (same physical cells, so dead
areas stay avoided). (A "tilted to switch" mode, where lifting the bottom edge calls up the
upside-down pages with the picture kept readable, is picked per device with
"Upside down means…" on its right-click menu, when **Settings → Tilt to switch**
(nested under Phones and tablets, and only on with it) is on. iPadOS reports it unreliably.) Without a set-up, the keys are laid out the other way (4×9 in
portrait becomes 9×4 in landscape). **Set up buttons** (at the bottom of its screen,
or right-click its tab in the app): the screen shows the cell grid; tap the
cells you want as buttons (they number themselves in order) and Save.
Everything else is **screen space**, like the CT's touch screen: the biggest
block of it shows an app (pick one for "Screen space" under Apps; tap it to
flip views) and the other cells get filler panels. A dead part of the touch
screen can't be tapped, so it simply stays screen space. Set-ups are kept
per orientation and screen size, so do each way round, the way you'll use
it (Home Screen or full screen). Save, Reset and Cancel sit at the top and
the bottom. Without a set-up, keys fill the screen.

Full screen: iPhone Safari doesn't let pages go full screen, so after pairing
tap Share → Add to Home Screen and open it from the icon (it opens without
the browser bars, still paired). iPad and Android browsers get a "Full
screen" button too. The page keeps the screen awake while it's showing.
The page suggests (once) the two settings that make an iPad or iPhone work
best as a deck: run it as a full-screen app from the Home Screen, and set
Settings → Display & Brightness → Auto-Lock to Never.

## Games (modules)

Each game's integration is a module in `app/modules/<game>/` that the "Games"
button switches on or off; a module that's off contributes no lamps,
triggers, apps or actions. `app/modules/index.js` starts the enabled ones and
spots which game is running (from the process list, Proton included).

**Pages belong to a game**: Desktop (no game), Elite Dangerous or EVE Online. The
picker at the top chooses which game's pages the devices show; **Auto**
follows the running game and falls back to Desktop. Each device goes back to
the page it last showed for that game, and a game with no pages yet gets a
first page. "Next page" actions and auto pages stay within the game. Profiles from before modules have all their pages tagged Elite.

**The pages are a tree** down the left of the device picture, grouped by game
and nested by parent. Click one to show it and open its panel; right-click a
page for New page, Add child page, Duplicate, Rename, Show this page when… and
Delete; right-click a game's heading to add a page to it or fold it away
(folds are remembered). A game that's switched on but has no pages offers to
make its first.

**App groups** are a heading for an ordinary application, with no mod behind
it: a name and a colour, so the pages you made for one program stay together
and are drawn in their own colour. Right-click in the page list to make one.
Deleting a group leaves its pages; they go back to Desktop.

A page's panel sets what it inherits and, on a game's pages, which of that
game's situations bring it up. "Auto pages" in the Device menu turns the
automatic switching off.

**Colours follow the game** (`app/themes.js`): screen apps, alerts, button
apps and the boot animation use Elite's HUD orange on Elite pages, EVE's blue
on EVE pages, and on Desktop a colour you pick at the top of the Games view.

**Boot animations follow the game**: Elite's cockpit (HUD orange, one
sequence per vehicle), EVE's capsule coming online (white and blue, hexagon
emblem, "Welcome, capsuleer"), and a plain teal device start-up for Desktop.
Switching games plays the new game's boot.

**Apps follow the game** too: each game remembers which app each screen
shows, and the Apps view only offers that game's apps (plus Clock). Apps
chosen before modules became Elite's. Elite's data sharing settings (EDDN,
EDSM, Inara) are in the Games view. The engine is `app/boot.js`; each
module's `boot.js` supplies its theme and boot log.

**Elite Dangerous** (`app/modules/elite/`): everything below that mentions
Elite: Status.json and journal, keybinds, lamps, triggers, apps, alerts,
boot animations, EDDN/EDSM/Inara.

**EVE Online** (`app/modules/eve/`):

- From the game's logs (`Documents/EVE/logs`, found under the Steam Proton
  prefix, `~/Games/eve-online` or `~/.wine`, or set the folder in Games):
  the system you're in (Local chat), combat hits in and out, mining yields
  and notifications. No setup.
- From [ESI](https://esi.evetech.net) without logging in: system security,
  constellation and region, Jita 4-4 prices, server status.
- With "Log in with EVE" (EVE SSO): docked or in space, ship, wallet and
  skill queue. One-time setup: at developers.eveonline.com create an
  application with "Authentication & API Access", callback URL
  `http://localhost:7482/callback` and the location, ship, wallet and skill
  queue scopes, then paste its Client ID in Games. An app registered with
  another callback address works too: set it in Games, and after logging in
  paste the address the browser landed on. A client secret, if the app has
  one, is sent with token requests. Tokens and the secret stay in
  `settings.json`.
- **Several characters**: each character (from the logs, or logged in) has
  its own state. The devices follow one: picked in Games, or with Auto the
  last one that jumped, fought or mined, so switching clients switches the
  deck. Triggers only come from the followed character; "Switched character"
  is a trigger of its own. Log in each character you want ship, wallet and
  skills for; the Pilot app flips between them.
- Situations for auto pages (in combat, docked, in space, high-sec, low-sec,
  null-sec, wormhole), game triggers (new system, security class, combat
  start/end, hits, mining, notifications, dock/undock, ship change), lamps
  for game state, "If value" values (security, system, region, DPS in/out,
  mined, wallet, ship) and apps: Auto, System, Combat, Mining, Jita prices,
  Pilot, Server. Use plain "Send keys" actions for EVE, one key press per
  press: EVE's rules forbid automating or multiplying input, so keep Wait
  sequences and multi-key macros for other games.

## Scripts

- `npm run camera`: a small window with the webcam's live picture and a
  Capture button (or Space); each frame is saved to
  `~/.cache/loupedeck-camera/` (and `latest.jpg`), for checking what the
  devices show.

- `npm run events` prints every button, knob and touch event.
- `npm run demo` runs the interactive demo (a Loupedeck CT plugged in, and the
  app closed):
  - the 12 touch keys show labels; tapping one toggles its color and buzzes
  - round buttons 0–7 cycle their LED color
  - top-left knob changes screen brightness
  - the big center dial changes a hue shown on the dial's own round screen
  - other knobs show their name on the side strips

## Using it in your own code

```js
import { openCT } from './src/device.js'

const ct = await openCT()
ct.on('down', ({ id }) => console.log('pressed', id))
ct.on('rotate', ({ id, delta }) => console.log(id, delta))
await ct.setButtonColor({ id: 0, color: 'orange' })
await ct.drawKey(0, (ctx, w, h) => { ctx.fillStyle = 'red'; ctx.fillRect(0, 0, w, h) })
```

Button ids: `0`–`7` (round buttons), `home`, `undo`, `keyboard`, `enter`, `save`,
`fnL`, `fnR`, `a`–`e`. Knob ids: `knobTL`, `knobCL`, `knobBL`, `knobTR`, `knobCR`,
`knobBR`, `knobCT` (big dial). Screens: `center` 360×270 (12 keys of 90×90),
`left`/`right` 60×270, `knob` 240×240.

## Device quirks handled in `src/device.js`

- The library only recognizes the CT as product ID `0x0003`; this unit is
  `0x0007`, so we construct the CT class ourselves.
- If a previous run was killed mid-image, the device keeps waiting for the
  rest of that frame and ignores the next handshake. `openCT()` pads out the
  unfinished frame and retries, so no replug is needed.

## Profile files

"Load profile…" and "Save profile…" in the header, or drag a `.json` profile
onto the window. Saved profiles record which device they're for and load into
that device; others load into the device on screen. The profile being replaced
is backed up next to it first (`profile.json.bak-<time>`).

## Presets

- `node presets/rsc-master-warning.mjs > ~/.config/loupedeck-app/profile-rsc.json`
  (with the app closed) gives the Razer Stream Controller a "Master Warning"
  page: 12 keys that stay dark until a warning is on (heat, low fuel, threat,
  interdiction, flight assist off, mass lock, FSD charging/cooldown, gear down,
  weapons deployed, scoop open, silent running), plus round-button lamps
  (docked, landed, lights, night vision, fuel scooping, shields down, low
  oxygen, low health). Display only: nothing on it sends keys.

## License

ISC (see `LICENSE`). Third-party components and notices are in
`THIRD_PARTY_NOTICES.md` and in the app under **Licenses & notices** at the
bottom of the window; full license texts are in `licenses/`. After changing
dependencies, run `npm run notices` to regenerate them (`tools/gen-notices.mjs`).
