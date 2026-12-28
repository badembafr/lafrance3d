# Color of the ground: the aerial photo is full of shadows, cars and crowns, so it is learned in one district, where they were removed, from the laser intensity.

import cv2
import joblib
import numpy as np
from common import *
from sklearn.ensemble import ExtraTreesRegressor

d = np.load(TMP + "pts.npz")
x, z, y, c, I, rn = [d[k] for k in ("x", "z", "y", "c", "I", "r")]
i = np.clip((x / P).astype(int), 0, N - 1)
j = np.clip((z / P).astype(int), 0, N - 1)
k = j * N + i


def avg(m, v):
    s = np.bincount(k[m], weights=v[m].astype(np.float64), minlength=N * N)
    n = np.bincount(k[m], minlength=N * N)
    return np.where(n > 0, s / np.maximum(n, 1), np.nan).reshape(N, N).astype(np.float32)


r = np.load(TMP + "r.npz")
Ig = r["inten"]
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
    return cv2.resize(im, (COL1 - COL0, ROW1 - ROW0), interpolation=cv2.INTER_AREA).astype(np.float32)


n3 = avg(np.isin(c, (3, 4, 5)), np.ones_like(y))
vg = blur(np.nan_to_num(n3, nan=0), 3)
FS = feats(Ig, [vg])


def learn(F, y, m, n=60000):
    q = np.flatnonzero(m.ravel())
    q = np.random.RandomState(0).choice(q, min(n, len(q)), False)
    f = ExtraTreesRegressor(60, min_samples_leaf=25, n_jobs=2, random_state=0).fit(
        F.reshape(-1, F.shape[-1])[q], y.reshape(-1, 3)[q]
    )
    print("R2", f.score(F.reshape(-1, F.shape[-1])[q], y.reshape(-1, 3)[q]))
    return f


# A square without any district inside uses what was learned in the closest one.
if SHEET["teacher"]["inside"]:
    lesson = {"model": learn(FS[DISTRICT], load(TEACHER + "ground.webp"), ~np.isnan(Ig[DISTRICT]) & np.isnan(bat[DISTRICT]))}
    joblib.dump(lesson, SHEET["teacher"]["lesson"])
else:
    lesson = joblib.load(SHEET["teacher"]["lesson"])
D = 2
Cs = lesson["model"].predict(FS[::D, ::D].reshape(-1, FS.shape[-1])).reshape(N // D, N // D, 3)
np.save(TMP + "csol.npy", Cs.astype(np.uint8))
