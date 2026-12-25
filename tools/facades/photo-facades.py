"""Straightens facades taken from 360° street photos (Panoramax, open license) and derives color and relief.
Usage: python3 tools/facades/photo-facades.py zones/<zone> public/zones/<zone>
Each entry of photo-facades.json gives the view (yaw, pitch, field of view, width, height) and four points [px, py, u, v]: u along the wall, v above the ground, in meters.
"""

import json
import math
import sys

import cv2
import numpy as np
from PIL import Image

R, S = sys.argv[1], sys.argv[2]
PX = 104


def view(img, yaw, pitch, fov, w, h):
    f = w / 2 / math.tan(math.radians(fov) / 2)
    x, y = np.meshgrid(np.arange(w) - w / 2, np.arange(h) - h / 2)
    v = np.stack([x, y, np.full_like(x, f, dtype=float)], -1).astype(np.float32)
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    p = math.radians(pitch)
    Y = v[..., 1] * math.cos(p) - v[..., 2] * math.sin(p)
    Z = v[..., 1] * math.sin(p) + v[..., 2] * math.cos(p)
    lon = np.arctan2(v[..., 0], Z) + math.radians(yaw)
    lat = np.arcsin(np.clip(Y, -1, 1))
    H, W = img.shape[:2]
    return cv2.remap(
        img,
        ((lon / (2 * np.pi) + 0.5) % 1 * W).astype(np.float32),
        ((lat / np.pi + 0.5) * H).astype(np.float32),
        cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_WRAP,
    )


for d in json.load(open(f"{R}/photo-facades.json")):
    yaw, pitch, fov, w, h = d["view"]
    k = 2
    a = view(cv2.imread(f"{R}/{d['photo']}"), yaw, pitch, fov, w * k, h * k)
    P = np.float32([[p[0] * k, p[1] * k] for p in d["points"]])
    Q = np.float32([[p[2] * PX, (d["h"] - p[3]) * PX] for p in d["points"]])
    b = cv2.warpPerspective(a, cv2.getPerspectiveTransform(P, Q), (int(d["l"] * PX), int(d["h"] * PX)), flags=cv2.INTER_CUBIC)
    # Camera sharpening removed: halos and ripples around outlines, stretched where the wall recedes; the fine texture is added back by the facade shader
    d1 = cv2.fastNlMeansDenoisingColored(b, None, 14, 10, 7, 25)
    d2 = cv2.edgePreservingFilter(cv2.fastNlMeansDenoisingColored(b, None, 26, 14, 9, 31), flags=1, sigma_s=14, sigma_r=0.32)
    W_ = b.shape[1]
    t = np.clip((np.arange(W_) / W_ - 0.42) / 0.34, 0, 1)[None, :, None]
    d1 = d1 * 0.45 + b * 0.55
    o = b.astype(np.float32)
    b = (d1 * (1 - t) + d2 * t).astype(np.float32)
    # Where the wall recedes too much to show its bricks, their pattern is taken from a neighboring stretch seen head-on
    for x0, y0, x1, y1, X0, Y0, X1, Y1 in d.get("bricks", []):
        m = o[y0:y1, x0:x1]
        m = m - cv2.GaussianBlur(m, (0, 0), 7)
        m = np.concatenate([m, m[:, ::-1]], 1)
        m = np.concatenate([m, m[::-1]], 0)
        h_, l_ = Y1 - Y0, X1 - X0
        m = np.tile(m, (h_ // m.shape[0] + 1, l_ // m.shape[1] + 1, 1))[:h_, :l_]
        p = np.minimum(
            1,
            np.minimum(
                np.minimum(np.arange(l_), np.arange(l_)[::-1])[None] / 14,
                np.minimum(np.arange(h_), np.arange(h_)[::-1])[:, None] / 10,
            ),
        )[..., None]
        b[Y0:Y1, X0:X1] += m * p * 0.8
    b = np.clip(b, 0, 255) / 255
    g = b**2.2
    # Daylight removed: white paint is white again everywhere, dirt stays
    L = g.max(2)
    top = cv2.dilate(cv2.GaussianBlur(L, (0, 0), 3), np.ones((61, 61)))
    top = cv2.GaussianBlur(top, (0, 0), 70) * 0.75 + top.mean() * 0.25
    white = np.median(g[L > np.percentile(L, 70)], 0)
    white /= white.max()
    al = g / top[..., None] / white * np.array([0.62, 0.655, 0.67])
    al = np.clip(al, 0.012, 0.82)
    n = cv2.GaussianBlur(al.mean(2).astype(np.float32), (0, 0), 0.8)
    r = n - cv2.GaussianBlur(n, (0, 0), 9)
    r = np.clip(r / (r.std() * 3), -1, 1)
    gx, gy = cv2.Sobel(r, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(r, cv2.CV_32F, 0, 1, ksize=3)
    N = np.dstack([-gx * 0.55, gy * 0.55, np.ones_like(gx)])
    N /= np.linalg.norm(N, axis=2, keepdims=True)
    Image.fromarray((np.clip(al, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)[..., ::-1]).save(
        f"{S}/{d['f']}.webp", quality=84, method=6
    )
    Image.fromarray(((N * 0.5 + 0.5) * 255).astype(np.uint8)).save(f"{S}/{d['f']}-relief.webp", quality=80, method=6)
    print(d["f"], b.shape)
