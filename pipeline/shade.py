"""Bake the plaster look: soft daylight from the north-west plus sky visibility, 75 m pixels.

Writes shade.npy (uint8) for assets.py. Vertical exaggeration matches the 3D model.
"""
import sys
import time
import numpy as np
from numba import njit, prange
from scipy import ndimage as ndi
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from terrain import DATA, PX  # noqa

EXAG, CELL = 6.0, PX * 0.978


@njit(parallel=True, cache=True)
def sky(z, step, reach, cell):
    """Mean open-sky fraction over 8 directions."""
    h, w = z.shape; out = np.zeros((h, w), np.float32)
    ca = np.cos(np.arange(8) * np.pi / 4); sa = np.sin(np.arange(8) * np.pi / 4)
    for y in prange(h):
        for x in range(w):
            s = 0.0
            for k in range(8):
                m = 0.0; r = 1.0
                while r <= reach:
                    xx = int(x + ca[k] * r); yy = int(y + sa[k] * r)
                    if xx < 0 or yy < 0 or xx >= w or yy >= h: break
                    t = (z[yy, xx] - z[y, x]) / (r * cell)
                    if t > m: m = t
                    r *= step
                s += 1 - m / np.sqrt(1 + m * m)
            out[y, x] = s / 8
    return out


def main():
    t0 = time.time(); t = np.load(f"{DATA}/terrain.npz"); z = np.clip(t["z"], 0, None) * EXAG
    zs = ndi.gaussian_filter(z, 0.7)
    gy, gx = np.gradient(zs, CELL); n = 1 / np.sqrt(gx**2 + gy**2 + 1)
    lx, ly, lz = np.array([-0.55, -0.6, 0.72]) / np.linalg.norm([-0.55, -0.6, 0.72])
    lamb = np.clip((-gx * lx - gy * ly + lz) * n, 0, 1); flat = lz
    zh = zs[::2, ::2]
    fine = ndi.zoom(sky(zh.astype("float32"), 1.5, 24, CELL * 2), 2, order=1)
    zc = ndi.gaussian_filter(zs, 6)[::8, ::8]
    broad = ndi.zoom(sky(zc.astype("float32"), 1.4, 40, CELL * 8), 8, order=1)
    print("sky", round(time.time() - t0, 1), fine.mean(), broad.mean())
    v = 0.60 + 0.52 * (lamb - flat)
    v = v * (0.35 + 0.65 * fine) * (0.55 + 0.45 * broad) + 0.27
    print(np.percentile(v[t["mask"]], [1, 10, 50, 90, 99]).round(2))
    np.save(f"{DATA}/shade.npy", (np.clip(v, 0, 1) * 255).astype("uint8")); print(round(time.time() - t0, 1))


if __name__ == "__main__":
    main()
