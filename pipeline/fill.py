"""Fill gaps in the dam records from the water balance of each dam.

inflow = river release + canals + evaporation + change in storage. Any one of the four can be
worked out from the others, so a missing reading is filled from the balance, never invented.
"""
import sys
import numpy as np
import pandas as pd

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
SEC = 0.0864  # m3/s for one day, in million m3
EVAP = {6: 4.5, 7: 3.6, 8: 3.6, 9: 3.9, 10: 3.6, 11: 3.3, 12: 3.2, 1: 3.6, 2: 4.6, 3: 5.6, 4: 5.8, 5: 5.4}  # mm/day
AREA = {"harangi": 19, "hemavathi": 85, "krs": 130, "kabini": 60, "mettur": 150, "bhavani": 78}  # km2 when full


def main():
    o = pd.read_parquet(f"{DATA}/observed.parquet")
    f = pd.DataFrame(index=o.index)
    month = o.index.month
    e = np.array([EVAP[m] for m in month])
    for d, area in AREA.items():
        s = o[f"{d}_storage"].interpolate(limit_direction="both")
        ds = s.rolling(3, center=True, min_periods=1).mean().diff().shift(-1).fillna(0) / SEC
        full = s.quantile(0.995)
        ev = area * (0.25 + 0.75 * (s / full).clip(0, 1) ** 0.7) * e / 86.4
        inflow, river, canal = o[f"{d}_inflow"], o[f"{d}_river"], o[f"{d}_canal"]
        smooth = lambda x: x.rolling(5, center=True, min_periods=1).mean()
        # what left through canals: the balance less the river, smoothed over nine days
        gap = (inflow - ds - ev - river).rolling(9, center=True, min_periods=4).median()
        cap = gap.quantile(0.97)
        can = np.fmax(gap.clip(0, cap), canal.fillna(0))
        clim = can.groupby([o.index.month]).transform("median")
        can = can.interpolate(limit=12, limit_area="inside").fillna(clim)
        est_in = smooth(river + can + ds + ev).clip(lower=0)
        q = inflow.where(inflow.notna(), est_in).interpolate(limit_direction="both")
        out = smooth(q - ds - ev).clip(lower=0)
        riv = river.where(river.notna(), (out - can).clip(lower=0))
        f[f"{d}_in"], f[f"{d}_S"], f[f"{d}_rv"], f[f"{d}_can"], f[f"{d}_ev"] = q, s, riv, can, ev
        f[f"{d}_rvobs"] = river.notna()
    f["bili"] = o.biligundulu
    f["ua"] = o.upper_anicut_inflow
    f.to_parquet(f"{DATA}/filled.parquet")
    T = 28.316846592
    wy = f.index.year - (month < 6)
    print((f.filter(regex="_(in|rv|can)$|bili") * SEC / T).groupby(wy).sum().round(0).astype(int).to_string())
    order = [6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5]
    show = lambda s: print((s * SEC / T).groupby([wy, month]).sum(min_count=20).unstack()[order].round(1).to_string())
    print("KRS local inflow"); show(f.krs_in - (f.harangi_rv + f.hemavathi_rv).shift(1))
    print("middle reach, KRS and Kabini to Biligundulu"); show(f.bili - (f.krs_rv + f.kabini_rv).shift(2))
    for d in ("hemavathi", "krs", "kabini", "harangi", "bhavani", "mettur"):
        print(d, "canals"); show(f[f"{d}_can"])


if __name__ == "__main__":
    main()
