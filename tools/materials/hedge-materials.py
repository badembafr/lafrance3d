"""Dense foliage of trimmed hedges (thuja, boxwood), drawn blade by blade and tileable. Outputs: hedges-color.webp and hedges-relief.webp, two stacked layers."""

import sys

import cv2
import numpy as np
from PIL import Image

N = 1024
R = np.random.default_rng(93)


def blade_thuja():
    S = 230
    m = np.zeros((S, S), np.uint8)
    l = np.zeros((S, S), np.uint8)
    L = R.uniform(120, 175)
    a0 = R.uniform(-0.25, 0.25)
    p = np.array([S / 2, S * 0.93])
    pts = [p.copy()]
    a = -np.pi / 2 + a0
    for _ in range(16):
        a += R.uniform(-0.05, 0.05)
        p = p + np.array([np.cos(a), np.sin(a)]) * L / 16
        pts.append(p.copy())
    tr = lambda im, q, c, e: cv2.polylines(im, [np.round(np.array(q) * 8).astype(np.int32)], False, c, e, cv2.LINE_AA, 3)
    tr(m, pts, 255, 4)
    tr(l, pts, 150, 2)
    for i in range(2, 16):
        t = i / 16
        s = 1 if i % 2 else -1
        b = -np.pi / 2 + a0 + s * R.uniform(0.62, 0.85)
        q = pts[i]
        long = L * 0.42 * (1 - t) ** 0.7 + 9
        r = [q]
        for k in range(5):
            b -= s * 0.07
            q = q + np.array([np.cos(b), np.sin(b)]) * long / 5
            r.append(q)
        tr(m, r, 255, 4)
        tr(l, r, int(R.uniform(150, 235)), 2)
        for k in range(1, 5):
            for s2 in (1, -1):
                c = b + s2 * 0.62
                q2 = r[k] + np.array([np.cos(c), np.sin(c)]) * long * 0.30 * (1.15 - k / 5)
                tr(m, [r[k], q2], 255, 4)
                tr(l, [r[k], q2], int(R.uniform(170, 255)), 2)
    return m, l


def leaf_boxwood():
    S = 64
    m = np.zeros((S, S), np.uint8)
    l = np.zeros((S, S), np.uint8)
    a, b = R.uniform(17, 25), R.uniform(8.5, 12.5)
    an = R.uniform(0, 360)
    cv2.ellipse(m, ((S / 2, S / 2), (2 * a, 2 * b), an), 255, -1, cv2.LINE_AA)
    y, x = np.mgrid[0:S, 0:S] - S / 2
    c, s = np.cos(np.radians(an)), np.sin(np.radians(an))
    v = -x * s + y * c
    u = x * c + y * s
    l[:] = np.clip(150 + np.sign(v) * 34 + 26 * np.cos(u / a * 1.6) - 70 * np.exp(-((v / 1.1) ** 2)), 40, 255)
    return m, l


def roofTile(kind):
    C = np.zeros((N, N, 3), np.float32)
    H = np.zeros((N, N), np.float32)
    T = np.zeros((N, N, 2), np.float32)
    G = kind == "thuja"
    C[:] = (9, 13, 7)
    n = 1500 if G else 9000
    var = [blade_thuja() if G else leaf_boxwood() for _ in range(26 if G else 60)]
    for k in range(n):
        f = k / n
        m, l = var[R.integers(len(var))]
        S = m.shape[0]
        if G:
            an = R.normal(0, 38)
            M = cv2.getRotationMatrix2D((S / 2, S / 2), an, R.uniform(0.62, 1.0))
            m, l = cv2.warpAffine(m, M, (S, S)), cv2.warpAffine(l, M, (S, S))
            tint = np.array([R.uniform(78, 100), R.uniform(98, 122), R.uniform(42, 56)]) * (
                1 if R.random() > 0.045 else np.array([1.2, 0.95, 0.85])
            )
        else:
            tint = np.array([R.uniform(82, 126), R.uniform(118, 156), R.uniform(38, 62)])
            tint = tint * (1.18 if R.random() > 0.8 else 1)
        shadow = 0.16 + 0.84 * f**1.5
        x, y = R.integers(0, N, 2)
        ys, xs = (np.arange(S) + y) % N, (np.arange(S) + x) % N
        ix = np.ix_(ys, xs)
        a = (m.astype(np.float32) / 255)[..., None]
        c = tint * shadow * (0.45 + 0.65 * l[..., None].astype(np.float32) / 255)
        # a blade on top casts shade around itself
        om = cv2.GaussianBlur(m, (0, 0), 7 if G else 4).astype(np.float32)[..., None] / 255
        C[ix] = C[ix] * (1 - 0.42 * om)
        C[ix] = C[ix] * (1 - a) + c * a
        H[ix] = H[ix] * (1 - a[..., 0]) + (f * 0.85 + 0.15 * l / 255) * a[..., 0]
        pe = R.normal(0, 0.42, 2)
        T[ix] = T[ix] * (1 - a) + pe * a
    dx = np.roll(H, -1, 1) - np.roll(H, 1, 1)
    dy = np.roll(H, -1, 0) - np.roll(H, 1, 0)
    nx, ny = -dx * 1.6 + T[..., 0], dy * 1.6 + T[..., 1]
    k = np.sqrt(nx**2 + ny**2 + 1)
    return np.clip(C, 0, 255).astype(np.uint8), np.dstack([(nx / k * 0.5 + 0.5) * 255, (ny / k * 0.5 + 0.5) * 255, H * 255]).clip(
        0, 255
    ).astype(np.uint8)


if __name__ == "__main__":
    d = sys.argv[1] if len(sys.argv) > 1 else "public/materials"
    P = [roofTile("thuja"), roofTile("boxwood")]
    r = lambda a: cv2.resize(a, (768, 768), interpolation=cv2.INTER_AREA)
    Image.fromarray(np.vstack([r(p[0]) for p in P])).save(f"{d}/hedges-color.webp", quality=80, method=6)
    Image.fromarray(np.vstack([r(p[1]) for p in P])).save(f"{d}/hedges-relief.webp", quality=82, method=6)
