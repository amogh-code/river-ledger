"""Write everything the page loads: heights, baked shading, rivers, lakes, farm plots, outline."""
import json
import os
import sys
import numpy as np
import geopandas as gpd
import pandas as pd
from numba import njit
from PIL import Image
from rasterio.features import rasterize
from scipy import ndimage as ndi
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union, linemerge
from skimage.measure import find_contours
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from terrain import DATA, PX, R, X0, Y0, W, H, DELTA, px  # noqa
from affine import Affine

OUT = "docs/data"
CAP = 3700  # largest lake offered, million m3 (about 130 TMC)


@njit(cache=True)
def lake(z, d8, x0, y0, base, top, limit):
    h, w = z.shape
    dx = (1, 1, 0, -1, -1, -1, 0, 1); dy = (0, 1, 1, 1, 0, -1, -1, -1)
    st = np.empty(limit, np.int32); lv = np.empty(limit, np.float32); n = 1; i = 0; st[0] = y0 * w + x0; lv[0] = 0
    while i < n:
        c = st[i]; l = lv[i]; y = c // w; x = c - y * w; i += 1
        for k in range(8):
            xx = x + dx[k]; yy = y + dy[k]
            if xx < 0 or yy < 0 or xx >= w or yy >= h: continue
            if d8[yy, xx] == (k + 4) % 8:
                m = max(l, z[yy, xx] - base)
                if m < top and n < limit: st[n] = yy * w + xx; lv[n] = m; n += 1
    return st[:n], lv[:n]


def to_px(geom_series):
    g = geom_series.to_crs(3857)
    return g.affine_transform([1 / PX, 0, 0, -1 / PX, np.pi * R / PX - X0, np.pi * R / PX - Y0])


def lines(geom, tol=1.0):
    geom = geom.simplify(tol)
    parts = [geom] if geom.geom_type == "LineString" else list(getattr(geom, "geoms", []))
    return [[[round(a, 1), round(b, 1)] for a, b in p.coords] for p in parts if p.geom_type == "LineString" and p.length > 6]


def main():
    os.makedirs(f"{OUT}/lakes", exist_ok=True); os.makedirs(f"{OUT}/tiles", exist_ok=True)
    t = np.load(f"{DATA}/terrain.npz"); z, d8, mask = np.clip(t["z"], 0, None), t["d8"], t["mask"]
    shade = np.load(f"{DATA}/shade.npy")

    def rg(a, m, path):
        q = np.clip(np.round(a * 2), 0, 65535).astype("uint16")
        Image.fromarray(np.dstack([q >> 8, q & 255, m]).astype("uint8")).save(path)
    pool = lambda a, k: a[:H // k * k, :W // k * k].reshape(H // k, k, W // k, k).mean(axis=(1, 3))
    ms = ndi.gaussian_filter(mask.astype("float32"), 4)
    rg(pool(z, 4), pool(ms, 4) * 255, f"{OUT}/height.png")
    Image.fromarray(pool(shade.astype("float32"), 2).astype("uint8")).save(f"{OUT}/shade.webp", quality=82, method=6)
    z2, m2 = pool(z, 2), pool(ms, 2)
    TW, TH = W // 4, H // 4
    for j in range(4):
        for i in range(4):
            if not mask[j * TH:(j + 1) * TH, i * TW:(i + 1) * TW].any(): continue
            Image.fromarray(shade[j * TH:(j + 1) * TH, i * TW:(i + 1) * TW]).save(f"{OUT}/tiles/s{i}{j}.webp", quality=80, method=6)
            y0, x0 = j * TH // 2, i * TW // 2
            pad = lambda a: np.pad(a, ((0, 1), (0, 1)), mode="edge")[y0:y0 + TH // 2 + 1, x0:x0 + TW // 2 + 1]
            rg(pad(z2), pad(m2) * 255, f"{OUT}/tiles/h{i}{j}.png")
    # outline of the basin
    c = max(find_contours(np.pad(ms[::4, ::4], 2), 0.5), key=len); c = (c - 2) * 4
    ring = Polygon(c[:, ::-1]).simplify(3)
    outline = [[round(a, 1), round(b, 1)] for a, b in ring.exterior.coords]
    # water features
    w = pd.read_parquet(f"{DATA}/geo/water.parquet"); w["name"] = [(q or {}).get("primary") for q in w.names]
    g = gpd.GeoDataFrame(w[["name", "class", "subtype"]], geometry=gpd.GeoSeries.from_wkb(w.geometry.map(bytes)), crs=4326)
    g["geometry"] = to_px(g.geometry).values; g = g.set_crs(None, allow_override=True)
    basin = ring
    # reservoirs: how full the lake must be before each cell goes under
    net = json.load(open(f"{DATA}/network.json")); rs = net["reaches"]; key = net["key"]
    RES = {"harangi": "Harangi Reservoir", "hemavathi": "Hemavathi Reservoir", "krs": "Krishnaraja Sagara", "kabini": "Kabini Reservoir", "bhavani": "Bhavani Sagar", "mettur": "Stanley Reservoir"}
    fill = np.full((H // 4, W // 4), 255, "uint8"); ids = np.zeros((H // 4, W // 4), "uint8"); full = np.zeros((H, W), "uint8"); resinfo = {}
    for n, (k, nm) in enumerate(RES.items()):
        q = g[(g.name == nm) & g.geometry.geom_type.isin(["Polygon", "MultiPolygon"])]
        end = rs[key[k]]["xy"][-1]
        if q.empty or q.area.max() < 200:
            q = g[g.geometry.geom_type.isin(["Polygon", "MultiPolygon"]) & (g.distance(Point(end)) < 60)]
        poly = q.geometry.iloc[int(np.argmax(q.area.values))]
        m = rasterize([(poly, 1)], (H, W), transform=Affine(1, 0, 0, 0, 1, 0), dtype="uint8"); full |= m
        d = ndi.distance_transform_edt(m); inside = m > 0
        # near the wall is deep, near the shore is shallow
        yy, xx = np.nonzero(inside); wall = np.hypot(xx - end[0], yy - end[1]); s = d[inside] / d.max() * 1.0 - 0.55 * wall / wall.max()
        rank = np.argsort(np.argsort(-s)) / len(s)
        f4 = np.full((H, W), 255, "float32"); f4[inside] = rank * 220
        a = pool(f4, 4); near = pool(ndi.binary_dilation(m, iterations=10).astype("float32"), 4) > 0
        fill = np.where(a < 254, np.minimum(fill, a), fill).astype("uint8"); ids[near] = n + 1
        b = poly.bounds; resinfo[k] = dict(km2=round(float(m.sum()) * (PX * 0.978) ** 2 / 1e6, 1), c=[round((b[0] + b[2]) / 2), round((b[1] + b[3]) / 2)], wall=[round(v) for v in end])
        print(k, nm, resinfo[k])
    Image.fromarray(np.dstack([fill, ids, np.zeros_like(ids)])).save(f"{OUT}/lakes.png")
    # dam sites
    size = 0
    for i, r in enumerate(rs):
        s = r.get("site")
        r["xy"] = [[round(a, 1), round(b, 1)] for a, b in r["xy"]]
        if not s: continue
        k = next((j for j, v in enumerate(s["vol"]) if v > CAP), len(s["vol"]))
        k = min(k, len(s["vol"]))
        if full[s["y"], s["x"]] or k < 2 or s["vol"][k - 1] < 3 or not mask[s["y"], s["x"]] or r["zone"] == "delta":
            del r["site"]; continue
        for q in ("vol", "area", "crest", "ang"): s[q] = s[q][:k]
        top = net["heights"][k - 1]
        cells, lv = lake(z, d8, s["x"], s["y"], s["base"], float(top), 4_000_000)
        yy, xx = cells // W, cells % W; x0, x1, y0, y1 = xx.min() - 2, xx.max() + 3, yy.min() - 2, yy.max() + 3
        st = 1 if max(x1 - x0, y1 - y0) <= 640 else 2
        img = np.full(((y1 - y0), (x1 - x0)), 255, "uint8"); img[yy - y0, xx - x0] = np.clip(lv * 1.6, 0, 250)
        if st > 1:
            hh, ww = img.shape; img = np.pad(img, ((0, hh % 2), (0, ww % 2)), constant_values=255); img = np.median(np.stack([img[0::2, 0::2], img[1::2, 0::2], img[0::2, 1::2], img[1::2, 1::2]]), axis=0).astype("uint8")
        s["box"] = [int(x0), int(y0), int(x0 + img.shape[1] * st), int(y0 + img.shape[0] * st)]
        im = Image.fromarray(img); im.save(f"{OUT}/lakes/{i}.png", optimize=False); size += os.path.getsize(f"{OUT}/lakes/{i}.png")
        del s["f"], s["ok"]
    for r in rs: r.pop("link", None)
    print("sites kept", sum("site" in r for r in rs), "lake files KB", size // 1024)
    # canals, delta branches, state lines
    def named(names, classes=("canal", "river")):
        q = g[g.name.isin(names) & g["class"].isin(classes) & g.intersects(basin)]
        u = unary_union([a for a in q.geometry if a.geom_type.endswith("LineString")]); u = linemerge(u) if u.geom_type == "MultiLineString" else u
        return u.intersection(basin)
    CAN = {"hassan": ["Hemavathi Irrigation Canal", "T Subramanian Hemavathy Irrigation Canal", "Hemavathy Irrigation Canal"], "mandya": ["Vishveshvarayya Canal", "Krishna Canal", "Ramasamudra Canal"],
           "kabini": ["Kabini right bank canal", "Kabini Canal 1"], "erode": ["Lower Bhavani Project Canal", "Kalingaryan Canal"], "trichy": ["Kattalai High Level Channel"], "delta": ["Grand Anaicut Canal"]}
    canals = {k: named(v) for k, v in CAN.items()}
    for k, v in canals.items(): print("canal", k, round(v.length * PX / 1000), "km")
    deltabox = Polygon(np.c_[px(*zip(*DELTA))[0] - X0, px(*zip(*DELTA))[1] - Y0])
    br = g[g["class"].isin(["river"]) & g.intersects(deltabox) & g.name.notna()].copy(); br["geometry"] = br.intersection(deltabox.intersection(basin)); br["l"] = br.length
    br = br.dissolve("name", aggfunc="sum").sort_values("l", ascending=False); br = br[br.l * PX > 18000]; print("delta branches", {k: round(v * PX / 1000) for k, v in br.l.items()})
    delta = [dict(name=k, xy=lines(linemerge(v) if v.geom_type == "MultiLineString" else v, 1.5)) for k, v in br.geometry.items()]
    b = pd.read_parquet(f"{DATA}/geo/boundary.parquet"); b = b[(b.subtype == "region") & b["class"].eq("land")] if "land" in set(b["class"]) else b[b.subtype == "region"]
    bg = to_px(gpd.GeoSeries.from_wkb(b.geometry.map(bytes), crs=4326)); state = lines(unary_union(list(bg)).intersection(basin.buffer(-6)), 1.5); print("state line parts", len(state), "points", sum(map(len, state)))
    # farm plots: one square is 1,000 hectares, scattered near the real canals
    rng = np.random.default_rng(7); side = np.sqrt(1e7) / (PX * 0.978)
    river = lambda names: named(names, ("river",))
    hem = [LineString(r["xy"]) for i, r in enumerate(rs) if r["name"] == "Hemavati" and r["zone"] == "krs"]
    kav = [LineString(r["xy"]) for r in rs if r["name"] in ("Kaveri", "Kāveri") and r["zone"] == "bili"]; kab = [LineString(r["xy"]) for r in rs if r["name"] == "Kabini" and r["zone"] == "bili"]
    mt = [LineString(r["xy"]) for r in rs if r["zone"] == "ua" and r["name"] in ("Kaveri",)]; bh = [LineString(r["xy"]) for r in rs if r["name"] == "Bhavani" and r["zone"] == "ua"]
    mt = [m for m in mt if m.distance(Point(rs[key["mettur"]]["xy"][-1])) < 620]
    sea = Polygon(np.c_[px([79.86, 80.2, 80.2, 79.86], [11.5, 11.5, 10, 10])[0] - X0, px([79.86, 80.2, 80.2, 79.86], [11.5, 11.5, 10, 10])[1] - Y0])
    AREA = {"hassan": (209, unary_union([canals["hassan"], *hem]), 110), "mandya": (108, unary_union([canals["mandya"], *kav[:9]]), 120), "kabini": (46, unary_union([canals["kabini"], *kab]), 80),
            "salem": (18, unary_union(mt), 60), "erode": (84, unary_union([canals["erode"], *bh]), 75), "delta": (490, deltabox.buffer(-14).difference(sea), 0)}
    placed = []; plots = {}; slope = ndi.maximum_filter(pool(z, 8), 5) - ndi.minimum_filter(pool(z, 8), 5)
    for k, (n, ge, buf) in AREA.items():
        zone = (ge.buffer(buf) if buf else ge).intersection(basin.buffer(-20)); x0, y0, x1, y1 = zone.bounds; got = []; gap = side * 1.02; tries = 0
        from shapely.prepared import prep
        pz = prep(zone); grid = {}
        while len(got) < n and tries < 200000:
            tries += 1
            if tries % 40000 == 0: gap *= 0.93
            x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
            if not pz.contains(Point(x, y)) or full[int(y), int(x)] or slope[min(H // 8 - 1, int(y) // 8), min(W // 8 - 1, int(x) // 8)] > (90 if tries < 120000 else 200): continue
            if any(abs(a - x) < gap and abs(b - y) < gap for a, b in placed): continue
            placed.append((x, y)); got.append((x, y))
        # nearest the head of the canal first: tail-end fields run dry first
        head = {"hassan": key["hemavathi"], "mandya": key["krs"], "kabini": key["kabini"], "salem": key["mettur"], "erode": key["bhavani"], "delta": key["ua"]}[k]; hx, hy = rs[head]["xy"][-1]
        got.sort(key=lambda p: np.hypot(p[0] - hx, p[1] - hy) * (1 + 0.25 * rng.random())); plots[k] = [[round(a), round(b)] for a, b in got]; print("plots", k, len(got), "of", n, "gap", round(gap / side, 2))
    pt = lambda lo, la: [round(float(v)) for v in (px(lo, la)[0] - X0, px(lo, la)[1] - Y0)]
    places = dict(bengaluru=pt(77.594, 12.972), mysuru=pt(76.645, 12.300), mandya=pt(76.90, 12.52), erode=pt(77.717, 11.341), tiruchi=pt(78.704, 10.79), thanjavur=pt(79.137, 10.787), talakaveri=pt(75.49, 12.385), sea=pt(79.87, 11.13), nagapattinam=pt(79.84, 10.766), hassan=pt(76.10, 13.005), wayanad=pt(76.08, 11.7), ooty=pt(76.695, 11.41), salem=pt(78.146, 11.664))
    json.dump(dict(W=W, H=H, px=round(PX * 0.978, 2), side=round(side, 1), outline=outline, state=state, delta=delta, canals={k: lines(v, 1.5) for k, v in canals.items()}, plots=plots, places=places, reservoirs=resinfo), open(f"{OUT}/map.json", "w"), separators=(",", ":"))
    json.dump(net, open(f"{OUT}/network.json", "w"), separators=(",", ":"))
    os.system(f"du -sh {OUT} {OUT}/tiles {OUT}/lakes; ls -la {OUT}")


if __name__ == "__main__":
    main()
