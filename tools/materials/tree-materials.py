"""Foliage and bark in public/materials/ made from the ez-tree images (MIT license; bark from texturecan.com and Poly Haven).
Usage: python3 tools/materials/tree-materials.py node_modules/@dgreenheck/ez-tree/src/lib/assets public/materials
"""

import sys

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as blur
from scipy.ndimage import label, maximum_filter

S, O = sys.argv[1] + "/", sys.argv[2] + "/"
T = 1024


def leaf(n, f=None):
    im = np.asarray(Image.open(S + f"leaves/{n}_color.png").convert("RGBA")).astype(np.float32) / 255
    c, a = im[..., :3], im[..., 3]
    if f:
        c = f(c)
    k = a > 0.5
    m = (~k).astype(np.uint8)
    d, l = cv2.distanceTransformWithLabels(m, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.where(m == 0)
    lut = np.zeros((l.max() + 1, 3), np.float32)
    lut[l[ys, xs]] = c[ys, xs]
    c = np.where(k[..., None], c, lut[l])
    return np.dstack([c, a])  # color extended past the leaves: no black fringe


def green(c):  # autumn aspen brought back to a linden green
    h = cv2.cvtColor(c, cv2.COLOR_RGB2HSV)
    v = h[..., 2]
    h[..., 0] = 88 + (h[..., 0] - 40) * 0.55
    h[..., 1] = np.clip(h[..., 1] * 0.72, 0, 1)
    h[..., 2] = v * 0.62
    return cv2.cvtColor(h, cv2.COLOR_HSV2RGB)


def dull(k, s):
    return lambda c: (lambda g: np.clip((g + (c - g) * s) * k, 0, 1))(c.mean(2, keepdims=True))


def relief(im, ta, g):
    """Orientation of each leaf of a twig: leaves split by watershed, then random tilt, bulge and midrib fold. Returns the normal offset (x to the right, y up)."""
    r = np.random.default_rng(g)
    a = im[..., 3] > 0.5
    l = cv2.GaussianBlur((im[..., :3] * a[..., None]).mean(2), (0, 0), 1.6)
    gr = np.hypot(cv2.Sobel(l, cv2.CV_32F, 1, 0), cv2.Sobel(l, cv2.CV_32F, 0, 1))
    s = np.percentile(gr[a], 84)
    d = cv2.distanceTransform((a & (gr < s)).astype(np.uint8), cv2.DIST_L2, 5)
    d = cv2.GaussianBlur(d, (0, 0), ta * 0.10)
    pk = (d == maximum_filter(d, int(ta))) & (d > ta * 0.05) & a
    q, n = label(pk)
    m = np.where(q > 0, q, 0).astype(np.int32)
    m[cv2.dilate(a.astype(np.uint8), np.ones((5, 5))) == 0] = n + 1
    m = cv2.watershed(np.round(np.clip(im[..., :3], 0, 1) * 255).astype(np.uint8).copy(), m)
    m[(m < 1) | (m > n)] = 0
    N = np.zeros(a.shape + (2,), np.float32)
    ys, xs = np.nonzero(m)
    lb = m[ys, xs]
    o = np.argsort(lb, kind="stable")
    ys, xs, lb = ys[o], xs[o], lb[o]
    b = np.searchsorted(lb, np.arange(1, n + 2))
    for k in range(n):
        y, x = ys[b[k] : b[k + 1]].astype(np.float32), xs[b[k] : b[k + 1]].astype(np.float32)
        if len(y) < 40:
            continue
        p = np.stack([x - x.mean(), -(y - y.mean())])
        w, v = np.linalg.eigh(np.cov(p))
        ax = v[:, 0]
        u = ax @ p
        R = max(2.0, np.sqrt(w[1]) * 2)
        t = r.uniform(0, 2 * np.pi)
        e = 0.20 + 0.42 * r.random()
        inc = np.array([np.cos(t), np.sin(t)]) * e
        N[ys[b[k] : b[k + 1]], xs[b[k] : b[k + 1]]] = (
            inc[:, None] + p / R * 0.30 + ax[:, None] * np.tanh(u / (np.sqrt(w[0]) * 0.35 + 0.5))[None] * 0.26
        ).T
    return cv2.GaussianBlur(N, (0, 0), 0.9)


f = [leaf("ash", dull(0.86, 0.82)), leaf("aspen", green), leaf("oak", dull(0.80, 0.80))]
N = 1024


def sharp(C):  # color extended past the leaves, alpha kept apart
    al = C[..., 3]
    c = C[..., :3] / np.maximum(al, 1e-3)[..., None]
    k = al > 0.5
    m = (~k).astype(np.uint8)
    _, l = cv2.distanceTransformWithLabels(m, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.where(m == 0)
    lut = np.zeros((l.max() + 1, 3), np.float32)
    lut[l[ys, xs]] = c[ys, xs]
    return np.clip(np.dstack([np.where(k[..., None], c, lut[l]), al]), 0, 1)


def pose(
    C, D, s, s2, x, y, o, e, k
):  # D: relief (normal x, y and light, multiplied by alpha); twig placed by its foot at (x, y), turned by o radians, at scale e, lightened by k
    R = np.array([[np.cos(o), -np.sin(o)], [np.sin(o), np.cos(o)]]) * e
    M = np.hstack([R, (np.array([x, y]) - R @ np.array([T * 0.5, T * 0.985]))[:, None]])
    q = cv2.warpAffine(s, M, (N, N), flags=cv2.INTER_AREA)
    k = np.asarray(k, np.float32)
    j = float(k.mean())
    q[..., :3] *= k / j**0.72
    o_ = cv2.warpAffine(cv2.blur(q[..., 3], (15, 15)), np.float32([[1, 0, 5], [0, 1, 13]]), (N, N))
    C[..., :3] *= (1 - 0.16 * o_)[..., None]
    D[..., 2] *= 1 - 0.62 * o_
    w = cv2.warpAffine(s2, M, (N, N), flags=cv2.INTER_AREA)
    c_, s_ = np.cos(o), np.sin(o)
    h = np.clip((cv2.warpAffine(SLOPE, M, (N, N)) - 0.5) * 0.34 + 1, 0.8, 1.15)
    w = np.dstack([w[..., 0] * c_ + w[..., 1] * s_, -w[..., 0] * s_ + w[..., 1] * c_, q[..., 3] * np.clip(j * h, 0, 1)])
    D[:] = w + D * (1 - q[..., 3:])
    C[:] = q + C * (1 - q[..., 3:])


SLOPE = np.repeat(np.linspace(1, 0, T, dtype=np.float32)[:, None], T, 1)


def sheaf(
    src, rel, n, e, opened, g
):  # branch tip: stem, alternate shoots and twigs, from the dark back to the light front, at the scale of real leaves for a 1.15 m card
    r = np.random.default_rng(g)
    C = np.zeros((N, N, 4), np.float32)
    P = np.dstack([src[..., :3] * src[..., 3:], src[..., 3]])
    P2 = rel * src[..., 3:]
    D = np.zeros((N, N, 3), np.float32)
    cb = r.uniform(-0.05, 0.05)
    stem = lambda t: np.array([N * (0.5 + cb * np.sin(t * 2.6)), N * (0.985 - 0.78 * t)])
    L = T * (e[0] + e[1]) / 2
    brush = lambda p, q, w, k: (
        lambda m: (
            C.__setitem__(slice(None), np.dstack([np.float32([0.25, 0.21, 0.15]) * k * m, m]) + C * (1 - m)),
            D.__setitem__(slice(None), np.dstack([m * 0, m * 0, m * k * 0.8]) + D * (1 - m)),
        )
    )(
        (lambda z: (cv2.line(z, tuple(int(v) for v in p), tuple(int(v) for v in q), 255, w, cv2.LINE_AA), z)[1])(
            np.zeros((N, N), np.uint8)
        )[..., None].astype(np.float32)
        / 255
    )
    br = []
    for i in range(n):  # [start, angle, length, layer]
        t = (i + r.uniform(0.2, 0.8)) / n * 0.9
        s = 1 if i % 2 else -1
        a = s * (opened * (1.25 - 0.78 * t) + r.uniform(-0.15, 0.15))
        br.append((t, a, N * (0.50 - 0.24 * t) * r.uniform(0.45, 1.08), r.random()))
    br.append((0.9, r.uniform(-0.1, 0.1), N * 0.10, 1.0))
    br.sort(key=lambda q: q[3])
    for j, (t, a, l, _) in enumerate(br):
        k = 0.56 + 0.44 * j / len(br)
        p = stem(t)
        d = np.array([np.sin(a), -np.cos(a)])
        f_ = p + d * max(0, l - L * 0.55)
        brush(p, f_, 4, k)
        m = 4 if l > N * 0.36 else 3 if l > N * 0.22 else 2
        for i in range(m):
            v = (i + r.uniform(0.1, 0.6)) / m
            q = p + d * max(0, l - L * 0.55) * v
            an = a + (r.uniform(0.25, 0.95) * (1 if i % 2 else -1) if i < m - 1 else r.uniform(-0.15, 0.15))
            u = np.array([np.sin(an), -np.cos(an)])
            ec = r.uniform(*e)
            lim = [
                ((N * 0.99 - q[0]) / u[0] if u[0] > 0.02 else (N * 0.01 - q[0]) / u[0] if u[0] < -0.02 else 1e9),
                ((N * 0.01 - q[1]) / u[1] if u[1] < -0.02 else (N * 0.99 - q[1]) / u[1] if u[1] > 0.02 else 1e9),
            ]
            ec = min(ec, 0.97 * min(lim) / T)
            if ec < e[0] * 0.6:
                continue
            te = np.float32([1.12, 1.05, 0.84]) if r.random() < 0.2 else np.ones(3, np.float32)
            pose(C, D, P, P2, q[0], q[1], an, ec, np.float32(k * r.uniform(0.86, 1.12)) * te)
    for k in range(20):
        if k < 9:
            brush(stem(k * 0.05), stem(k * 0.05 + 0.05), 9 - k // 2, 0.9)
    M = np.float32([[0.95, 0, N * 0.025], [0, 0.95, N * 0.045]])
    C = cv2.warpAffine(C, M, (N, N), flags=cv2.INTER_AREA)
    D = cv2.warpAffine(D, M, (N, N), flags=cv2.INTER_AREA)
    a = np.maximum(C[..., 3:], 1e-3)
    D = np.where(C[..., 3:] > 0.04, D / a, [0, 0, 0.6])
    return sharp(C), np.clip(np.dstack([D[..., :2] * 0.5 + 0.5, D[..., 2]]), 0, 1).astype(np.float32)


def tuft(src, n, g):  # irregular shrub tuft with small leaves, for hedges and bushes
    r = np.random.default_rng(g)
    C = np.zeros((N, N, 4), np.float32)
    s2 = []
    for s in src:
        s = cv2.resize(s, (512, 512), interpolation=cv2.INTER_AREA)
        a = s[..., 3]
        ys, xs = np.where(a > 0.1)
        s2.append(s[max(0, ys.min() - 4) : min(512, ys.max() - 60), max(0, xs.min() - 4) : xs.max() + 4])
    for i in range(n):
        t = i / n
        edge = r.random() < 0.42
        an = r.uniform(0, 2 * np.pi)
        ra = (r.uniform(0.30, 0.40) if edge else 0.33 * np.sqrt(r.random())) * N
        cx, cy = N / 2 + ra * np.cos(an), N / 2 + ra * np.sin(an)
        ang = -90 - np.degrees(an) + r.normal(0, 28 if edge else 70)
        ec = r.uniform(0.30, 0.48) * (1 if edge else 0.92)
        k = (0.42 + 0.70 * t) * r.uniform(0.85, 1.12)
        te = np.ones(3) if r.random() < 0.7 else np.array([1.14, 1.07, 0.84])
        s = s2[0 if r.random() < 0.62 else 1]
        h, w = s.shape[:2]
        M = cv2.getRotationMatrix2D((w / 2, h * 0.62), ang, ec)
        D = int(max(h, w) * ec * 1.25)
        M[:, 2] += [D / 2 - w / 2, D / 2 - h * 0.62]
        p = s.copy()
        p[..., :3] *= p[..., 3:4]
        p = cv2.warpAffine(p, M, (D, D), flags=cv2.INTER_AREA)
        p[..., :3] *= np.float32(k * te)
        x0, y0 = int(cx - D / 2), int(cy - D / 2)
        a0, b0, a1, b1 = max(0, -x0), max(0, -y0), min(D, N - x0), min(D, N - y0)
        if a1 > a0 and b1 > b0:
            q = p[b0:b1, a0:a1]
            z = C[y0 + b0 : y0 + b1, x0 + a0 : x0 + a1]
            z[:] = q + z * (1 - q[..., 3:4])
    a = C[..., 3:4]
    c = np.clip(C[..., :3] / np.maximum(a, 1e-3), 0, 1)
    avg = (c * a).sum((0, 1)) / a.sum()
    return np.dstack([np.where(a < 0.02, avg, c) * 0.86, a])


render = lambda l, t: np.round(
    np.vstack([np.hstack([cv2.resize(i, (t, t), interpolation=cv2.INTER_AREA) for i in li]) for li in l]).clip(0, 1) * 255
).astype(np.uint8)
f.append(tuft(f[:2], 150, 7))
Image.fromarray(render([f], 512)).save(O + "leaves.webp", quality=88, alpha_quality=90, method=6, exact=True)
# Canopies: small oval leaves (hornbeam, elm, linden), lobed leaves (plane, maple), compound leaves (robinia, ash, sophora), light foliage; two draws of each
bright = np.dstack([np.clip(f[1][..., :3] * [1.10, 1.04, 0.80], 0, 1), f[1][..., 3]])
E4 = [
    (f[1], 15, (0.18, 0.27), 1.05),
    (f[2], 11, (0.24, 0.34), 1.05),
    (f[0], 12, (0.23, 0.33), 1.05),
    (bright, 16, (0.16, 0.24), 1.0),
]
R4 = [relief(f[1], 88, 1), relief(f[2], 70, 2), relief(f[0], 46, 3)]
R4.append(R4[0])
G4 = [[sheaf(s, R4[k], n, e, o, 11 + 7 * k + 31 * j) for k, (s, n, e, o) in enumerate(E4)] for j in range(2)]
Image.fromarray(render([[c for c, _ in l] for l in G4], 768)).save(
    O + "twigs.webp", quality=76, alpha_quality=82, method=6, exact=True
)
Image.fromarray(render([[d for _, d in l] for l in G4], 768)).save(O + "twigs-relief.webp", quality=72, method=6)
if len(sys.argv) > 3:
    sys.exit()  # foliage only
e = [
    Image.open(S + f"bark/{n}_color_1k.jpg").convert("RGB").resize((512, 512), Image.LANCZOS) for n in ("willow", "oak", "birch")
]
e[1] = Image.fromarray(
    np.round(
        np.clip(
            (lambda a: a.mean(2, keepdims=True) + (a - a.mean(2, keepdims=True)) * 0.42)(np.asarray(e[1]).astype(np.float32))
            * [1.02, 1.0, 0.96],
            0,
            255,
        )
    ).astype(np.uint8)
)
r = []
for n in ("willow", "oak", "birch"):
    a = np.asarray(Image.open(S + f"bark/{n}_normal_1k.jpg").convert("RGB").resize((512, 512), Image.LANCZOS)).copy()
    a[..., 2] = np.asarray(Image.open(S + f"bark/{n}_roughness_1k.jpg").convert("L").resize((512, 512), Image.LANCZOS))
    r.append(a)


def plane(im):  # light and olive patches of the plane tree
    a = np.asarray(im).astype(np.float32) / 255
    n = blur(np.random.default_rng(4).standard_normal((512, 512)), 17, mode="wrap")
    n /= n.std()
    g = a.mean(2, keepdims=True)
    t = np.where(
        (n > 0.5)[..., None], [0.74, 0.72, 0.58], np.where((n < -0.4)[..., None], [0.42, 0.41, 0.32], [0.58, 0.55, 0.45])
    )
    t = blur(t, (1.2, 1.2, 0), mode="wrap")
    return Image.fromarray(np.round(np.clip(t * (0.55 + 0.62 * g / g.mean() * 0.72), 0, 1) * 255).astype(np.uint8))


e[2] = plane(e[2])
Image.fromarray(np.vstack([np.asarray(x) for x in e])).save(O + "barks-color.webp", quality=82, method=6)
Image.fromarray(np.vstack(r)).save(O + "barks-relief.webp", quality=86, method=6)
