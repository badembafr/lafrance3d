# Canal, bridges, trees, precomputed shadows and sky; writes surroundings.json and its two images.
import json
import math

import cv2
import numpy as np
from common import *
from numba import njit, prange

r = np.load(TMP + "r.npz")
bat, veg, bridge, inten = r["bat"], r["veg"], r["bridge"], r["inten"]
ground = np.load(TMP + "solplein.npy")
dsm = np.load(TMP + "dsm.npy")
vid = np.load(TMP + "empties.npy")
Cs = np.load(TMP + "csol2.npy")
Zd = ZONE
vols = json.load(open(TMP + "vol.json"))
zone = FRAME
inZ = lambda x, z, k=0: zone[0] - k < x < zone[2] + k and zone[1] - k < z < zone[3] + k
# --- Water: canal basins outside the zone (no laser return), at the level surveyed inside it on each side of the lock
water = []
mw = np.zeros((N, N), np.uint8)
for i, c in SURVEYS.get("basins", []):
    w = (vid == i).astype(np.uint8)
    w = cv2.morphologyEx(cv2.dilate(w, np.ones((5, 5), np.uint8)), cv2.MORPH_CLOSE, np.ones((41, 41), np.uint8))
    a = [int((zone[0] - X0) / P) + 3, int((zone[1] - Z0) / P) + 3, int((zone[2] - X0) / P) - 3, int((zone[3] - Z0) / P) - 3]
    w[a[1] : a[3], a[0] : a[2]] = 0
    w[:, :1] = 0
    mw |= w
    cs, _ = cv2.findContours(w, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    for c1 in cs:
        if cv2.contourArea(c1) * 0.25 < 150:
            continue
        ap = cv2.approxPolyDP(c1, 2.2, True)[:, 0, :]
        water.append([c, [[round(float(x * P + X0 + 0.25), 1), round(float(z * P + Z0 + 0.25), 1)] for x, z in ap]])
# the road bridge to the north cuts the basin: water runs under it
print("basins", [(e[0], len(e[1])) for e in water])
# --- Bridges
bridges = []
mp = (~np.isnan(bridge)).astype(np.uint8)
mp = cv2.morphologyEx(cv2.morphologyEx(mp, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
n, lab, st, ce = cv2.connectedComponentsWithStats(mp)
for i in range(1, n):
    x, z = ce[i][0] * P + X0, ce[i][1] * P + Z0
    if st[i, 4] * 0.25 < 40 or inZ(x, z, -4):
        continue
    c1 = max(cv2.findContours((lab == i).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
    ap = cv2.approxPolyDP(c1, 2.5, True)[:, 0, :]
    k = (lab == i) & ~np.isnan(bridge)
    Y, X = np.nonzero(k)
    H = bridge[k]
    A = np.c_[X - X.mean(), Y - Y.mean(), np.ones(len(X))]
    p = np.linalg.lstsq(A, H, rcond=None)[0]
    bridges.append(
        [
            [round(float(v), 4) for v in (p[0] / P, p[1] / P, p[2], X.mean() * P + X0 + 0.25, Y.mean() * P + Z0 + 0.25)],
            [[round(float(x * P + X0 + 0.25), 1), round(float(z * P + Z0 + 0.25), 1)] for x, z in ap],
        ]
    )
print("bridges", len(bridges))
# --- Trees
b = ~np.isnan(bat)
chm = np.where(~np.isnan(veg) & ~b, veg - ground, 0)
chm[(lab > 0)] = 0
g = cv2.GaussianBlur(chm.astype(np.float32), (0, 0), 1.6)
mx = cv2.dilate(g, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
pic = (g == mx) & (g > 2.6)
Y, X = np.nonzero(pic)
arb = []
av = json.load(open(Zd + "trees.json"))["trees"]
av = np.array([[t[0], t[2]] for t in av])
D5 = np.load(TMP + "pts.npz")
q5 = D5["c"] == 5
dens = (
    cv2.blur(
        np.bincount(
            np.clip(((D5["z"][q5] - Z0) / P).astype(int), 0, N - 1) * N + np.clip(((D5["x"][q5] - X0) / P).astype(int), 0, N - 1),
            minlength=N * N,
        )
        .reshape(N, N)
        .astype(np.float32),
        (13, 13),
    )
    * 4
)
ZJ = json.load(open(Zd + "zone.json"))
rails = np.zeros((N, N), np.uint8)
for l in [r["pts"] if isinstance(r, dict) else r for r in ZJ.get("rails", [])] + [
    o["pts"] for o in ZJ["osm"] if o["tags"].get("railway") in ("tram", "rail")
]:
    cv2.polylines(rails, [np.int32([[(e - OX - X0) / P, (OY - n - Z0) / P] for e, n, *_ in l])], False, 1, int(5.2 / P))
occ = (chm > 2.2).astype(np.uint8)
candidates = sorted(((float(chm[max(0, y - 4) : y + 5, max(0, x - 4) : x + 5].max()), x, y) for x, y in zip(X, Y)), reverse=True)
taken = np.zeros((N, N), np.uint8)
for H, x, y in candidates:
    px, pz = x * P + X0 + 0.25, y * P + Z0 + 0.25
    if (
        H < 4
        or dens[y, x] < 7
        or rails[y, x]
        or inZ(px, pz, 1.5)
        or taken[y, x]
        or mw[y, x]
        or np.min(np.hypot(av[:, 0] - px, av[:, 1] - pz)) < 3
    ):
        continue
    s = occ[max(0, y - 10) : y + 11, max(0, x - 10) : x + 11]
    ra = min(6.5, max(1.5, 0.92 * math.sqrt(s.sum() * 0.25 / math.pi) * (1 if H > 9 else 0.85), H * 0.18))
    ra = min(ra, H * 0.5)
    arb.append([round(px, 1), round(float(ground[y, x]), 1), round(pz, 1), round(H, 1), round(ra, 1)])
    cv2.circle(taken, (x, y), int(ra * 0.95 / P), 1, -1)
print("trees", len(arb))
# --- Shadow height (day, golden hour) and visible sky
bz = np.where(np.isnan(bat), 0, 1)
T = np.maximum(
    np.maximum(ground, dsm), np.where(~np.isnan(veg) & (bz == 0), ground + (np.nan_to_num(veg, nan=0) - ground) * 0.92, 0)
).astype(np.float32)
T1 = cv2.resize(T, (N // 2, N // 2), interpolation=cv2.INTER_AREA)


@njit(parallel=True)
def shadow(T, dx, dz, tg):
    H, W = T.shape
    O = np.zeros((H, W), np.float32)
    for y in prange(H):
        for x in range(W):
            m = 0.0
            t = 1.5
            while t < 420:
                X = x + dx * t
                Y = y + dz * t
                if X < 0 or Y < 0 or X >= W - 1 or Y >= H - 1 or (m > 0 and 76 - t * tg < m):
                    break
                i = int(X)
                j = int(Y)
                f = X - i
                g = Y - j
                v = (T[j, i] * (1 - f) + T[j, i + 1] * f) * (1 - g) + (T[j + 1, i] * (1 - f) + T[j + 1, i + 1] * f) * g
                v -= t * tg
                if v > m:
                    m = v
                t += 1.0 if t < 60 else 1.6
            O[y, x] = m
    return O


@njit(parallel=True)
def sky(T, S):
    H, W = T.shape
    O = np.zeros((H, W), np.float32)
    for y in prange(H):
        for x in range(W):
            s = 0.0
            for a in range(16):
                c = math.cos(a * math.pi / 8 + 0.2)
                d = math.sin(a * math.pi / 8 + 0.2)
                mt = 0.0
                t = 1.5
                while t < 46:
                    X = int(x + c * t + 0.5)
                    Y = int(y + d * t + 0.5)
                    if X < 0 or Y < 0 or X >= W or Y >= H:
                        break
                    k = (T[Y, X] - S[y, x]) / t
                    if k > mt:
                        mt = k
                    t *= 1.16
                s += 1 / (1 + mt * mt)
            O[y, x] = s / 16
    return O


def direction(el, az):
    e, a = math.radians(el), math.radians(az)
    return math.sin(a), math.cos(a), math.tan(e)


j = shadow(T1, *direction(37, -48))
d = shadow(T1, *direction(10, -120))
mt = shadow(T1, *direction(30, 95))
S1 = cv2.resize(ground, (N // 2, N // 2), interpolation=cv2.INTER_AREA)
a = sky(T1, S1)
bright = lambda h, t: np.where(h < T1 + t, T1 - 3.5, h)
j = cv2.GaussianBlur(bright(j, 0.35).astype(np.float32), (0, 0), 0.7)
d = cv2.GaussianBlur(bright(d, 0.35).astype(np.float32), (0, 0), 0.7)
mt = cv2.GaussianBlur(bright(mt, 0.35).astype(np.float32), (0, 0), 0.7)
enc = lambda h: np.clip((h - 23) / 54 * 255, 0, 255)
lightmap = np.hstack([np.dstack([a * 255, enc(d), enc(j)]), np.dstack([enc(mt)] * 3)]).astype(np.uint8)
cv2.imwrite(TMP + "lightmap.png", lightmap)
print("shadow", j.max(), d.max(), a.min(), a.max())
np.save(TMP + "T1.npy", T1)
# --- Ground: color + transparent water
C = cv2.resize(np.clip(Cs, 0, 255).astype(np.uint8), (N, N), interpolation=cv2.INTER_CUBIC).astype(np.float32)
l = np.log(np.clip(np.where(np.isnan(inten), np.nan, inten), 40, 4000))
mk = ~np.isnan(l)
v = np.where(mk, l, 0).astype(np.float32)
w = mk.astype(np.float32)
end = np.where(mk, v, 0)
fl = cv2.GaussianBlur(v, (0, 0), 2.2) / np.maximum(cv2.GaussianBlur(w, (0, 0), 2.2), 1e-3)
det = np.where(mk, end - fl, 0)
C *= np.clip(1 + 0.16 * det, 0.7, 1.35)[..., None]
C = np.clip(C, 0, 255).astype(np.uint8)
x1, z1 = int((zone[0] - X0 + 6) / P), int((zone[1] - Z0 + 6) / P)
x2, z2 = int((zone[2] - X0 - 6) / P), int((zone[3] - Z0 - 6) / P)
C[z1:z2, x1:x2] = C.reshape(-1, 3).mean(0)
A = np.where(mw > 0, 0, 255).astype(np.uint8)
cv2.imwrite(TMP + "ground-far.png", np.dstack([C, A]))
# --- Terrain, 5 m step
Tn = cv2.GaussianBlur(ground, (0, 0), 2.5)
gi = np.clip(((np.arange(201) * 5) / P).astype(int), 0, N - 1)
alt = np.round(Tn[np.ix_(gi, gi)] * 20).astype(int).ravel()
da = np.diff(alt, prepend=0).tolist()
# --- Volumes, in decimeters and deltas
V = []
for g, bottom, t, c, rs in vols:
    ann = []
    px = pz = 0
    for r1 in rs:
        o = []
        for x, z, f in r1:
            X, Z = round(x * 10), round(z * 10)
            o += [X - px, Z - pz, f]
            px, pz = X, Z
        ann.append(o)
    V.append(
        [
            g,
            round(bottom * 10),
            round(t[0] * 1000),
            round(t[1] * 1000),
            round(t[2] * 10),
            round(t[3] * 10),
            round(t[4] * 10),
            round(t[5] * 10),
            round(t[6] * 10),
            (c[0] << 16) | (c[1] << 8) | c[2],
            *ann,
        ]
    )
# Facades of the opposite bank, read from photos
fac = [[f["p"][0], f["p"][1], int(f["wall"][1:], 16), f["blind"]] for f in SURVEYS.get("facades", [])] if SURVEYS else []
json.dump(
    {
        "open": bool(SURVEYS and SURVEYS.get("open")),
        "facades": fac,
        "x0": X0,
        "z0": Z0,
        "side": 1000,
        "stride": 5,
        "terrain": da,
        "volumes": V,
        "bridges": bridges,
        "water": water,
        "trees": arb,
        "cars": [v for v in json.load(open(TMP + "cars.json")) if not mw[int((v[2] - Z0) / P), int((v[0] - X0) / P)]],
    },
    open(TMP + "surroundings.json", "w"),
    separators=(",", ":"),
)
from PIL import Image

Image.open(TMP + "ground-far.png").save(ZONE + "surroundings-ground.webp", quality=62, method=6)
Image.open(TMP + "lightmap.png").save(ZONE + "surroundings-lighting.webp", quality=86, method=6)
import shutil

shutil.copy(TMP + "surroundings.json", ZONE + "surroundings.json")
