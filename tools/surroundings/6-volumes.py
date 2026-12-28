# One simplified volume per roof face, with only the walls that can be seen.
import json
import math

import cv2
import joblib
import numpy as np
from common import *

q = np.load(TMP + "regions.npz")
L, h, m = q["L"], q["h"], q["m"]
ground = np.load(TMP + "solplein.npy")
r = np.load(TMP + "r.npz")
bat, veg, inten = r["bat"], r["veg"], r["inten"]
Cs = np.load(TMP + "csol.npy").astype(np.float32)
# Roofs keep the color of the aerial photo.
photo = cv2.resize(cv2.imread(TMP + "photo.jpg"), (N // 2, N // 2), interpolation=cv2.INTER_AREA).astype(np.float32).reshape(-1, 3)
vid = np.load(TMP + "empties.npy")
# --- Contrast of the ground matched to the photo of the district it was learned in
lab = cv2.cvtColor(np.clip(Cs, 0, 255).astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)
lesson = joblib.load(SHEET["teacher"]["lesson"])
if SHEET["teacher"]["inside"]:
    x0, z0, x1, z1 = FRAME
    free = np.isnan(bat[::2, ::2][z0:z1, x0:x1])
    real = cv2.resize(cv2.imread(TEACHER + "ground.webp"), (x1 - x0, z1 - z0), interpolation=cv2.INTER_AREA)
    real = cv2.cvtColor(real, cv2.COLOR_BGR2LAB).astype(np.float32)[free]
    mine = lab[z0:z1, x0:x1][free]
    lesson["contrast"] = [
        (mine[:, k].mean(), min(2.2, real[:, k].std() / max(mine[:, k].std(), 1e-3)) * (0.92 if k == 0 else 0.85), real[:, k].mean())
        for k in range(3)
    ]
    joblib.dump(lesson, SHEET["teacher"]["lesson"])
for k, (mean, gain, target) in enumerate(lesson["contrast"]):
    lab[..., k] = (lab[..., k] - mean) * gain + target
Cs = cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR).astype(np.float32)
# --- Roof planes
ids = np.unique(L[L > 0])
yy, xx = np.mgrid[0:N, 0:N]
order = np.argsort(L, axis=None, kind="stable")
lt = L.ravel()[order]
deb = np.searchsorted(lt, ids)
end = np.searchsorted(lt, ids, "right")
plans = {}
for i, a, b in zip(ids, deb, end):
    c = order[a:b]
    X = (c % N).astype(np.float64)
    Y = (c // N).astype(np.float64)
    H = h.ravel()[c].astype(np.float64)
    g = np.ones(len(c), bool)
    x0, y0 = X.mean(), Y.mean()
    p = np.array([0, 0, np.median(H)])
    if len(c) > 24:
        for _ in range(3):
            A = np.c_[X[g] - x0, Y[g] - y0, np.ones(g.sum())]
            p = np.linalg.lstsq(A, H[g], rcond=None)[0]
            e = np.abs(p[0] * (X - x0) + p[1] * (Y - y0) + p[2] - H)
            g = e < max(0.25, np.percentile(e, 80))
    slope = math.hypot(p[0], p[1]) / P
    if slope < 0.09 or slope > 2.2:
        p = np.array([0, 0, np.percentile(H, 60)])
    plans[i] = (
        p[0] / P,
        p[1] / P,
        p[2],
        x0 * P + P / 2,
        y0 * P + P / 2,
        np.percentile(H, 3) - 0.3,
        np.percentile(H, 98) + 0.3,
        len(c) * P * P,
    )
top = lambda i, x, z: (lambda t: min(t[6], max(t[5], t[2] + t[0] * (x - t[3]) + t[1] * (z - t[4]))))(plans[i])
# --- Buildings: two faces that meet share the same facade
parent = {int(i): int(i) for i in ids}


def folder(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]
        a = parent[a]
    return a


edges = {}
for dy, dx in ((0, 1), (1, 0)):
    A = L[: N - dy, : N - dx]
    B = L[dy:, dx:]
    k = (A != B) & (A > 0) & (B > 0)
    ya, xa = np.nonzero(k)
    for a, b, y, x in zip(A[k].tolist(), B[k].tolist(), ya.tolist(), xa.tolist()):
        X = x * P + 0.5
        Z = y * P + 0.5
        edges.setdefault((min(a, b), max(a, b)), []).append(abs(top(a, X, Z) - top(b, X, Z)))
for (a, b), e in edges.items():
    if len(e) * P > 2.5 and np.median(e) < 0.7 and plans[a][7] + plans[b][7] < 900:
        parent[folder(a)] = folder(b)
# --- Outlines
dsm = np.where(m > 0, np.where(np.isnan(bat), h, np.maximum(h, np.nan_to_num(bat, nan=0))), 0)
dsm = cv2.medianBlur(dsm.astype(np.float32), 3)


def read(a, x, z):
    i = min(N - 1, max(0, int(x / P)))
    j = min(N - 1, max(0, int(z / P)))
    return a[j, i]


output = []
nb = [0, 0, 0]
k3 = np.ones((3, 3), np.uint8)
gid = {}
for i in ids:
    i = int(i)
    t = plans[i]
    if t[7] < 7:
        continue
    a, b = np.searchsorted(ids, i), 0
    c = order[deb[a] : end[a]]
    x1, x2, y1, y2 = (c % N).min() - 3, (c % N).max() + 4, (c // N).min() - 3, (c // N).max() + 4
    x1 = max(0, x1)
    y1 = max(0, y1)
    w = (L[y1:y2, x1:x2] == i).astype(np.uint8)
    w = cv2.dilate(w, np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], np.uint8))
    w = cv2.resize(w, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)
    cs, hi = cv2.findContours(w, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    ann = []
    if hi is None:
        continue
    for c1, hh in zip(cs, hi[0]):
        ar = cv2.contourArea(c1) / 16
        if ar < (6 if hh[3] < 0 else 9):
            continue
        ap = cv2.approxPolyDP(c1, 2.9, True)[:, 0, :].astype(np.float64)
        if len(ap) < 3:
            continue
        ann.append((hh[3] >= 0, [(x / 4 + x1 * P + 0.125, z / 4 + y1 * P + 0.125) for x, z in ap]))
    if not ann or ann[0][0]:
        ann = [q for q in ann if not q[0]] + [q for q in ann if q[0]]
    if not ann:
        continue
    ext = [q for q in ann if not q[0]]
    g = gid.setdefault(folder(i), len(gid))
    pts = [p for _, r1 in ann for p in r1]
    bottom = min(read(ground, x, z) for x, z in pts) - 0.4
    cx, cz = int(t[3]), int(t[4])
    cc = [c // N // 2 * (N // 2) + c % N // 2]
    # Its sunny half: a chimney or a taller neighbor throws a shadow on the other one.
    seen = photo[cc[0]]
    light = seen.mean(1)
    hue = np.median(seen[light >= np.median(light)], 0)
    rings = []
    for hole, r1 in ann:
        s = sum(r1[k][0] * r1[(k + 1) % len(r1)][1] - r1[(k + 1) % len(r1)][0] * r1[k][1] for k in range(len(r1)))
        if (s < 0) != hole:
            r1 = r1[::-1]  # outer ring one way, courtyards the other way
        o = []
        for k, (x, z) in enumerate(r1):
            u, v = r1[(k + 1) % len(r1)]
            d = math.hypot(u - x, v - z) or 1
            nx, nz = (v - z) / d, -(u - x) / d
            f = []
            for e in (0.25, 0.5, 0.75):
                px, pz = x + (u - x) * e + nx * 1.1, z + (v - z) * e + nz * 1.1
                H = read(dsm, px, pz)
                mine = top(i, x + (u - x) * e, z + (v - z) * e)
                f.append(0 if H > mine - 0.45 else 2 if H > 2 else 1)
            f = 0 if max(f) == 0 else sorted(f)[1] if sorted(f)[1] else max(f)
            nb[f] += 1
            o.append((x, z, f))
        rings.append(o)
    output.append((g, bottom, t, hue, rings))
print("volumes", len(output), "hidden edges/windows/blind walls", nb, "groups", len(gid))
json.dump(
    [
        [
            int(g),
            round(float(b), 2),
            [round(float(v), 4) for v in t[:7]],
            [int(v) for v in c[::-1]],
            [[[round(float(x), 2), round(float(z), 2), f] for x, z, f in r1] for r1 in rs],
        ]
        for g, b, t, c, rs in output
    ],
    open(TMP + "vol.json", "w"),
)
np.save(TMP + "csol2.npy", Cs)
np.save(TMP + "dsm.npy", dsm)
