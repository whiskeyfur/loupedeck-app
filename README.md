# loupedeck-app

Controls the Loupedeck CT (USB `2ec2:0007`, firmware 0.1.2) from Linux.
Node.js, built on the open-source [`loupedeck`](https://github.com/foxxyz/loupedeck)
library, which talks to the device over its USB serial port using a
websocket-style framing.

## Setup

1. Allow your user to open the device (once), then replug it:

   ```bash
   sudo cp 70-loupedeck.rules /etc/udev/rules.d/ && sudo udevadm control --reload-rules && sudo udevadm trigger
   ```

2. `npm install`
3. Quit the official Loupedeck software if it's running; only one program can hold the port.

## Run

- `npm run events` prints every button, knob and touch event.
- `npm start` runs the interactive demo:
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
