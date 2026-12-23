"""Terrain: mosaic, river-aligned flow directions, basin mask.

Web Mercator pixels of zoom 11 (about 75 m on the ground here). Elevation: AWS Terrain Tiles
(SRTM and others). Rivers: TDX-Hydro stream lines (GEOGLOWS v2), burned in before routing.
"""
import sys
import time
import numpy as np
import geopandas as gpd
from numba import njit
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage as ndi
from shapely.geometry import Polygon

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
Z, N = 11, 256
R = 6378137.0
PX = 2 * np.pi * R / (N * 2**Z)  # mercator metres per pixel
LON0, LON1, LAT0, LAT1 = 75.32, 79.98, 10.02, 13.62
DELTA = [(78.55, 10.90), (78.80, 10.90), (78.95, 10.935), (79.15, 11.03), (79.30, 11.10), (79.48, 11.21), (79.62, 11.31), (79.74, 11.39),
         (79.835, 11.40), (79.95, 11.2), (79.95, 10.2), (79.75, 10.2), (79.55, 10.2), (79.37, 10.2), (79.22, 10.22), (79.08, 10.33),
         (78.96, 10.47), (78.82, 10.58), (78.66, 10.66), (78.52, 10.72)]


def px(lon, lat):
    x = (np.asarray(lon) + 180) / 360 * N * 2**Z
    y = (1 - np.log(np.tan(np.radians(lat)) + 1 / np.cos(np.radians(lat))) / np.pi) / 2 * N * 2**Z
    return x, y


X0, Y0 = (int(v // 8 * 8) for v in px(LON0, LAT1))
X1, Y1 = (int(v // 8 * 8) for v in px(LON1, LAT0))
W, H = X1 - X0, Y1 - Y0


def mosaic():
    out = np.zeros((H, W), "float32")
    for ty in range(Y0 // N, (Y1 - 1) // N + 1):
        for tx in range(X0 // N, (X1 - 1) // N + 1):
            a = np.asarray(Image.open(f"{DATA}/dem/z11/{tx}_{ty}.png").convert("RGB")).astype("float32")
            e = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
            ox, oy = tx * N - X0, ty * N - Y0
            xa, xb, ya, yb = max(ox, 0), min(ox + N, W), max(oy, 0), min(oy + N, H)
            out[ya:yb, xa:xb] = e[ya - oy:yb - oy, xa - ox:xb - ox]
    med = ndi.median_filter(out[::4, ::4], 9).repeat(4, 0).repeat(4, 1)
    bad = (np.abs(out - med) > 1400) | (out > 2700) | (out < -30)
    out[bad] = np.clip(med[bad], 0, 2700)
    print("bad pixels replaced", int(bad.sum()))
    return out


DX = np.array([1, 1, 0, -1, -1, -1, 0, 1]); DY = np.array([0, 1, 1, 1, 0, -1, -1, -1])


@njit(cache=True)
def route(z, sink):
    """Priority flood with integer buckets. Returns D8 direction towards the outlet (255 = outlet)."""
    h, w = z.shape; n = h * w
    lev = 14000; head = np.full(lev, -1, np.int32); tail = np.full(lev, -1, np.int32)
    nxt = np.full(n, -1, np.int32); d8 = np.full(n, 254, np.uint8)
    dx = (1, 1, 0, -1, -1, -1, 0, 1); dy = (0, 1, 1, 1, 0, -1, -1, -1)
    q = np.empty(n, np.int16); zz = z.ravel(); ss = sink.ravel()
    for i in range(n):
        q[i] = min(max(int((zz[i] + 100) * 4), 0), lev - 1)

    for i in range(n):
        y = i // w; x = i - y * w
        if ss[i] or y == 0 or x == 0 or y == h - 1 or x == w - 1:
            d8[i] = 255
            b = q[i]
            if head[b] < 0: head[b] = i
            else: nxt[tail[b]] = i
            tail[b] = i
    b = 0
    while b < lev:
        i = head[b]
        if i < 0: b += 1; continue
        head[b] = nxt[i]
        if head[b] < 0: tail[b] = -1
        y = i // w; x = i - y * w
        for k in range(8):
            xx = x + dx[k]; yy = y + dy[k]
            if xx < 0 or yy < 0 or xx >= w or yy >= h: continue
            j = yy * w + xx
            if d8[j] != 254: continue
            d8[j] = (k + 4) % 8
            c = max(q[j], b); q[j] = c
            nxt[j] = -1
            if head[c] < 0: head[c] = j
            else: nxt[tail[c]] = j
            tail[c] = j
    return d8.reshape(h, w)


@njit(cache=True)
def upstream(d8, seed):
    """All cells that drain through a seed cell."""
    h, w = d8.shape; m = seed.copy()
    dx = (1, 1, 0, -1, -1, -1, 0, 1); dy = (0, 1, 1, 1, 0, -1, -1, -1)
    st = np.empty(h * w, np.int32); n = 0
    for i in range(h * w):
        if m.flat[i]: st[n] = i; n += 1
    while n:
        n -= 1; i = st[n]; y = i // w; x = i - y * w
        for k in range(8):
            xx = x + dx[k]; yy = y + dy[k]
            if xx < 0 or yy < 0 or xx >= w or yy >= h or m[yy, xx]: continue
            if d8[yy, xx] == (k + 4) % 8: m[yy, xx] = 1; st[n] = yy * w + xx; n += 1
    return m


def main():
    t = time.time()
    z = mosaic(); print("grid", W, H, "elev", z.min(), z.max(), round(time.time() - t, 1))
    g = gpd.read_file(f"{DATA}/geoglows/streams_410.gpkg")
    tr = from_origin(X0 * PX - np.pi * R, np.pi * R - Y0 * PX, PX, PX)
    c = g[g.TerminalLink == 440171767]
    big = g[g.DSContArea > 5e7]
    burn = rasterize(((s, 1) for s in big.geometry), (H, W), transform=tr, all_touched=False, dtype="uint8")
    rank = rasterize(((s, float(np.log10(a))) for s, a in sorted(zip(big.geometry, big.DSContArea), key=lambda q: q[1])), (H, W), transform=tr, dtype="float32")
    zb = z - burn * (15 + 12 * rank)
    sea = z <= 0.5
    d8 = route(zb.astype("float32"), sea.astype("uint8")); print("routed", round(time.time() - t, 1))
    seed = rasterize(((s, 1) for s in c.geometry), (H, W), transform=tr, dtype="uint8")
    m = upstream(d8, seed)
    x, y = px(*zip(*[(a, b) for a, b in DELTA])); poly = Polygon(np.c_[x - X0, y - Y0])
    dl = rasterize([(poly, 1)], (H, W), dtype="uint8")
    land = z > 0.6
    m = ((m > 0) | ((dl > 0) & land)).astype("uint8")
    m = ndi.binary_opening(m, iterations=3); m = ndi.binary_closing(np.pad(m, 20), iterations=8)[20:-20, 20:-20]
    lab, n = ndi.label(m); m = lab == (np.bincount(lab.ravel())[1:].argmax() + 1); m = ndi.binary_fill_holes(m)
    area = (m * (np.cos(np.radians(np.degrees(2 * np.arctan(np.exp((np.pi * R - (Y0 + np.arange(H)) * PX) / R)) - np.pi / 2)))[:, None] * PX) ** 2).sum() / 1e6
    print("basin km2", round(area), round(time.time() - t, 1))
    np.savez(f"{DATA}/terrain.npz", z=z, d8=d8, mask=m)


if __name__ == "__main__":
    main()
