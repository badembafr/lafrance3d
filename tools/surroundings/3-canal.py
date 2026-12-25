# Fills the holes in the relief and locates the canal, which does not return the laser.

import cv2
import numpy as np
from common import *

r = dict(np.load(TMP + "r.npz"))
d = np.load(TMP + "pts.npz")
ground, inten, bat, veg, water, bridge, nb = [r[k] for k in ("ground", "inten", "bat", "veg", "water", "bridge", "nb")]


def fill(a, it=9):
    """Fills holes with wider and wider averages."""
    m = ~np.isnan(a)
    v = np.where(m, a, 0).astype(np.float32)
    w = m.astype(np.float32)
    out = np.where(m, a, np.nan).astype(np.float32)
    for k in range(1, it):
        s = 2**k + 1
        bv = cv2.blur(v, (s, s))
        bw = cv2.blur(w, (s, s))
        t = np.isnan(out) & (bw > 1e-3)
        out[t] = (bv / np.maximum(bw, 1e-6))[t]
        if not np.isnan(out).any():
            break
    return out


empty = np.isnan(ground) & np.isnan(bat) & np.isnan(veg) & np.isnan(bridge)
empty = cv2.morphologyEx(empty.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
n, lab, st, ce = cv2.connectedComponentsWithStats(empty)
thick = [
    (i, int(st[i, 4] * 0.25), [round(float(ce[i][0] * P + X0)), round(float(ce[i][1] * P + Z0))])
    for i in range(1, n)
    if st[i, 4] * 0.25 > 250
]
print(sorted(thick, key=lambda q: -q[1])[:25])
np.save(TMP + "empties.npy", lab)
s2 = fill(ground)
np.save(TMP + "solplein.npy", s2)
print("ground", s2.min(), s2.max(), np.isnan(s2).sum())
