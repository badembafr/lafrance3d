# Reads the IGN LiDAR HD tile (1 km²) and moves it into scene coordinates.
import time

import laspy
import numpy as np
from common import *

t = time.time()
f = laspy.open(TILE)
las = f.read()
x = np.asarray(las.x) - OX
z = OY - np.asarray(las.y)
y = np.asarray(las.z)
c = np.asarray(las.classification).astype(np.uint8)
I = np.asarray(las.intensity).astype(np.uint16)
rn = np.asarray(las.return_number).astype(np.uint8)
np.savez(TMP + "pts.npz", x=x.astype(np.float32), z=z.astype(np.float32), y=y.astype(np.float32), c=c, I=I, r=rn)
print(len(x), time.time() - t)
u, n = np.unique(c, return_counts=True)
print(dict(zip(u.tolist(), n.tolist())))
print(np.percentile(I, [1, 10, 50, 90, 99]))
