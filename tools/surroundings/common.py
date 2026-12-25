"""Shared frame: north-west corner of the tile in the scene, 50 cm grid, district limits, folders."""

import json
import os
import struct

ZONE = os.environ["LAFRANCE3D_ZONE"]
TMP = os.environ["LAFRANCE3D_TMP"]
TILE = os.environ["LAFRANCE3D_TILE"]
os.makedirs(TMP, exist_ok=True)
SHEET = json.load(open(ZONE + "zone.json"))
OX, OY = SHEET["origin"]["x"], SHEET["origin"]["y"]
E = SHEET["bounds"]
FRAME = (E["xmin"] - OX, OY - E["ymax"], E["xmax"] - OX, OY - E["ymin"])
# Optional hand survey: basins [index of the gap, water level] and facades of the surroundings.
_r = os.environ["LAFRANCE3D_SURROUNDINGS_SURVEY"]
SURVEYS = json.load(open(_r)) if os.path.exists(_r) else {}
with open(TILE, "rb") as f:
    _x1, _x0, _y1, _y0 = struct.unpack("<4d", f.read(227)[179:211])
X0, Z0, N, P = round(_x0 - OX), round(OY - _y1), 2000, 0.5
# The same limits, as rows and columns of the grid.
COL0, ROW0, COL1, ROW1 = (int((v - o) / P) for v, o in zip(FRAME, (X0, Z0, X0, Z0)))
DISTRICT = (slice(ROW0, ROW1), slice(COL0, COL1))
