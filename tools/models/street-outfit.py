"""Dresses the player: puffer vest over a gray hoodie, dark cargo pants, white sneakers. Original design, no brand.
Repaints the clothes sheets of `walker` and `cyclist`, and gives the vest its thickness in public/models/people.json.
Run it once, after people.py and simplify-people.ts. Usage: python3 -I tools/models/street-outfit.py public
"""

import base64
import json
import sys

import cv2
import numpy as np
from PIL import Image

PUBLIC = sys.argv[1] + "/"
SHEET = 1024
CLOTHES = 512
#: One tube of the vest, in meters, and how thick it is.
TUBE, PUFF, LINING = 0.078, 0.014, 0.011
VEST, HOODIE, PANTS = np.array([0.050, 0.052, 0.058]), np.array([0.47, 0.48, 0.50]), np.array([0.125, 0.130, 0.135])
WHITE = np.array([0.86, 0.86, 0.84])

library = json.load(open(PUBLIC + "models/people.json"))
people = library["people"]


def read(g, key, kind, width):
    return np.frombuffer(base64.b64decode(g[key]), kind).reshape(-1, width)


def text(a, kind):
    return base64.b64encode(np.ascontiguousarray(a.astype(kind)).tobytes()).decode()


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def raster(tris, at, values, size):
    """Paints on the sheet what is known at the corners of the triangles: here, where each pixel is on the body."""
    out = np.full((size, size, values.shape[1]), np.nan, np.float32)
    for t in tris:
        q = at[t]
        x0, y0 = np.floor(q.min(0)).astype(int) - 1
        x1, y1 = np.ceil(q.max(0)).astype(int) + 2
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, size), min(y1, size)
        if x1 <= x0 or y1 <= y0:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1] + 0.5
        (ax, ay), (bx, by), (cx, cy) = q
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-9:
            continue
        a = ((by - cy) * (xx - cx) + (cx - bx) * (yy - cy)) / d
        b = ((cy - ay) * (xx - cx) + (ax - cx) * (yy - cy)) / d
        c = 1 - a - b
        ok = (a > -0.12) & (b > -0.12) & (c > -0.12)
        v = a[..., None] * values[t[0]] + b[..., None] * values[t[1]] + c[..., None] * values[t[2]]
        window = out[y0:y1, x0:x1]
        window[ok] = v[ok]
    return out


def tubes(y):
    """Height of the padding: 0 on a seam, 1 in the middle of a tube."""
    t = np.mod(y / TUBE, 1)
    return np.power(np.clip(np.sin(np.pi * t), 0, 1), 0.62)


def rosette(z, y, r):
    """Small rose window, the mark of the project: 1 where it is drawn. `z`, `y`: position from its center, `r`: radius."""
    d, a = np.hypot(z, y) / r, np.arctan2(y, z)
    line = lambda v, w: np.clip(1.4 - np.abs(v) / w, 0, 1)
    petals = np.abs(np.cos(a * 4)) * 0.62 + 0.2
    return np.clip(line(d - 0.95, 0.05) + line(d - petals, 0.055) * (d < 0.86) + (d < 0.13), 0, 1)


def noise(shape, sigma, seed):
    g = np.random.default_rng(seed).standard_normal(shape).astype(np.float32)
    q = cv2.GaussianBlur(g, (0, 0), sigma)
    return q / q.std()


def dress(name):
    g = people[name]
    pos = read(g, "p", "<i2", 3) / 32767 * g["e"]
    uv = read(g, "u", "<i2", 2) / 32767 * g["m"]
    normal = read(g, "n", "i1", 3) / 127
    joints, weights = read(g, "oi", "u1", 4).copy(), read(g, "ow", "u1", 4).copy()
    near, far = read(g, "i", "<u2", 3).astype(int), read(g, "i2", "<u2", 3).astype(int)
    px = np.stack([uv[:, 0] * SHEET, (1 - uv[:, 1]) * SHEET], 1)
    cloth = (px[:, 0] < CLOTHES) & (px[:, 1] < CLOTHES)
    legs = cloth & (px[:, 1] > 207) & (px[:, 0] < 392) & (pos[:, 1] < 1.1)
    vest = cloth & (px[:, 0] < 362) & (px[:, 1] < 207)
    sleeves = cloth & ~legs & ~vest

    # ---- The sheet: where every pixel is on the body, then its color and its relief.
    tris = near[cloth[near].all(1)]
    place = raster(tris, px, np.concatenate([pos, vest[:, None], legs[:, None], sleeves[:, None]], 1), CLOTHES)
    known = ~np.isnan(place[..., 0])
    where = np.nan_to_num(place)
    x, y, z = where[..., 0], where[..., 1], where[..., 2]
    on = lambda k: known & (where[..., k] > 0.5)
    sheet = np.asarray(Image.open(PUBLIC + f"materials/people/{name}.webp").convert("RGBA")).astype(np.float32) / 255
    relief = np.asarray(Image.open(PUBLIC + f"materials/people/{name}-relief.webp").convert("RGB")).astype(np.float32) / 255
    old = sheet[:CLOTHES, :CLOTHES, :3]
    light = old @ np.array([0.3, 0.59, 0.11], np.float32)
    color = np.zeros_like(old)
    height = np.zeros((CLOTHES, CLOTHES), np.float32)  # in meters
    fabric = np.ones((CLOTHES, CLOTHES), np.float32)  # 1: cloth, 0: shiny nylon

    # Hoodie: gray mix, ribbed cuffs.
    mix = 1 + 0.045 * noise(light.shape, 0.7, 1) + 0.02 * noise(light.shape, 2.2, 2)
    color[:] = HOODIE * mix[..., None]
    cuff = on(5) & (np.abs(z) > 0.505)
    color[cuff] *= 0.86
    height += np.where(cuff, 0.0012 * np.sin(x * 900) + 0.002, 0)

    # Vest: horizontal tubes, a yoke across the shoulders, a zip in front, the hoodie showing at the neck.
    front = x > 0.03
    yoke = smoothstep(1.415, 1.425, y)
    pad = tubes(y) * (1 - yoke) + yoke * 0.75
    pucker = noise(light.shape, 1.6, 3) * (1 - np.clip(pad, 0, 1)) + 0.35 * noise(light.shape, 3.5, 4)
    v = on(3)
    height = np.where(v, pad * PUFF * 0.85 + pucker * 0.0011, height)
    tone = (0.5 + 0.5 * pad) * (1 + 0.05 * noise(light.shape, 5, 5))
    color = np.where(v[..., None], VEST * tone[..., None], color)
    fabric = np.where(v, 0.0, fabric)
    collar = v & front & (np.abs(z) < np.clip((y - 1.43) * 0.62, 0, 1))
    color = np.where(collar[..., None], HOODIE * 0.92 * mix[..., None], color)
    fabric = np.where(collar, 1.0, fabric)
    height = np.where(collar, 0, height)
    zip_ = v & front & ~collar & (np.abs(z) < 0.007)
    color = np.where(zip_[..., None], (np.where(np.mod(y * 260, 1) < 0.5, 0.33, 0.1) * np.ones(3)[:, None, None]).transpose(1, 2, 0), color)
    for middle, high, radius, side in ((0.0, 1.475, 0.050, ~front), (-0.085, 1.33, 0.017, front)):
        mark = rosette(z - middle, y - high, radius) * (v & side)
        color = color * (1 - mark[..., None] * 0.92) + WHITE * mark[..., None] * 0.92

    # Cargo pants: the seams of the old jeans stay, their fading goes, and each thigh gets a pocket with a flap.
    p = on(4)
    seams = light / (cv2.GaussianBlur(light, (0, 0), 14) + 1e-3)
    twill = 1 + 0.05 * noise(light.shape, 0.6, 6)
    color = np.where(p[..., None], PANTS * (np.clip(seams, 0.55, 1.5) ** 1.3 * twill)[..., None], color)
    outside = np.abs(z) > 0.135 + 0.16 * np.clip(y - 0.55, 0, 0.2)
    box = np.maximum(np.abs(x - 0.012) / 0.066, np.abs(y - 0.60) / 0.088)
    flap = np.maximum(np.abs(x - 0.012) / 0.070, np.abs(y - 0.675) / 0.024)
    pocket = p & outside
    height = np.where(pocket & (box < 1), 0.0042, height)
    height = np.where(pocket & (flap < 1), 0.0075, height)
    line = pocket & ((np.abs(box - 0.93) < 0.022) | (np.abs(flap - 0.86) < 0.07))
    color = np.where((pocket & (flap < 1))[..., None], color * 1.12, color)
    color = np.where(line[..., None], color * 0.62, color)
    hem = p & (y < 0.135)
    height = np.where(hem, 0.0016 * np.sin(np.arctan2(z - np.sign(z) * 0.13, x - 0.01) * 38), height)

    # What lies around each piece repeats its border: no old blue shows at the seams, even from afar.
    hole = (~known).astype(np.uint8)
    painted = np.round(np.clip(color, 0, 1) * 255).astype(np.uint8)
    painted = cv2.inpaint(painted, hole, 3, cv2.INPAINT_TELEA) if hole.any() else painted
    sheet[:CLOTHES, :CLOTHES, :3] = painted / 255
    sheet[:CLOTHES, :CLOTHES, 3] = 1

    # White sneakers with a light gray lining.
    shoes = sheet[856:1024, 0:168, :3]
    grain = shoes @ np.array([0.3, 0.59, 0.11], np.float32)
    detail = grain / (cv2.GaussianBlur(grain, (0, 0), 5) + 0.05)
    base = 0.60 + 0.26 * smoothstep(0.12, 0.55, cv2.GaussianBlur(grain, (0, 0), 1.2))
    sheet[856:1024, 0:168, :3] = np.clip(base * np.clip(0.75 + 0.27 * detail, 0.6, 1.1), 0, 0.92)[..., None] * np.array([1, 1, 0.985])
    quality = dict(quality=90, method=6)
    Image.fromarray(np.round(np.clip(sheet, 0, 1) * 255).astype(np.uint8)).save(PUBLIC + f"materials/people/{name}.webp", **quality)

    # Relief: folds of the old cloth, weaker under the padding, plus the new shapes.
    meters = 0.0031  # one pixel of the sheet
    whole = cv2.erode(known.astype(np.uint8), np.ones((5, 5))) > 0  # no slope toward the empty parts of the sheet
    gx, gy = np.gradient(height / meters, axis=1) * whole, np.gradient(height / meters, axis=0) * whole
    n = relief * 2 - 1
    keep = np.where(v & ~collar, 0.12, np.where(p, 1.0, 0.9))
    n = np.stack([n[..., 0] * keep - gx * 0.8, n[..., 1] * keep + gy * 0.8, np.ones_like(gx)], 2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    packed = np.concatenate([n * 0.5 + 0.5, fabric[..., None]], 2)
    # Fully transparent pixels would lose their color: the lowest value stays above zero.
    packed[..., 3] = 0.3 + 0.7 * packed[..., 3]
    Image.fromarray(np.round(np.clip(packed, 0, 1) * 255).astype(np.uint8)).save(
        PUBLIC + f"materials/people/{name}-relief.webp", exact=True, **quality
    )

    # ---- The shape: finer triangles for the vest, pushed outward, with a closed edge.
    P, N, U, I, W = [list(a) for a in (pos, normal, uv, joints.astype(int), weights.astype(float))]
    middle_of = {}

    def middle_point(a, b):
        key = (min(a, b), max(a, b))
        if key not in middle_of:
            middle_of[key] = len(P)
            P.append((P[a] + P[b]) / 2)
            m = N[a] + N[b]
            N.append(m / (np.linalg.norm(m) + 1e-9))
            U.append((U[a] + U[b]) / 2)
            sums = {}
            for k in (a, b):
                for joint, weight in zip(I[k], W[k]):
                    sums[joint] = sums.get(joint, 0) + weight / 2
            best = sorted(sums.items(), key=lambda q: -q[1])[:4] + [(0, 0)] * 4
            I.append(np.array([q[0] for q in best[:4]]))
            W.append(np.array([q[1] for q in best[:4]]))
        return middle_of[key]

    on_vest = vest[near].all(1)
    fine = []
    for a, b, c in near[on_vest]:
        ab, bc, ca = middle_point(a, b), middle_point(b, c), middle_point(c, a)
        fine += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
    P, N, U = np.array(P), np.array(N), np.array(U)
    moved = np.zeros(len(P), bool)
    moved[np.unique(fine)] = True
    # Points at the same place, on both sides of a seam, move together.
    place_of = {}
    same = np.array([place_of.setdefault(tuple(np.round(q * 2000).astype(int)), len(place_of)) for q in P])
    mean = np.zeros((len(place_of), 3))
    np.add.at(mean, same[moved], N[moved])
    mean /= np.linalg.norm(mean, axis=1, keepdims=True) + 1e-9
    edges = {}
    for a, b, c in fine:
        for i, j in ((a, b), (b, c), (c, a)):
            edges.setdefault((min(same[i], same[j]), max(same[i], same[j])), []).append((i, j))
    border = [q[0] for q in edges.values() if len(q) == 1]
    inner = P.copy()
    high = P[:, 1]
    soft = 1 - smoothstep(1.52, 1.58, high) * 0.7  # thinner at the neck
    out = (LINING + PUFF * (tubes(high) * (1 - smoothstep(1.415, 1.425, high)) + smoothstep(1.415, 1.425, high) * 0.75)) * soft
    P[moved] += mean[same[moved]] * out[moved, None]
    P, N, U, I, W = list(P), list(N), list(U), list(I), list(W)
    rim = []
    for i, j in border:
        first = len(P)
        side = np.cross(inner[j] - inner[i], mean[same[i]])
        side /= np.linalg.norm(side) + 1e-9
        for k, at in ((i, P[i]), (j, P[j]), (j, inner[j]), (i, inner[i])):
            P.append(np.array(at) - side * 0)
            N.append(side)
            U.append(U[k])
            I.append(I[k])
            W.append(W[k])
        rim += [(first, first + 1, first + 2), (first, first + 2, first + 3)]

    P, N, U, I, W = np.array(P), np.array(N), np.array(U), np.array(I), np.array(W)
    W = np.round(W / W.sum(1, keepdims=True) * 255)
    W[:, 0] += 255 - W.sum(1)
    triangles = np.concatenate([near[~on_vest], np.array(fine), np.array(rim)])
    assert len(P) < 65536
    extent = float(np.abs(P).max())
    g.update(
        e=extent,
        p=text(np.round(P / extent * 32767), "<i2"),
        n=text(np.round(N * 127), "i1"),
        u=text(np.round(U / g["m"] * 32767), "<i2"),
        oi=text(I, "u1"),
        ow=text(W, "u1"),
        i=text(triangles, "<u2"),
        i2=text(far, "<u2"),
    )
    print(f"{name}: {len(P)} vertices, {len(triangles)} triangles, {len(border)} edges closed")


for who in ("walker", "cyclist"):
    dress(who)
json.dump(library, open(PUBLIC + "models/people.json", "w"), separators=(",", ":"))
