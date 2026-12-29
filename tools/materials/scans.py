"""Replaces some layers of the sheets walls-* and grounds-* by photographed surfaces, free of rights (CC0): same size, same brightness.
Sources: Poly Haven (dl.polyhaven.org) and ambientCG (ambientcg.com). Downloaded once in cache/scans, never published as such.
Run it on the sheets of `materials.py`, then compress each one: python3 tools/materials/scans.py cache/materials, then npx tsx tools/materials/compress.ts cache/materials/walls-color.webp public/materials/walls-color.ktx2 --layers 10
"""

import io
import os
import sys
import urllib.request
import zipfile

import numpy as np
from PIL import Image
from scipy import ndimage as nd

SIDE = 1024
CACHE = "cache/scans/"
OUT = sys.argv[1] + "/"
LUMA = np.array([0.3, 0.6, 0.1])


def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)


def download(url):
    request = urllib.request.Request(url, headers={"User-Agent": "lafrance3d (open source)"})
    with urllib.request.urlopen(request, timeout=180) as r:
        return r.read()


def scan(name):
    """Color (linear), relief (y up) and roughness of a surface; ambientCG names start with a capital letter."""
    folder = CACHE + name
    if not os.path.isdir(folder):
        os.makedirs(folder)
        if name[0].isupper():
            with zipfile.ZipFile(io.BytesIO(download(f"https://ambientcg.com/get?file={name}_1K-JPG.zip"))) as z:
                for part, end in (("color", "_Color.jpg"), ("relief", "_NormalGL.jpg"), ("rough", "_Roughness.jpg")):
                    found = [f for f in z.namelist() if f.endswith(end)]
                    if found:
                        with open(f"{folder}/{part}.jpg", "wb") as f:
                            f.write(z.read(found[0]))
        else:
            for part, end in (("color", "diff"), ("relief", "nor_gl"), ("rough", "rough")):
                url = f"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/{name}/{name}_{end}_1k.jpg"
                with open(f"{folder}/{part}.jpg", "wb") as f:
                    f.write(download(url))

    def image(part):
        path = f"{folder}/{part}.jpg"
        if not os.path.exists(path):
            return None
        im = Image.open(path).convert("RGB").resize((SIDE, SIDE), Image.LANCZOS)
        return np.asarray(im, dtype=np.float32) / 255

    rough = image("rough")
    return lin(image("color")), image("relief"), None if rough is None else rough.mean(2)


def even(c, share):
    """Takes away the wide stains, which the eye finds again at each repetition; `share` of them, from 0 to 1."""
    g = c @ LUMA
    wide = nd.gaussian_filter(g, 150, mode="wrap")
    return c * (((g.mean() / wide) ** share)[..., None])


# sheet, layer, scan, hue kept, wide stains removed, strength of the relief
LAYERS = [
    ("grounds", 0, "Asphalt031", 0.6, 0.8, 1.0),
    ("grounds", 1, "asphalt_04", 0.6, 0.6, 0.9),
    ("grounds", 4, "Grass004", 0.8, 0.8, 1.0),
    ("grounds", 5, "Ground106", 0.8, 0.7, 0.9),
    ("grounds", 6, "Granite005B", 0.35, 0.8, 1.0),
    ("grounds", 7, "pavement_04", 0.3, 0.7, 1.0),
    ("walls", 0, "white_stucco_02", 0.4, 0.8, 1.0),
    ("walls", 1, "painted_plaster_wall", 0.4, 0.6, 1.0),
    ("walls", 2, "Concrete034", 0.4, 0.5, 1.0),
    ("walls", 3, "concrete_wall_008", 0.4, 0.7, 1.0),
    ("walls", 4, "red_brick_03", 0.9, 0.8, 1.0),
    ("walls", 5, "sandstone_blocks_08", 0.35, 0.8, 1.0),
    ("walls", 8, "rock_wall_12", 0.6, 0.8, 1.0),
    ("walls", 9, "yellow_stone_wall", 0.8, 0.8, 1.0),
]

for sheet in ("grounds", "walls"):
    color, relief = (np.asarray(Image.open(f"{OUT}{sheet}-{k}.webp").convert("RGB"), dtype=np.float32) / 255 for k in ("color", "relief"))
    color, relief = color.copy(), relief.copy()
    for _, k, name, hue, share, strength in (row for row in LAYERS if row[0] == sheet):
        rows = slice(k * SIDE, (k + 1) * SIDE)
        if len(color) == k * SIDE:
            # A new layer starts with the brightness and the gloss of the last one.
            color, relief = (np.concatenate([sheet_, sheet_[-SIDE:]]) for sheet_ in (color, relief))
        c, n, r = scan(name)
        # The shaders expect the average brightness of each layer: the photo only brings its grain, its stains and its hue.
        wanted = float((lin(color[rows]) @ LUMA).mean())
        c = even(c, share)
        g = (c @ LUMA)[..., None]
        c = g + (c - g) * hue
        c *= wanted / float((c @ LUMA).mean())
        color[rows] = srgb(np.clip(c, 0, 1))
        relief[rows, :, 0:2] = np.clip((n[..., 0:2] - 0.5) * strength + 0.5, 0, 1)
        if r is not None:
            # Same average roughness too: wet nights and reflections were tuned with it.
            relief[rows, :, 2] = np.clip(r - r.mean() + relief[rows, :, 2].mean(), 0.05, 1)
        print(sheet, k, name, "contrast", round(float((c @ LUMA).std() / wanted), 2))
    for k, im, q in (("color", color, 84), ("relief", relief, 88)):
        Image.fromarray(np.round(im * 255).astype(np.uint8)).save(f"{OUT}{sheet}-{k}.webp", quality=q, method=6)
