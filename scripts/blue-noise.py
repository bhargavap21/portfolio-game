"""Blue noise for the volumetric clouds' ray-march jitter: public/textures/bluenoise.bin, 128 x 128 bytes.

Void-and-cluster (Ulichney 1993), tileable. The game makes a run of frames out of the one slice by adding
the golden ratio per frame (Sky3D.tsx), so there is one 16 KB file instead of a 1 MB volume.
Run: python3 scripts/blue-noise.py   (numpy only)"""
import os

import numpy as np

N, SIGMA = 128, 1.9
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "textures", "bluenoise.bin")

ax = np.minimum(np.arange(N), N - np.arange(N))
G = np.exp(-(ax[:, None] ** 2 + ax[None, :] ** 2) / (2 * SIGMA**2))


def splat(p):
    return np.roll(np.roll(G, p // N, 0), p % N, 1).ravel()


rng = np.random.default_rng(7)
on = np.zeros(N * N, bool)
on[rng.choice(N * N, N * N // 10, replace=False)] = True
E = sum(splat(p) for p in np.flatnonzero(on))
# Relax the first points: move the tightest cluster into the largest void until that changes nothing.
while True:
    c = np.argmax(np.where(on, E, -np.inf))
    on[c] = False
    E = E - splat(c)
    v = np.argmin(np.where(on, np.inf, E))
    on[v] = True
    E = E + splat(v)
    if v == c:
        break
rank = np.zeros(N * N, int)
# Rank the first points by taking the tightest away one by one, then fill the voids in order.
a, Ea = on.copy(), E.copy()
for r in range(int(on.sum()) - 1, -1, -1):
    c = np.argmax(np.where(a, Ea, -np.inf))
    a[c] = False
    Ea = Ea - splat(c)
    rank[c] = r
for r in range(int(on.sum()), N * N):
    v = np.argmin(np.where(on, np.inf, E))
    on[v] = True
    E = E + splat(v)
    rank[v] = r
(rank * 256 // (N * N)).astype(np.uint8).tofile(OUT)
print("bluenoise.bin", os.path.getsize(OUT), "bytes")
