#!/usr/bin/env python3
"""Set or read a webcam control straight through V4L2 (Chromium's focus
handling isn't reliable): v4l2.py <device> <control> [value]
Controls: focus_auto (0/1), focus_absolute (0-250 on the C920), zoom_absolute."""
import fcntl, os, struct, sys

VIDIOC_G_CTRL, VIDIOC_S_CTRL = 0xC008561B, 0xC008561C
CIDS = {'focus_auto': 0x009a090c, 'focus_absolute': 0x009a090a, 'zoom_absolute': 0x009a090d}

dev, name = sys.argv[1], sys.argv[2]
fd = os.open(dev, os.O_RDWR)
try:
    if len(sys.argv) > 3:
        fcntl.ioctl(fd, VIDIOC_S_CTRL, struct.pack('Ii', CIDS[name], int(sys.argv[3])))
    print(struct.unpack('Ii', fcntl.ioctl(fd, VIDIOC_G_CTRL, struct.pack('Ii', CIDS[name], 0)))[1])
finally:
    os.close(fd)
