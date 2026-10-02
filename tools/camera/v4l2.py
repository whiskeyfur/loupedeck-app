#!/usr/bin/env python3
"""Set, read or describe a webcam control straight through V4L2 (Chromium's
handling of these isn't reliable on Linux):
  v4l2.py <device> <control> [value]   -> prints the value
  v4l2.py <device> <control> range     -> prints "min max step default"
Controls: focus_auto, focus_absolute, zoom_absolute, pan_absolute, tilt_absolute,
exposure_auto (1 manual, 3 auto), exposure_absolute, white_balance_auto,
white_balance_temperature, gain, brightness."""
import fcntl, os, struct, sys

VIDIOC_G_CTRL, VIDIOC_S_CTRL, VIDIOC_QUERYCTRL = 0xC008561B, 0xC008561C, 0xC0445624
CIDS = {'focus_auto': 0x009a090c, 'focus_absolute': 0x009a090a, 'zoom_absolute': 0x009a090d,
        'pan_absolute': 0x009a0908, 'tilt_absolute': 0x009a0909,
        'exposure_auto': 0x009a0901, 'exposure_absolute': 0x009a0902, 'exposure_auto_priority': 0x009a0903,
        'white_balance_auto': 0x0098090c, 'white_balance_temperature': 0x0098091a,
        'gain': 0x00980913, 'brightness': 0x00980900}

dev, name = sys.argv[1], sys.argv[2]
fd = os.open(dev, os.O_RDWR)
if name == 'all':
    # Every control's current value, as JSON (for a capture's settings file)
    import json
    out = {}
    for n, cid in CIDS.items():
        try: out[n] = struct.unpack('Ii', fcntl.ioctl(fd, VIDIOC_G_CTRL, struct.pack('Ii', cid, 0)))[1]
        except OSError: pass
    os.close(fd)
    print(json.dumps(out))
    sys.exit(0)
try:
    if len(sys.argv) > 3 and sys.argv[3] == 'range':
        q = fcntl.ioctl(fd, VIDIOC_QUERYCTRL, struct.pack('II32siiiiI2I', CIDS[name], 0, b'', 0, 0, 0, 0, 0, 0, 0))
        _, _, _, lo, hi, step, default, flags, _, _ = struct.unpack('II32siiiiI2I', q)
        print(lo, hi, step, default)
    else:
        if len(sys.argv) > 3:
            fcntl.ioctl(fd, VIDIOC_S_CTRL, struct.pack('Ii', CIDS[name], int(sys.argv[3])))
        print(struct.unpack('Ii', fcntl.ioctl(fd, VIDIOC_G_CTRL, struct.pack('Ii', CIDS[name], 0)))[1])
finally:
    os.close(fd)
