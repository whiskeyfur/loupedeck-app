#!/usr/bin/env python3
"""Virtual keyboard for loupedeck-app.

Creates a uinput keyboard (games under Proton see it as a real one) and reads
one JSON command per line on stdin:
  {"mode": "tap" | "down" | "up", "keys": ["KEY_LEFTCTRL", "KEY_G"], "hold": 60}
"tap" presses the keys in order, holds them for `hold` ms, releases in reverse.
Replies "ok" or "error <reason>" per line on stdout.
"""
import json
import sys
import time

from evdev import UInput, ecodes as e

# Keyboard-range codes only, so X treats the device as a normal keyboard
CODES = sorted({v for k, v in e.ecodes.items() if k.startswith('KEY_') and isinstance(v, int) and 0 < v < 248})


def main():
    ui = UInput({e.EV_KEY: CODES}, name='loupedeck-app virtual keyboard')
    print('ready', flush=True)
    for line in sys.stdin:
        try:
            msg = json.loads(line)
            codes = []
            for name in msg['keys']:
                code = e.ecodes.get(name)
                if not isinstance(code, int) or code not in CODES:
                    raise ValueError(f'unknown key {name}')
                codes.append(code)
            mode = msg.get('mode', 'tap')
            if mode in ('tap', 'down'):
                for c in codes:
                    ui.write(e.EV_KEY, c, 1)
                    ui.syn()
                    time.sleep(0.005)
            if mode == 'tap':
                time.sleep(max(0, msg.get('hold', 60)) / 1000)
            if mode in ('tap', 'up'):
                for c in reversed(codes):
                    ui.write(e.EV_KEY, c, 0)
                    ui.syn()
                    time.sleep(0.005)
            print('ok', flush=True)
        except Exception as err:  # report and keep serving
            print(f'error {err}', flush=True)
    ui.close()


if __name__ == '__main__':
    main()
