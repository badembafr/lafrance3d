# Ground and roof colors outside the zone, learned inside it from the aerial photo and the laser intensity.

import cv2

# Ground and roof colors outside the zone: learned inside it (IGN aerial photo) from the LiDAR intensity.
import numpy as np
from common import *
from sklearn.ensemble import ExtraTreesRegressor

d = np.load(TMP + "pts.npz")
x, z, y, c, I, rn = [d[k] for k in ("x", "z", "y", "c", "I", "r")]
i = np.clip(((x - X0) / P).astype(int), 0, N - 1)
j = np.clip(((z - Z0) / P).astype(int), 0, N - 1)
k = j * N + i


def avg(m, v):
    s = np.bincount(k[m], weights=v[m].astype(np.float64), minlength=N * N)
    n = np.bincount(k[m], minlength=N * N)
    return np.where(n > 0, s / np.maximum(n, 1), np.nan).reshape(N, N).astype(np.float32)


It = avg((c == 6) & (rn == 1), np.minimum(I, 4000))
np.save(TMP + "intoit.npy", It)
r = np.load(TMP + "r.npz")
Ig = r["inten"]
ground = np.load(TMP + "solplein.npy")
bat = r["bat"]


def blur(a, s):
    m = ~np.isnan(a)
    v = np.where(m, a, 0).astype(np.float32)
    w = m.astype(np.float32)
    return cv2.GaussianBlur(v, (0, 0), s) / np.maximum(cv2.GaussianBlur(w, (0, 0), s), 1e-3)


def feats(a, extra):
    l = np.log(np.clip(a, 40, 4000))
    f0, f1, f2, f3 = blur(l, 0.7), blur(l, 2), blur(l, 6), blur(l, 16)
    sd = np.sqrt(np.maximum(blur((l - f1) ** 2, 2), 0))
    return np.dstack([f0, f1, f2, f3, sd] + extra)


def load(f):
    im = cv2.imread(f)
    W = 401 / P
    return cv2.resize(im, (int(W), int(W)), interpolation=cv2.INTER_AREA).astype(np.float32)


Zd = ZONE
o = load(Zd + "ortho.webp")
s = load(Zd + "ground.webp")
a0 = int((-961 - X0) / P)
b0 = int((-44 - Z0) / P)
W = o.shape[0]
n3 = avg(np.isin(c, (3, 4, 5)), np.ones_like(y))
vg = blur(np.nan_to_num(n3, nan=0), 3)
FS = feats(Ig, [vg])
FT = feats(
    It, [blur(np.abs(cv2.Sobel(blur(bat, 1), cv2.CV_32F, 1, 0)), 2), blur(np.abs(cv2.Sobel(blur(bat, 1), cv2.CV_32F, 0, 1)), 2)]
)
sl = np.s_[b0 : b0 + W, a0 : a0 + W]
g = ~np.isnan(Ig[sl]) & np.isnan(bat[sl])
t = ~np.isnan(It[sl])
rng = np.random.RandomState(0)


def learn(F, y, m, n=60000):
    q = np.flatnonzero(m.ravel())
    q = rng.choice(q, min(n, len(q)), False)
    f = ExtraTreesRegressor(60, min_samples_leaf=25, n_jobs=2, random_state=0).fit(
        F.reshape(-1, F.shape[-1])[q], y.reshape(-1, 3)[q]
    )
    print("R2", f.score(F.reshape(-1, F.shape[-1])[q], y.reshape(-1, 3)[q]))
    return f


ms = learn(FS[sl], s, g)
mt = learn(FT[sl], o, t & (cv2.GaussianBlur(o.mean(2), (0, 0), 1.5) > 70))
D = 2
stride = np.s_[::D, ::D]
Cs = ms.predict(FS[stride].reshape(-1, FS.shape[-1])).reshape(N // D, N // D, 3)
Ct = mt.predict(FT[stride].reshape(-1, FT.shape[-1])).reshape(N // D, N // D, 3)
np.save(TMP + "csol.npy", Cs.astype(np.uint8))
np.save(TMP + "ctoit.npy", Ct.astype(np.uint8))
