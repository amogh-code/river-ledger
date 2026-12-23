"""Clean the CWC dam records: daily inflow, canal release, river release and live storage.

Inputs (not in the repo, see README):
  cauvery_daily.parquet        CWC flood forecast portal readings, Cauvery stations only
  cwc_weekly_bulletins.parquet CWC weekly reservoir bulletin (level, live storage)
  biligundulu_daily.csv        CWC daily discharge at Biligundulu

Output: observed.parquet, one row per day, units m3/s and million m3.
"""
import sys
import duckdb
import numpy as np
import pandas as pd
from scipy.optimize import least_squares

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
OUT = sys.argv[2] if len(sys.argv) > 2 else f"{DATA}/observed.parquet"
START, END = "2016-06-01", "2026-10-26"
SEC = 86400 / 1e6  # m3/s for a day, in million m3

DAMS = {
    "harangi": ("0031-CDBNG", "Harangi"),
    "hemavathi": ("0032-CDBNG", "Hemavathy"),
    "krs": ("0034-CDBNG", "Krishnaraja Sagara"),
    "kabini": ("0033-CDBNG", "Kabini"),
    "mettur": ("0024-SRDCWC", "Mettur"),
    "bhavani": ("0025-SRDCWC", "Lower Bhawani"),
}
WEIRS = {"upper_anicut": "042-SRDCBE", "grand_anicut": "0026-SRDCBE"}
FIELD = {"FIN": "inflow", "FOL": "canal", "FOU": "river", "HHS": "level"}


def storage_curve(bulletin, name):
    """Level to live storage (million m3), fitted to 2.5 years of weekly bulletins.

    S = cap * ((1 + c) * x**e - c), where x runs from 0 at the bottom to 1 at full level.
    Median error is 0.04 to 0.5 percent of capacity (3 percent at Harangi, the smallest).
    """
    q = bulletin[bulletin.reservoir_name == name].dropna(subset=["level_m", "storage_bcm"])
    frl, cap = float(q.frl_m.iloc[0]), float(q.live_cap_bcm.iloc[0] * 1000)
    q = q[(q.level_m > frl - 60) & (q.level_m <= frl + 0.3) & (q.storage_bcm >= 0)]
    h, s = q.level_m.to_numpy(), q.storage_bcm.to_numpy() * 1000

    def curve(p, level):
        depth, e, c = p
        x = np.clip((np.asarray(level, float) - (frl - depth)) / depth, 0, None)
        return np.clip(cap * ((1 + c) * x**e - c), 0, None)

    best = min((least_squares(lambda p: (curve(p, h) - s) / cap, [d, 2, 0.02], loss="soft_l1",
                              f_scale=0.01, bounds=([5, 1, 0], [70, 5, 0.5])) for d in (15, 25, 35, 50)),
               key=lambda r: r.cost)
    return (lambda level: curve(best.x, level)), best.x, frl, cap


def despike(s, cap, window=7, ratio=4.0, floor=60.0):
    """Blank readings that no real flood could give: over the cap, or far above both sides."""
    s = s.where((s >= 0) & (s <= cap))
    med = s.rolling(window, center=True, min_periods=2).median()
    return s.where(~((s > ratio * med + floor) & (s > floor)))


def main():
    con = duckdb.connect()
    idx = pd.date_range(START, END)
    bul = pd.read_parquet(f"{DATA}/wris/cwc_weekly_bulletins.parquet")
    out, notes = {}, {}
    caps = {"harangi": 1500, "hemavathi": 3400, "krs": 6500, "kabini": 3300, "mettur": 7500,
            "bhavani": 2800, "upper_anicut": 9500, "grand_anicut": 9500}
    for dam, code in {**{k: v[0] for k, v in DAMS.items()}, **WEIRS}.items():
        d = con.sql(
            f"select date_ist, datatype_code dt, mean, min, max from '{DATA}/cwc/cauvery_daily.parquet' "
            f"where station_code='{code}' and datatype_code in ('FIN','FOL','FOU','HHS')").df()
        d["date_ist"] = pd.to_datetime(d.date_ist)
        for dt, g in d.groupby("dt"):
            s = g.set_index("date_ist")["mean"].sort_index().reindex(idx)
            if dt != "HHS":
                s = despike(s, caps[dam])
            out[f"{dam}_{FIELD[dt]}"] = s
        if dam in DAMS:
            curve, params, frl, cap = storage_curve(bul, DAMS[dam][1])
            h = out[f"{dam}_level"]
            h = h.where((h > frl - 50) & (h < frl + 1.0))
            med = h.rolling(9, center=True, min_periods=2).median()
            h = h.where((h - med).abs() < 1.6)
            out[f"{dam}_level"] = h
            s = pd.Series(np.minimum(curve(h), cap * 1.03), index=idx).where(h.notna())
            out[f"{dam}_storage"] = s.interpolate(limit=20, limit_area="inside")
            notes[dam] = dict(frl=frl, live_cap_mcm=cap, curve=[round(float(v), 4) for v in params], days=int(h.notna().sum()))
    b = pd.read_csv(f"{DATA}/hf/biligundulu_daily.csv", parse_dates=["date"]).set_index("date").discharge_cumecs
    out["biligundulu"] = b.reindex(idx)
    o = pd.DataFrame(out)
    # fill the river release from the balance where the portal is blank or absurd
    for dam in DAMS:
        S = o[f"{dam}_storage"]
        dS = (S.shift(-1) - S.shift(1)) / 2 / SEC
        o[f"{dam}_balance"] = o[f"{dam}_inflow"] - o[f"{dam}_canal"].fillna(0) - dS
    o.to_parquet(OUT)
    wy = o.index.year - (o.index.month < 6)
    TMC = 28.316846592
    for dam in list(DAMS):
        t = pd.DataFrame({k: (o[f"{dam}_{k}"] * SEC / TMC).groupby(wy).sum() for k in ("inflow", "canal", "river", "balance")})
        t["days_in"] = o[f"{dam}_inflow"].groupby(wy).count()
        t["days_riv"] = o[f"{dam}_river"].groupby(wy).count()
        t["days_can"] = o[f"{dam}_canal"].groupby(wy).count()
        t["S_jun1"] = o[f"{dam}_storage"].groupby(wy).first() / TMC
        print(dam, notes[dam]); print(t.round(1).to_string())
    for w in WEIRS:
        t = pd.DataFrame({k: (o[f"{w}_{k}"] * SEC / TMC).groupby(wy).sum() for k in ("inflow", "canal", "river")})
        t["days"] = o[f"{w}_inflow"].groupby(wy).count(); print(w); print(t.round(1).to_string())


if __name__ == "__main__":
    main()
