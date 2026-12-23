"""River network as short reaches, each with its own catchment, and possible dam sites on them.

Outputs network.json: reaches in downstream order. Lengths in km, areas in km2, coordinates in
map units (0..1 across the terrain grid width). Dam sites carry volume and area tables measured
from the terrain, so a wall anywhere fills the real valley behind it.
"""
import json
import sys
import numpy as np
import geopandas as gpd
from numba import njit
from rasterio.features import rasterize
from shapely.geometry import LineString
from shapely.ops import linemerge
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from terrain import DATA, PX, R, X0, Y0, W, H, px  # noqa
from rasterio.transform import from_origin
from runoff import bucket, PET  # noqa
import pandas as pd

TERM = 440171767
KEY = {"harangi": 440197852, "hemavathi": 440188205, "krs": 440226750, "kabini": 440188242, "mekedatu": 440222630,
       "bili": 440217129, "mettur": 440191001, "bhavani": 440175880, "ua": 440167649, "kollegal": 440218502, "narasipur": 440189607}
MINA, STEP = 280e6, 7.0
HEIGHTS = [5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150]


@njit(cache=True)
def label_up(d8, lab):
    """Give every cell the label of the reach it drains to."""
    h, w = d8.shape
    dx = (1, 1, 0, -1, -1, -1, 0, 1); dy = (0, 1, 1, 1, 0, -1, -1, -1)
    path = np.empty(h * w, np.int32)
    for i in range(h * w):
        if lab.flat[i] != 0: continue
        n = 0; j = i; got = -1
        while True:
            y = j // w; x = j - y * w
            if lab[y, x] != 0: got = lab[y, x]; break
            path[n] = j; n += 1
            lab[y, x] = -2
            k = d8[y, x]
            if k > 7: break
            j = (y + dy[k]) * w + x + dx[k]
        for q in range(n): lab.flat[path[q]] = got
    return lab


@njit(cache=True)
def accumulate(d8, mask):
    """Number of cells draining through each cell."""
    h, w = d8.shape; n = h * w; deg = np.zeros(n, np.uint8); acc = np.ones(n, np.float32)
    dx = (1, 1, 0, -1, -1, -1, 0, 1); dy = (0, 1, 1, 1, 0, -1, -1, -1)
    for i in range(n):
        k = d8.flat[i]
        if k < 8: deg[(i // w + dy[k]) * w + i % w + dx[k]] += 1
    for i in range(n):
        j = i
        while deg[j] == 0:
            deg[j] = 255; k = d8.flat[j]
            if k > 7: break
            t = (j // w + dy[k]) * w + j % w + dx[k]; acc[t] += acc[j]; deg[t] -= 1; j = t
            if deg[j] != 0: break
    return acc.reshape(h, w)


@njit(cache=True)
def flood(z, d8, x0, y0, base, tops, cell, limit):
    """Volume (m3) and area (m2) behind a wall at (x0, y0) for each wall height."""
    h, w = z.shape; nt = len(tops); vol = np.zeros(nt); area = np.zeros(nt)
    dx = (1, 1, 0, -1, -1, -1, 0, 1); dy = (0, 1, 1, 1, 0, -1, -1, -1)
    st = np.empty(limit, np.int32); lv = np.empty(limit, np.float32); n = 1; st[0] = y0 * w + x0; lv[0] = base; seen = 0
    hi = base + tops[nt - 1]
    while n:
        n -= 1; i = st[n]; l = lv[n]; y = i // w; x = i - y * w; seen += 1
        c = max(z[y, x], base)
        for t in range(nt):
            top = base + tops[t]
            if l < top and c < top: vol[t] += (top - c) * cell; area[t] += cell
        for k in range(8):
            xx = x + dx[k]; yy = y + dy[k]
            if xx < 0 or yy < 0 or xx >= w or yy >= h: continue
            if d8[yy, xx] == (k + 4) % 8:
                m = max(l, z[yy, xx])
                if m < hi and n < limit - 1: st[n] = yy * w + xx; lv[n] = m; n += 1
        if seen > limit: return vol, area, False
    return vol, area, True


@njit(cache=True)
def crest(z, x0, y0, base, top, cell):
    """Shortest wall across the valley at this height: tries 24 directions, returns metres and angle."""
    h, w = z.shape; best = 1e9; ang = 0.0
    for a in range(24):
        c = np.cos(a * np.pi / 24); s = np.sin(a * np.pi / 24); tot = 0.0; ok = True
        for sign in (-1, 1):
            r = 0.0
            while True:
                r += 0.5; x = int(round(x0 + sign * c * r)); y = int(round(y0 + sign * s * r))
                if x < 0 or y < 0 or x >= w or y >= h or r > 220: ok = False; break
                if z[y, x] >= base + top: break
            if not ok: break
            tot += r
        if ok and tot * cell < best: best = tot * cell; ang = a * np.pi / 24
    return best, ang


def main():
    t = np.load(f"{DATA}/terrain.npz"); z, d8, mask = t["z"], t["d8"], t["mask"]
    g = gpd.read_file(f"{DATA}/geoglows/streams_410.gpkg"); g = g[g.TerminalLink == TERM].copy()
    down = dict(zip(g.LINKNO.astype(int), g.DSLINKNO.astype(int))); area = dict(zip(g.LINKNO.astype(int), g.DSContArea / 1e6))
    geom = dict(zip(g.LINKNO.astype(int), g.geometry)); km = dict(zip(g.LINKNO.astype(int), g.LengthGeodesicMeters / 1000))
    keep = {l for l in down if area[l] * 1e6 >= MINA}
    ups = {}
    for l in keep:
        if down[l] in keep: ups.setdefault(down[l], []).append(l)
    stops = {v: k for k, v in KEY.items()}

    def coords(l):  # upstream to downstream, in pixels
        gm = geom[l]; gm = linemerge(gm) if gm.geom_type == "MultiLineString" else gm
        c = np.array(gm.coords)[:, :2]
        c = np.c_[(c[:, 0] + np.pi * R) / PX - X0, (np.pi * R - c[:, 1]) / PX - Y0]
        return c
    # chains between junctions, cut into reaches of about STEP km and at the key places
    order = []; seen = set()
    heads = [l for l in keep if len(ups.get(l, [])) != 1]
    reaches = []
    endpoint = {}
    for hd in heads:
        l = hd; cur = []; ln = 0
        while l in keep:
            cur.append(l); ln += km[l]; nxt = down[l]
            brk = nxt not in keep or len(ups.get(nxt, [])) != 1 or ln >= STEP or l in stops
            if brk:
                reaches.append(dict(links=cur, km=ln, last=l)); endpoint[cur[0]] = len(reaches) - 1; cur = []; ln = 0
                if nxt not in keep or len(ups.get(nxt, [])) != 1: break
            l = nxt
    first = {r["links"][0]: i for i, r in enumerate(reaches)}
    for r in reaches: r["down"] = first.get(down[r["last"]], -1)
    # order downstream
    depth = {}

    def dep(i):
        n = 0
        while reaches[i]["down"] >= 0: i = reaches[i]["down"]; n += 1
        return n
    idx = sorted(range(len(reaches)), key=lambda i: -dep(i)); pos = {o: n for n, o in enumerate(idx)}
    R2 = [reaches[i] for i in idx]
    for r in R2: r["down"] = pos[r["down"]] if r["down"] >= 0 else -1
    n = len(R2); print("reaches", n, "km", round(sum(r["km"] for r in R2)))
    # geometry: orient each link downstream
    for i, r in enumerate(R2):
        pts = []
        for l in r["links"]:
            c = coords(l)
            nx = geom.get(down[l])
            if nx is not None:
                e = coords(down[l]); dd = lambda p: min(np.hypot(*(p - e[0])), np.hypot(*(p - e[-1])))
                if dd(c[0]) < dd(c[-1]): c = c[::-1]
            elif z[int(c[0][1]) % H, int(np.clip(c[0][0], 0, W - 1))] < z[int(np.clip(c[-1][1], 0, H - 1)), int(np.clip(c[-1][0], 0, W - 1))]: c = c[::-1]
            pts.append(c if not pts else c[1:])
        r["xy"] = np.vstack(pts)
    for r in R2:  # close gaps to the next reach
        if r["down"] >= 0: r["xy"] = np.vstack([r["xy"], R2[r["down"]]["xy"][:1]])
    tr = from_origin(0, 0, 1, -1)
    lab = np.zeros((H, W), "int32")
    for i in sorted(range(n), key=lambda i: area[R2[i]["last"]]):
        rr = rasterize([(LineString(R2[i]["xy"]), i + 1)], (H, W), transform=from_origin(0, 0, 1, -1), dtype="int32") if False else None
    shp = [(LineString(np.c_[R2[i]["xy"][:, 0], R2[i]["xy"][:, 1]]), i + 1) for i in sorted(range(n), key=lambda i: area[R2[i]["last"]])]
    from affine import Affine
    lab = rasterize(shp, (H, W), transform=Affine(1, 0, 0, 0, 1, 0), dtype="int32")
    river = lab > 0
    lab = label_up(d8, lab.copy())
    lat = np.degrees(2 * np.arctan(np.exp((np.pi * R - (Y0 + np.arange(H) + .5) * PX) / R)) - np.pi / 2)
    cell = (np.cos(np.radians(lat)) * PX) ** 2
    loc = np.bincount(np.clip(lab, 0, None).ravel(), weights=np.repeat(cell, W), minlength=n + 1)[1:] / 1e6
    # mean runoff of every 0.1 degree rain cell from the fitted soil model
    q = np.load(f"{DATA}/imerg_grid.npz"); par = json.load(open(f"{DATA}/runoff.json"))["mid"]
    p = np.nan_to_num(q["p"]); days = pd.date_range("2016-01-01", periods=len(p)); pet = np.array([PET[m] for m in days.month]) * par["crop"]
    ro = np.array([bucket(p[:, i].astype(float), pet, *[par[k] for k in ("smax", "beta", "kq", "ks", "perc", "frac")])[152:3804].sum() / 10 for i in range(p.shape[1])]).reshape(len(q["lat"]), len(q["lon"]))
    yy, xx = np.mgrid[0:H:4, 0:W:4]
    lon = (X0 + xx) / (256 * 2**11) * 360 - 180
    iy = np.clip(np.round((lat[yy] - q["lat"][0]) / 0.1).astype(int), 0, len(q["lat"]) - 1); ix = np.clip(np.round((lon - q["lon"][0]) / 0.1).astype(int), 0, len(q["lon"]) - 1)
    s = lab[::4, ::4]; good = s > 0
    wt = np.bincount(s[good], weights=(ro[iy, ix][good] + 8) * cell[yy[good]] * 16, minlength=n + 1)[1:] / 1e9
    print("mean runoff mm", ro.min().round(), ro.max().round())
    # zones
    zone = [""] * n
    stopreach = {R2[i]["last"]: i for i in range(n)}
    zs = {stopreach[KEY[k]]: k for k in ("harangi", "hemavathi", "krs", "kabini", "bili", "mettur", "bhavani", "ua") if KEY[k] in stopreach}
    print("key reaches", {v: k for k, v in zs.items()})
    for i in range(n - 1, -1, -1):
        zone[i] = zs.get(i) or (zone[R2[i]["down"]] if R2[i]["down"] >= 0 else "delta")
    Z = pd.DataFrame({"zone": zone, "loc": loc, "wt": wt}).groupby("zone").agg(["sum"]); print(Z.round(1).to_string())
    acc = accumulate(d8, mask)

    def snap(x, y, rad=6):
        """Move to the cell that carries the most water nearby."""
        a = acc[y - rad:y + rad + 1, x - rad:x + rad + 1]; j, i = np.unravel_index(a.argmax(), a.shape)
        return x + i - rad, y + j - rad
    # headwater reaches also carry everything upstream of them; catchment totals
    w = pd.read_parquet(f"{DATA}/geo/water.parquet"); w = w[w["class"].isin(["river"])]
    w["name"] = [(q or {}).get("primary") for q in w.names]; w = w[w.name.notna()]
    wg = gpd.GeoDataFrame(w[["name"]], geometry=gpd.GeoSeries.from_wkb(w.geometry.map(bytes)), crs=4326).to_crs(3857)
    mids = gpd.GeoDataFrame({"i": np.repeat(np.arange(n), 5)}, geometry=[LineString(np.c_[(r["xy"][:, 0] + X0) * PX - np.pi * R, np.pi * R - (r["xy"][:, 1] + Y0) * PX]).interpolate(f, True) for r in R2 for f in (.1, .3, .5, .7, .9)], crs=3857)
    near = gpd.sjoin_nearest(mids, wg, max_distance=700).groupby("i").name.agg(lambda s: s.value_counts().index[0] if s.value_counts().iloc[0] >= 2 else "")
    name = [near.get(i, "") for i in range(n)]
    print(pd.Series(name).value_counts().head(60).to_dict())
    out = []; m2 = PX
    for i, r in enumerate(R2):
        xy = r["xy"]; best = None
        cum = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
        for f in np.linspace(0.05, 0.95, 13):
            x, y = np.interp(f * cum[-1], cum, xy[:, 0]), np.interp(f * cum[-1], cum, xy[:, 1]); xi, yi = int(x), int(y)
            if not (3 < xi < W - 3 and 3 < yi < H - 3): continue
            xi, yi = snap(xi, yi)
            base = float(z[yi - 1:yi + 2, xi - 1:xi + 2].min())
            cr = [crest(z, xi, yi, base, hh, m2 * np.cos(np.radians(lat[yi]))) for hh in (20, 40, 80)]
            score = np.mean([min(c[0], 9000) for c in cr])
            if best is None or score < best[0]: best = (score, xi, yi, base, f)
        if i == stopreach.get(KEY["mekedatu"]):  # the proposed Mekedatu wall: bed 342 m, full level 440 m
            mx, my = px(77.4474, 12.2595); xi, yi = snap(int(mx - X0), int(my - Y0), 4)
            best = (0, xi, yi, float(z[yi - 1:yi + 2, xi - 1:xi + 2].min()), 0.5)
        o = dict(down=r["down"], name=name[i], zone=zone[i], km=round(r["km"], 2), area=round(area[r["last"]]), loc=round(float(loc[i]), 1), w=round(float(wt[i]), 4), link=int(r["last"]))
        if best:
            _, xi, yi, base, f = best; c1 = m2 * np.cos(np.radians(lat[yi])); cr, ang = [], []
            for hh in HEIGHTS:
                c, a = crest(z, xi, yi, base, hh, c1); cr.append(c); ang.append(a)
            top = max([k for k in range(len(HEIGHTS)) if cr[k] < 12000], default=-1)
            if top >= 0:
                tops = np.array(HEIGHTS[:top + 1], float); v, a, ok = flood(z, d8, xi, yi, base, tops, c1 * c1, 1_500_000)
                o["site"] = dict(x=int(xi), y=int(yi), base=round(base, 1), f=round(float(f), 2), crest=[round(c) for c in cr[:top + 1]], ang=[round(a, 2) for a in ang[:top + 1]],
                                 vol=[round(float(q) / 1e6, 1) for q in v], area=[round(float(q) / 1e6, 2) for q in a], ok=bool(ok))
        o["xy"] = [[round(float(a), 1), round(float(b), 1)] for a, b in np.array(LineString(xy).simplify(0.8).coords)]
        out.append(o)
    json.dump(dict(W=int(W), H=int(H), heights=HEIGHTS, key={k: stopreach.get(v, -1) for k, v in KEY.items()}, reaches=out), open(f"{DATA}/network.json", "w"), default=float)
    np.savez_compressed(f"{DATA}/labels.npz", lab=lab[::4, ::4].astype("int16"))
    print("sites", sum("site" in o for o in out), "points", sum(len(o["xy"]) for o in out))


if __name__ == "__main__":
    main()
