# Parked cars, seen as unclassified points sitting on the ground.
import json
import math

import cv2
import numpy as np
from common import *

d = np.load(TMP + "pts.npz")
x, z, y, c = [d[k] for k in ("x", "z", "y", "c")]
ground = np.load(TMP + "solplein.npy")
P = 0.2
N = 5000
i = ((x - X0) / P).astype(int).clip(0, N - 1)
j = ((z - Z0) / P).astype(int).clip(0, N - 1)
g = ground[((z - Z0) / 0.5).astype(int).clip(0, 1999), ((x - X0) / 0.5).astype(int).clip(0, 1999)]
h = y - g
m = (c == 1) & (h > 0.35) & (h < 2.9)
k = j[m] * N + i[m]
n = np.bincount(k, minlength=N * N).reshape(N, N)
hm = np.zeros(N * N, np.float32)
np.maximum.at(hm, k, h[m])
hm = hm.reshape(N, N)
b = (n > 0).astype(np.uint8)
b = cv2.morphologyEx(b, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
b = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
nb, lab, st, ce = cv2.connectedComponentsWithStats(b)
out = []
rej = 0


def pose(pts):
    (cx, cy), (w, l), a = cv2.minAreaRect(pts.astype(np.float32))
    if w > l:
        w, l = l, w
        a += 90
    return cx, cy, w * P + 0.1, l * P + 0.1, math.radians(a + 90)


for q in range(1, nb):
    a = st[q, 4] * P * P
    if a < 3.2 or a > 60:
        continue
    x1, y1, w1, h1 = st[q, :4]
    Y, X = np.nonzero(lab[y1 : y1 + h1, x1 : x1 + w1] == q)
    H = np.percentile(hm[y1 : y1 + h1, x1 : x1 + w1][Y, X], 92)
    pts = np.c_[X + x1, Y + y1]
    cx, cy, w, l, an = pose(pts)
    if 1.35 < w < 2.5 and 3.0 < l < 7.2 and a / (w * l) > 0.62 and 1.05 < H < 2.9:
        out.append((cx, cy, an, l, w, H))
        continue
    # a row of touching cars: split along its length or its width
    if a / (w * l) > 0.6 and H < 2.6:
        if 1.35 < w < 2.5 and l > 7.2:
            k = round(l / 5.1)
            u = (math.cos(an), math.sin(an))
            out += [
                (
                    cx + u[0] * (t - (k - 1) / 2) * l / k / P,
                    cy + u[1] * (t - (k - 1) / 2) * l / k / P,
                    an,
                    min(4.6, l / k - 0.5),
                    min(w, 1.95),
                    H,
                )
                for t in range(k)
            ]
        elif 3.4 < w < 5.6 and l > 3.6:
            k = max(1, round(l / 2.45))
            u = (math.cos(an), math.sin(an))
            out += [
                (
                    cx + u[0] * (t - (k - 1) / 2) * l / k / P,
                    cy + u[1] * (t - (k - 1) / 2) * l / k / P,
                    an + math.pi / 2,
                    min(4.6, w),
                    1.8,
                    H,
                )
                for t in range(k)
            ]
        else:
            rej += 1
    else:
        rej += 1
res = []
for cx, cy, an, l, w, H in out:
    X, Z = cx * P + X0, cy * P + Z0
    if FRAME[0] - 1 < X < FRAME[2] + 1 and FRAME[1] - 1 < Z < FRAME[3] + 1:
        continue
    res.append(
        [
            round(float(X), 1),
            round(float(ground[min(1999, int((Z - Z0) / 0.5)), min(1999, int((X - X0) / 0.5))]), 1),
            round(float(Z), 1),
            round(float(an % math.pi), 2),
            round(float(min(l, 6.6)), 1),
            round(float(H), 1),
        ]
    )
print(len(out), "outside the district", len(res), "rejected", rej)
json.dump(res, open(TMP + "cars.json", "w"))
