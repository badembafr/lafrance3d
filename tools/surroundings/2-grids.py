# 50 cm grids: ground, buildings, vegetation, water, bridges, intensity.
import cv2
import numpy as np
from common import *

d = np.load(TMP + "pts.npz")
x, z, y, c, I, r = [d[k] for k in ("x", "z", "y", "c", "I", "r")]
i = np.clip(((x - X0) / P).astype(int), 0, N - 1)
j = np.clip(((z - Z0) / P).astype(int), 0, N - 1)
k = j * N + i


def avg(m, v):
    s = np.bincount(k[m], weights=v[m].astype(np.float64), minlength=N * N)
    n = np.bincount(k[m], minlength=N * N)
    return np.where(n > 0, s / np.maximum(n, 1), np.nan).reshape(N, N).astype(np.float32), n.reshape(N, N)


def maxi(m, v):
    o = np.full(N * N, -1e9, np.float32)
    np.maximum.at(o, k[m], v[m])
    o[o < -1e8] = np.nan
    return o.reshape(N, N)


ground, _ = avg(c == 2, y)
inten, _ = avg((c == 2) & (r == 1), np.minimum(I, 4000))
bat = maxi(c == 6, y)
_, nb = avg(c == 6, y)
veg = maxi((c == 5) | (c == 4), y)
water, _ = avg(c == 9, y)
bridge, _ = avg(c == 17, y)
np.savez_compressed(TMP + "r.npz", ground=ground, inten=inten, bat=bat, nb=nb, veg=veg, water=water, bridge=bridge)
print("cells of ground, building, water:", *(int((~np.isnan(a)).sum()) for a in (ground, bat, water)))
