"""Builds the material sheets of public/materials/ (color, relief and roughness, wear).
Sources (folders passed as arguments):
WEBOTS   projects/appearances/protos/textures of the cyberbotics/webots repository (Apache 2.0)
PHOTOS   zones/<zone>: Panoramax street photos (cobbles and concrete of the quay, straightened to a top view)
A sheet = square layers stacked from top to bottom; src/world/materials.ts uses the same order.
Usage: python3 tools/materials/materials.py WEBOTS PHOTOS public/materials
"""

import sys

import cv2
import numpy as np
from scipy import ndimage as nd

T = 1024
rng = np.random.default_rng(93)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
W, PH, OUT = sys.argv[1] + "/", sys.argv[2] + "/", sys.argv[3] + "/"


def load_image(f, grey=False, t=T):
    im = cv2.imread(f)
    assert im is not None, f
    im = cv2.resize(im, (t, t), interpolation=cv2.INTER_AREA)[..., ::-1] / 255.0
    return im.mean(2) if grey else im


def relief(f, t=T):
    n = load_image(f, t=t) * 2 - 1
    n[..., 2] = np.sqrt(np.clip(1 - n[..., 0] ** 2 - n[..., 1] ** 2, 0.05, 1))
    return n


def blur(h, s):
    return nd.gaussian_filter(h, s, mode="wrap")


def height(n):  # integrates a periodic relief (Frankot-Chellappa)
    p, q = -n[..., 0] / n[..., 2], n[..., 1] / n[..., 2]
    H, L = p.shape
    u, v = np.meshgrid(np.fft.fftfreq(L) * 2 * np.pi, np.fft.fftfreq(H) * 2 * np.pi)
    d = u * u + v * v
    d[0, 0] = 1
    z = np.real(np.fft.ifft2((-1j * u * np.fft.fft2(p) - 1j * v * np.fft.fft2(q)) / d))
    return z - z.mean()


def slope(h, k=1.0):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * k
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * k
    n = np.dstack([-gx, gy, np.ones_like(h)])
    return n / np.linalg.norm(n, axis=2, keepdims=True)


def add(a, b, k=1.0):
    n = np.dstack([a[..., 0] + b[..., 0] * k, a[..., 1] + b[..., 1] * k, a[..., 2]])
    return n / np.linalg.norm(n, axis=2, keepdims=True)


def noise(s, t=T, g=None):
    x = blur((g or rng).standard_normal((t, t)), s)
    return x / x.std()


def fbm(s0=120.0, n=6, k=0.6):
    r, a = np.zeros((T, T)), 1.0
    for _ in range(n):
        r += a * noise(max(s0, 0.6))
        s0 /= 2.1
        a *= k
    return r / r.std()


def neutral(c, g=0.5):
    c = lin(c)
    return np.clip(c / c.mean((0, 1)) * g, 0, 1)


layers = {"walls": [], "grounds": []}


def pose(pl, name, c, n, r):
    layers[pl].append((name, np.clip(c, 0, 1), n, np.clip(r, 0, 1)))


gr = lambda v: np.dstack([v, v, v])
cav = lambda h, s: (lambda d: d / (d.std() + 1e-9))(h - blur(h, s))

# ---- Walls: neutral tint (mean 0.5) multiplied by the building color
n = relief(W + "roughcast/roughcast_normal.jpg")
h = height(n)
c = 0.5 * (1 + 0.13 * np.clip(cav(h, 5), -2.5, 2.5) + 0.05 * fbm(40))
pose("walls", "roughcast", gr(c), add(n * [1.15, 1.15, 1], slope(fbm(60), 0.7)), 0.9 - 0.04 * cav(h, 5))
n = relief(W + "plaster/plaster_normal.jpg")
h = height(n)
c = 0.5 * (1 + 0.05 * np.clip(cav(h, 4), -2.5, 2.5) + 0.055 * fbm(70))
pose("walls", "plaster", gr(c), add(n * [0.7, 0.7, 1], slope(fbm(45), 0.9)), 0.86 + 0.03 * fbm(30))
n = relief(W + "rough_concrete/rough_concrete_normal.jpg")
b = neutral(load_image(W + "rough_concrete/rough_concrete_base_color.jpg"))
c = 0.5 + (b - 0.5) * 0.2 + gr(0.022 * noise(0.7) + 0.02 * fbm(90))
pose(
    "walls",
    "concrete",
    c,
    add(n * [0.4, 0.4, 1], slope(noise(1.1), 0.12)),
    0.72 + 0.25 * load_image(W + "rough_concrete/rough_concrete_roughness.jpg", True),
)
n = relief(W + "formed_concrete/formed_concrete_normal.jpg")
b = neutral(load_image(W + "formed_concrete/formed_concrete_base_color.jpg"))
pose(
    "walls",
    "formwork",
    0.5 + (b - 0.5) * 0.8,
    n,
    0.65 + 0.3 * load_image(W + "formed_concrete/formed_concrete_roughness.jpg", True),
)
n = relief(W + "red_bricks/red_bricks_normal.jpg")
b = lin(load_image(W + "red_bricks/red_bricks_base_color.jpg"))
g = b.mean(2, keepdims=True)
ao = load_image(W + "red_bricks/red_bricks_occlusion.jpg", True)[..., None]
pose(
    "walls",
    "brick",
    (g + (b - g) * 0.72) * 0.92 * (0.55 + 0.45 * ao),
    n,
    0.55 + 0.42 * load_image(W + "red_bricks/red_bricks_roughness.jpg", True),
)
# Cut stone: 32 cm courses, 6 mm recessed joints, shelly limestone (2 m wide)
h = np.ones((T, T))
t = np.zeros((T, T))
R = 6
ht = T / R
for r in range(R):
    x = rng.uniform(0, T)
    edges = []
    s = 0
    while s < T - 150:
        l = rng.uniform(260, 400)
        l = T - s if T - s - l < 230 else l
        edges.append((s, l))
        s += l
    for s, l in edges:
        y0, y1 = int(r * ht), int((r + 1) * ht)
        yy, xx = np.mgrid[y0:y1, 0 : int(l)]
        d = np.minimum(np.minimum(yy - y0, y1 - 1 - yy), np.minimum(xx, int(l) - 1 - xx))
        ix = (xx + int(s + x)) % T
        h[yy, ix] = np.clip(d / 4.5, 0, 1) ** 0.5
        t[yy, ix] = rng.normal(0, 1)
holes = np.clip(noise(1.6) - 1.7, 0, 1.2) * (blur(rng.random((T, T)), 30) > 0.5)
c = 0.5 * (1 + 0.055 * t + 0.06 * fbm(50) + 0.02 * noise(0.8)) * (0.62 + 0.38 * h) * (1 - 0.35 * holes)
pose(
    "walls",
    "stone",
    np.dstack([c * 1.015, c, c * 0.97]),
    add(slope(h, 2.2), slope(-holes * 2 + 0.12 * noise(1.2) + 0.35 * fbm(20), 0.8)),
    0.86 + 0.1 * holes,
)
# Louvers: slats tilted every 5 cm, faded paint (0.8 m wide)
y = (np.arange(T) / 64.0) % 1
p = np.where(y < 0.82, y / 0.82, 1 - (y - 0.82) / 0.18)
h = np.repeat(p[:, None], T, 1) * 12
c = 0.5 * (0.5 + 0.62 * np.repeat(p[:, None], T, 1)) * (1 + 0.05 * fbm(60))
pose("walls", "louver", gr(c), slope(h + 0.5 * noise(2), 0.5), 0.55 + 0.06 * fbm(20))
n = relief(W + "corrugated_metal/corrugated_metal_normal.jpg")
b = neutral(load_image(W + "corrugated_metal/corrugated_metal_base_color.jpg"))
pose(
    "walls",
    "cladding",
    np.rot90(0.5 + (b - 0.5) * 0.75).copy(),
    np.rot90(n)[..., [1, 0, 2]] * [-1, 1, 1],
    0.45 + 0.3 * load_image(W + "corrugated_metal/corrugated_metal_roughness.jpg", True),
)

# Millstone: irregular, pitted rubble with wide light joints (2 m wide)
sg = np.random.default_rng(41)
nx, ny = 9, 13
gx, gy = np.meshgrid(np.arange(nx), np.arange(ny))
ps = np.stack(
    [
        ((gx + 0.5 * (gy % 2) + sg.uniform(-0.34, 0.34, gx.shape)) / nx * T) % T,
        ((gy + sg.uniform(-0.3, 0.3, gx.shape)) / ny * T) % T,
    ],
    -1,
).reshape(-1, 2)
yy, xx = np.mgrid[0:T, 0:T].astype(np.float32)
xx, yy = xx + 13 * noise(28) + 5 * noise(8), yy + 11 * noise(26) + 5 * noise(7)
d1 = np.full((T, T), 1e9)
d2 = d1.copy()
bare = np.zeros((T, T), int)
for k, (a, b) in enumerate(ps):
    dx, dy = np.abs(xx - a) % T, np.abs(yy - b) % T
    d = np.hypot(np.minimum(dx, T - dx) * 0.82, np.minimum(dy, T - dy) * 1.18)
    m = d < d1
    d2 = np.where(m, d1, np.minimum(d2, d))
    bare[m] = k
    d1 = np.minimum(d1, d)
bo = d2 - d1
ma = np.clip((bo - 7) / 9, 0, 1)
ma = ma * ma * (3 - 2 * ma)
te = sg.normal(0, 1, (len(ps), 3))
tr = np.clip(noise(2.2) - 1.05, 0, 1.6) * ma
h = ma * (9 + 2.2 * te[bare, 0]) + ma * 2.2 * fbm(24) - tr * 5 + (1 - ma) * 0.5 * noise(1.5)
l = 0.5 * (1 + 0.17 * te[bare, 0] + 0.10 * fbm(16) + 0.05 * noise(1.0)) * (1 - 0.55 * np.clip(tr, 0, 1))
ro = np.clip(0.5 + 0.33 * te[bare, 1], 0, 1)
hue = np.dstack([l * (1.04 + 0.16 * ro), l * (1.01 - 0.06 * ro), l * (0.88 - 0.20 * ro + 0.03 * te[bare, 2])])
jo = 0.66 * (1 + 0.05 * fbm(30) + 0.05 * noise(1.0))
pose(
    "walls",
    "millstone",
    hue * ma[..., None] + np.dstack([jo * 0.98, jo, jo * 1.02]) * (1 - ma[..., None]),
    slope(blur(h, 0.7), 0.55),
    0.92 - 0.05 * ma,
)
# ---- Grounds: true colors
from scipy.spatial import cKDTree


def grains(
    stride, game, g
):  # periodic aggregate computed twice as fine: index of each grain and distance to its edge, in sheet pixels
    r = np.random.default_rng(g)
    n = round(T / stride)
    s = 2 * T / n
    gx, gy = np.meshgrid(np.arange(n), np.arange(n))
    p = np.stack(
        [(gx + 0.5 * (gy % 2) + 0.5 + r.uniform(-game, game, gx.shape)) * s, (gy + 0.5 + r.uniform(-game, game, gx.shape)) * s],
        -1,
    ).reshape(-1, 2) % (2 * T)
    y, x = np.mgrid[0 : 2 * T, 0 : 2 * T].astype(np.float32)
    d, k = cKDTree(p, boxsize=2 * T).query(np.dstack([x, y]).reshape(-1, 2), 2, workers=-1)
    return k[:, 0].reshape(2 * T, 2 * T), ((d[:, 1] - d[:, 0]) / 2).reshape(2 * T, 2 * T), len(p), r


def half(a):
    return cv2.resize(np.ascontiguousarray(a, dtype=np.float32), (T, T), interpolation=cv2.INTER_AREA).astype(np.float64)


def smooth(a, b, x):
    x = np.clip((x - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)


broad = lambda a: cv2.resize(a.astype(np.float32), (2 * T, 2 * T), interpolation=cv2.INTER_LINEAR)


def asphaltCoat(thick, fine, part, palette, binder, wear, g):
    """Exposed aggregate surface: coarse grains more or less sunk in a mortar of small grains, dark binder in the hollows. `palette`: random brightness values, [brightness, weight, tint]."""
    k, d, n, r = grains(thick, 0.42, g)
    k2, d2, n2, r2 = grains(fine, 0.45, g + 1)
    us = broad(wear)
    lvl = r.random(n)[k]
    pr = (lvl < part * (1 + 0.16 * us)).astype(np.float64)
    edge = smooth(0.25, 1.5, d + (r.random(n)[k] - 0.5) * 1.1) * pr
    w = np.array([q[1] for q in palette], float)
    ch = r.choice(len(palette), n, p=w / w.sum())
    cl = (np.array([q[0] for q in palette])[ch] * r.uniform(0.82, 1.2, n))[k]
    te = np.array([q[2] for q in palette])[ch][k]
    c2 = binder * (1 + 1.5 * r2.random(n2)[k2] ** 2.2 * smooth(0.1, 0.8, d2))
    face = r.uniform(-1, 1, (n, 2))[k]
    yy, xx = np.mgrid[0 : 2 * T, 0 : 2 * T]
    h = (
        edge * (1.1 + 0.9 * r.random(n)[k] + 0.35 * np.minimum(d, 2.4))
        + 0.30 * smooth(0, 1.0, d2) * (1 - edge)
        + 0.05 * broad(noise(0.8))
    )
    c = c2 * (1 - edge) + cl * edge * (0.80 + 0.20 * smooth(0.5, 2.6, d))
    c = c[..., None] * (1 + (te - 1) * edge[..., None])
    nx = half(face[..., 0] * edge * 0.16)
    ny = half(face[..., 1] * edge * 0.16)
    return np.dstack([half(c[..., q]) for q in range(3)]), half(h), half(edge), np.dstack([nx, ny, np.zeros((T, T))])


N1 = np.ones(3)
BROWN, ROSETTE, BLUE = np.array([1.12, 1.0, 0.82]), np.array([1.10, 0.98, 0.92]), np.array([0.95, 1.0, 1.06])
u = fbm(150, 5, 0.6)
c, h, b, f = asphaltCoat(
    6.0,
    2.6,
    0.74,
    [(0.062, 26, BLUE), (0.095, 30, N1), (0.135, 20, N1), (0.19, 11, BROWN), (0.27, 7, N1), (0.36, 3, ROSETTE)],
    0.030,
    u,
    501,
)
c *= (1 + 0.06 * u)[..., None]
c *= 0.085 / c.mean()
n = slope(h, 0.85)
n = add(n, f)
pose("grounds", "tarmac", c, n, 0.90 - 0.26 * b * np.clip(0.62 + 0.35 * u, 0.2, 1))
u = fbm(120, 5, 0.6)
c, h, b, f = asphaltCoat(
    5.2,
    2.2,
    0.40,
    [(0.12, 26, N1), (0.16, 26, BROWN), (0.21, 18, N1), (0.28, 10, ROSETTE), (0.36, 5, N1), (0.075, 15, BLUE)],
    0.072,
    u * 0.6,
    603,
)
c *= (1 + 0.10 * u)[..., None]
c *= 0.150 / c.mean()
n = add(slope(h, 0.55), f, 0.6)
pose("grounds", "asphalt", c * [1.02, 1.0, 0.965], n, 0.90 - 0.16 * b)


def upper(f, x0, z0, l, px, h0=1.75):  # top view straightened from a 360° photo, corner (x0, z0) in meters around the camera
    im = cv2.imread(PH + f)[..., ::-1] / 255.0
    H, L = im.shape[:2]
    m = int(l * px)
    y, x = np.mgrid[0:m, 0:m]
    X, Z = x0 + x / px, z0 - y / px
    mx = ((np.arctan2(X, Z) / (2 * np.pi) + 0.5) * L).astype(np.float32)
    my = ((0.5 + np.arctan2(h0, np.hypot(X, Z)) / np.pi) * H).astype(np.float32)
    return np.clip(cv2.remap(im.astype(np.float32), mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP), 0, 1)


def flat(im, s):
    l = lin(im)
    g = l.mean(2)
    return np.clip(l * (np.median(g) / nd.gaussian_filter(g, s, mode="nearest"))[..., None], 0, 1)


def junction(im, r):  # seamless tile: r pixels of overlap, cut where both edges look alike
    for _ in range(2):
        a, b = im[:, :r], im[:, -r:]
        e = ((a - b) ** 2).sum(2)
        e = nd.gaussian_filter(e, 1.5)
        m = e.copy()
        for i in range(1, len(m)):
            p = np.pad(m[i - 1], 2, constant_values=9e9)
            m[i] += np.min([p[k : k + r] for k in range(5)], 0)
        j = int(m[-1].argmin())
        mk = np.zeros((len(m), r))
        for i in range(len(m) - 1, -1, -1):
            mk[i, :j] = 1
            if i:
                k0 = max(0, j - 2)
                j = k0 + int(m[i - 1, k0 : j + 3].argmin())
        mk = nd.gaussian_filter(mk, 1.6)[..., None]
        im = np.concatenate([b * mk + a * (1 - mk), im[:, r:-r]], 1)
        im = im.transpose(1, 0, 2)
    return im


end = fbm(6, 4, 0.7)
b = upper("2026-09-29_907826fe.jpg", -1.05, 2.43, 1.06, 420)
b = cv2.resize(junction(flat(b, 70), 80), (T, T), interpolation=cv2.INTER_CUBIC)
cg, hg, bg_, fg = asphaltCoat(
    6.0,
    2.4,
    0.30,
    [(0.20, 24, BROWN), (0.26, 24, N1), (0.33, 22, N1), (0.42, 14, BROWN), (0.15, 12, BLUE), (0.52, 4, N1)],
    0.235,
    fbm(110, 5, 0.6),
    707,
)
po = np.clip(noise(1.7) - 2.05, 0, 1.2)
b = np.clip(b * (cg / cg.mean((0, 1))) ** 0.75 * (1 - 0.55 * po)[..., None] * (1 + gr(0.03 * noise(0.8) + 0.02 * end)), 0, 1)
b *= 0.30 / b.mean()
pose(
    "grounds",
    "concrete",
    b,
    add(slope(hg * 0.35 - po * 1.6 + 0.5 * end + cav(blur(b.mean(2), 2), 12) * 0.4, 0.40), fg, 0.35),
    0.88 - 0.10 * bg_ + 0.02 * end,
)
b = upper("2026-09-29_907826fe.jpg", 1.2, 1.2, 2.25, 340)
b = cv2.resize(junction(flat(b, 130), 100), (T, T), interpolation=cv2.INTER_CUBIC)
g = b.mean(2)
h = np.clip(cav(blur(g, 2.2), 26), -2, 1.1)
b = np.clip(b * (1 + gr(0.06 * noise(0.9) + 0.035 * end)), 0, 1)
b *= 0.185 / b.mean()
pose("grounds", "cobbles", b, add(slope(blur(h, 1.4), 2.6), slope(noise(1.2) * 0.4 + end * 0.5, 0.16)), 0.8 - 0.07 * h)
b = lin(load_image(W + "grass/grass_mossy_base_color.jpg"))
m = lin(load_image(W + "grass/grass_maintained_base_color.jpg"))
b = 0.62 * b + 0.38 * m * [0.8, 0.72, 0.62]
pose("grounds", "grass", b * 0.95, relief(W + "grass/grass_mossy_normal.jpg"), np.full((T, T), 0.95))
b = lin(load_image(W + "soil/braun_soil_base_color.jpg"))
pose(
    "grounds",
    "soil",
    b * 1.1,
    relief(W + "soil/braun_soil_normal.jpg"),
    0.7 + 0.28 * load_image(W + "soil/braun_soil_roughness.jpg", True),
)
g = noise(1.5)
k = np.digitize(g, [-1.1, -0.2, 0.8, 1.7])
c = np.array([0.07, 0.24, 0.34, 0.43, 0.52])[k]
c = blur(c, 0.7) * (1 + 0.05 * fbm(60))
pose(
    "grounds",
    "granite",
    np.dstack([c, c * 0.985, c * 0.96]),
    add(slope(0.5 * noise(1.6), 0.2), slope(fbm(30), 0.35)),
    0.72 + 0.03 * noise(3),
)
d = 256
yy, xx = np.mgrid[0:T, 0:T]
e = np.minimum(np.minimum(xx % d, d - 1 - xx % d), np.minimum(yy % d, d - 1 - yy % d))
jt = np.clip(e / 4.0, 0, 1)
u = rng.normal(0, 1, (4, 4))[yy // d, xx // d]
c = 0.29 * (1 + 0.06 * u + 0.06 * fbm(60) + 0.05 * noise(0.9)) * (0.5 + 0.5 * jt)
pose(
    "grounds",
    "slabs",
    np.dstack([c * 1.03, c, c * 0.94]),
    add(slope(jt, 1.5), slope(0.4 * noise(1.0) + end * 0.4, 0.2)),
    0.82 + 0.04 * end,
)

from PIL import Image


def write(name, im, q):
    Image.fromarray(np.round(np.clip(im, 0, 1) * 255).astype(np.uint8)).save(OUT + name + ".webp", quality=q, method=6)


for pl, l in layers.items():
    write(pl + "-color", np.vstack([srgb(c) for _, c, _, _ in l]), 84)
    write(pl + "-relief", np.vstack([np.dstack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, r]) for _, _, n, r in l]), 88)
    print(pl, [a for a, *_ in l])
# ---- Wear: R vertical streaks, G wide stains, B cracks
co = nd.gaussian_filter(rng.standard_normal((T, T)), (46, 1.7), mode="wrap")
co = co / co.std() * 0.6 + noise(16) * 0.5 + nd.gaussian_filter(rng.standard_normal((T, T)), (90, 6), mode="wrap") * 14
pts = rng.uniform(0, T, (46, 2))
P = np.vstack([pts + [a * T, b * T] for a in (-1, 0, 1) for b in (-1, 0, 1)])
wx, wy = noise(22) * 16 + noise(5) * 3.2, noise(22) * 16 + noise(5) * 3.2
dd, _ = cKDTree(P).query(np.dstack([xx + wx, yy + wy]).reshape(-1, 2), 2)
fi = np.exp(-(((dd[:, 1] - dd[:, 0]) / 1.5) ** 1.1)).reshape(T, T) * np.clip(noise(60) * 0.9 + 0.1, 0, 1)
write(
    "wear",
    np.dstack([np.clip(0.5 + 0.19 * co / co.std(), 0, 1), np.clip(0.5 + 0.2 * fbm(130, 7, 0.62), 0, 1), np.clip(fi, 0, 1)]),
    86,
)
