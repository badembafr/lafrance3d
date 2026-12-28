"""Shared frame: one LiDAR HD tile, seen from above, in meters from its north-west corner (x to the east, z to the south); 50 cm grid, folders."""

import json
import os

TMP = os.environ["LAFRANCE3D_TMP"]
TILE = os.environ["LAFRANCE3D_TILE"]
OUTPUT = os.environ["LAFRANCE3D_OUTPUT_TILE"]
# Written by tile.ts: corner of the tile, tram and train tracks, what was surveyed by hand, and the district that teaches the color of the ground.
SHEET = json.load(open(TMP + "tile.json"))
OX, OY = SHEET["corner"]
N, P = 2000, 0.5
FRAME = tuple(SHEET["teacher"]["frame"])
TEACHER = SHEET["teacher"]["folder"] + "/"
# The same limits, as rows and columns of the grid.
COL0, ROW0, COL1, ROW1 = (int(v / P) for v in FRAME)
DISTRICT = (slice(ROW0, ROW1), slice(COL0, COL1))
