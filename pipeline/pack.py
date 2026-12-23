"""Pack the daily forcing, the demand calendar and the measured series into one compact file.

Forcing (what the engine is given): dam inflows and rain-driven reach inflows.
Measured (what it is checked against, never used by the engine): flow at Biligundulu, dam
storages, flow at Upper Anicut.
"""
import base64
import json
import sys
import numpy as np
import pandas as pd

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
OUT = sys.argv[2] if len(sys.argv) > 2 else "docs/data/flows.json"
SEC, TMC = 0.0864, 28.316846592
ORDER = [6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5]


def b16(s, scale=1.0):
    """Unsigned 16-bit, square-root scaled: 0.1 percent steps at floods, fine steps at low flow."""
    v = np.nan_to_num(np.asarray(s, float), nan=-1)
    q = np.where(v < 0, 65535, np.round(np.sqrt(np.clip(v, 0, None) / scale) * 600)).clip(0, 65535).astype("<u2")
    return base64.b64encode(q.tobytes()).decode()


def main():
    f = pd.read_parquet(f"{DATA}/filled.parquet"); ro = pd.read_parquet(f"{DATA}/runoff.parquet").set_index("date")
    z = pd.read_parquet(f"{DATA}/imerg_zones.parquet"); f = f["2016-06-01":"2026-10-26"]
    month = f.index.month
    # local inflow to KRS: what arrives less what Harangi and Hemavathi let go a day earlier
    r = f.krs_in - (0.5 * (f.harangi_rv + f.hemavathi_rv) + 0.5 * (f.harangi_rv + f.hemavathi_rv).shift(1).bfill())
    s = r.rolling(5, center=True, min_periods=1).mean()
    key = [f.index.year, month]
    pos = s.clip(lower=0); want = r.groupby(key).transform("sum").clip(lower=0); have = pos.groupby(key).transform("sum")
    krs_loc = pos * (want / have.replace(0, np.nan)).clip(0, 1).fillna(0)
    lost = ((krs_loc - r).groupby(key).sum() * SEC / TMC)
    print("water taken from the river above KRS, TMC a month (median)", lost.groupby(level=1).median().round(2).to_dict())
    rain = z.delta.reindex(f.index)
    g = pd.read_parquet(f"{DATA}/cwc/deltarain.parquet").reindex(f.index).median(axis=1)
    rain = pd.concat([rain, g], axis=1).mean(axis=1).fillna(0)
    # normal cumulative inflow into the four Karnataka dams (30-year June-July mean 118.63 TMC is official)
    four = f.harangi_in + f.hemavathi_in + krs_loc + f.kabini_in
    wy = f.index.year - (month < 6); doy = ((f.index - pd.to_datetime([f"{y}-06-01" for y in wy])).days).to_numpy()
    cum = (four * SEC / TMC).groupby(wy).cumsum()
    med = pd.Series(cum.to_numpy(), index=doy)[(wy < 2026)].groupby(level=0).mean().rolling(9, center=True, min_periods=1).mean()
    print("normal cumulative inflow, TMC: end July", round(med[60], 1), "end Sept", round(med[121], 1), "year", round(med[364], 1))
    canal = {}
    for d in ("harangi", "hemavathi", "krs", "kabini", "bhavani", "mettur"):
        m = (f[f"{d}_can"] * SEC / TMC).groupby([wy, month]).sum(min_count=20).unstack()[ORDER]
        good = m.loc[[y for y in m.index if y not in (2016, 2017, 2023, 2026)]]
        canal[d] = [round(float(v), 2) for v in good.quantile(0.6)]
        print(d, canal[d], round(sum(canal[d]), 1))
    out = dict(start="2016-06-01", days=len(f), month=[int(m) for m in month[:1]],
               forcing=dict(harangi=b16(f.harangi_in), hemavathi=b16(f.hemavathi_in), krs=b16(krs_loc), kabini=b16(f.kabini_in),
                            bili=b16(ro.mid.reindex(f.index)), bhavani=b16(f.bhavani_in), ua=b16(ro.low.reindex(f.index)), rain=b16(rain)),
               measured=dict(bili=b16(f.bili), ua=b16(f.ua), **{d: b16(f[f"{d}_S"].where(f[f"{d}_S"].notna())) for d in ("harangi", "hemavathi", "krs", "kabini", "mettur", "bhavani")}),
               canal=canal, normal=[round(float(v), 2) for v in med.reindex(range(366)).ffill()],
               start_storage={d: round(float(f[f"{d}_S"].iloc[0]), 1) for d in ("harangi", "hemavathi", "krs", "kabini", "mettur", "bhavani")})
    # which measured storage days are real readings
    o = pd.read_parquet(f"{DATA}/observed.parquet").reindex(f.index)
    for d in ("harangi", "hemavathi", "krs", "kabini", "mettur", "bhavani"):
        out["measured"][d] = b16(o[f"{d}_storage"])
    json.dump(out, open(OUT, "w")); print(len(json.dumps(out)) // 1024, "KB")


if __name__ == "__main__":
    main()
