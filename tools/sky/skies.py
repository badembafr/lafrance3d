"""Computes the four skies of the project and stores them in public/materials/sky-*.webp (compressed color: e = sqrt(c / (c + 1.2))).
Usage: gcc -O3 -march=native -ffast-math -fopenmp tools/sky/sky.c -o /tmp/sky -lm && python3 tools/sky/skies.py /tmp/sky public/materials
"""

import os
import subprocess
import sys
import tempfile

import cv2
import numpy as np
from PIL import Image

EX, O = sys.argv[1], sys.argv[2] + "/"
L, H = 8192, 2048
alone = sys.argv[3:]
for name, el, az, co, g, n in (
    ("morning", 30, 95, 0.12, 35, 0),
    ("golden", 10, -120, 0.10, 20, 0),
    ("day", 37, -48, 0.10, 28, 0),
    ("night", 42, 60, 0.42, 12, 1),
):
    if alone and name not in alone:
        continue
    f = tempfile.mktemp()
    subprocess.run([EX, f, str(L), str(H), str(el), str(az), str(co), str(g), str(n)], check=True, stderr=subprocess.DEVNULL)
    a = np.fromfile(f, np.float32).reshape(H, L, 4)[::-1]
    os.remove(f)
    if n:  # overcast night: cloud undersides lit by the city, thicker or thinner from place to place
        rng = np.random.default_rng(5)
        T = 1024
        b = np.zeros((T, T), np.float32)
        for k in range(1, 8):
            q = cv2.resize(
                np.pad(rng.standard_normal((2**k * 2, 2**k * 2)).astype(np.float32), 2, mode="wrap"),
                None,
                fx=T / (2**k * 2),
                fy=T / (2**k * 2),
                interpolation=cv2.INTER_CUBIC,
            )
            m = (q.shape[0] - T) // 2
            b += q[m : m + T, m : m + T] * 0.62**k
        b = (b - b.mean()) / b.std()
        ele = (np.pi / 2) * (((np.arange(H) + 0.5)[::-1] / H) ** 1.7)
        taz = (np.arange(L) + 0.5) / L * 2 * np.pi
        d = np.minimum(1 / np.tan(np.maximum(ele, 0.02)), 30)[:, None]
        mx = (d * np.sin(taz)[None] * 210 + 300).astype(np.float32) % T
        my = (d * np.cos(taz)[None] * 210 + 500).astype(np.float32) % T
        f = 1 / (1 + np.exp(-1.5 * cv2.remap(b, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)))
        f = 1 + (0.30 + 1.25 * f - 1) * np.clip(np.sin(ele) * 5, 0, 1)[:, None]
        grey = a[..., :3].mean(-1, keepdims=True)
        a[..., :3] = (
            (grey * 0.55 + a[..., :3] * 0.45) * np.array([0.86, 0.90, 1.10], np.float32) * f[..., None].astype(np.float32)
        )
    a = cv2.GaussianBlur(np.concatenate([a[:, -8:], a, a[:, :8]], 1), (0, 0), 0.8)[:, 8:-8]
    c = np.clip(a[..., :3], 0, None)
    e = np.sqrt(c / (c + 1.2))
    rng = np.random.default_rng(1)
    im = e * 255 + rng.uniform(-0.5, 0.5, (H, L, 1))
    v = 1 - (el / 90) ** (1 / 1.7)
    y, x = int(v * H), int((az % 360) / 360 * L)
    print(
        name,
        "horizon",
        a[-160:-80, :, :3].mean((0, 1)).round(3),
        "zenith",
        a[:80, :, :3].mean((0, 1)).round(3),
        "average",
        a[..., :3].mean((0, 1)).round(3),
        "transparence au soleil",
        a[max(0, y - 6) : y + 6, max(0, x - 6) : x + 6, 3].mean().round(3),
    )
    Image.fromarray(np.round(np.clip(im, 0, 255)).astype(np.uint8)).save(O + f"sky-{name}.webp", quality=86, method=5)
    Image.open(O + f"sky-{name}.webp").resize((3072, 768), Image.LANCZOS).save(O + f"sky-{name}-small.webp", quality=86, method=6)  # for phones
    print(os.path.getsize(O + f"sky-{name}.webp") // 1000, "KB")
