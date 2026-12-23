"""Rain to river model for the two reaches that have no dam gauging their inflow.

  mid: below KRS and Kabini, down to Biligundulu (Shimsha, Arkavathi, Suvarnavathi)
  low: below Mettur and Bhavanisagar, down to Upper Anicut (Noyyal, Amaravathi, Thirumanimuthar)

A soil bucket fills with gauge rain, dries by evaporation, sheds quick flow and drains to a slow
store. It is fitted on alternate water years only (2017, 2019, 2021, 2023, 2025) and tested on
the others (2016, 2018, 2020, 2022, 2024), which hold both the driest and the wettest year.
"""
import json
import sys
import numpy as np
import pandas as pd
from numba import njit
from scipy.optimize import differential_evolution

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
SEC, TMC = 0.0864, 28.316846592
FIT = {2017, 2019, 2021, 2023, 2025}
MID = ["tnarasipur", "kollegal", "tkhalli", "bekuppe", "akkihebbal", "biligundulu", "mhhalli"]
LOW = ["savandapur", "nallamaran", "kodumudi", "urachi", "musiri", "nellithurai"]
PET = {6: 4.6, 7: 4.0, 8: 4.1, 9: 4.2, 10: 3.8, 11: 3.4, 12: 3.3, 1: 3.8, 2: 4.8, 3: 5.6, 4: 5.6, 5: 5.3}


@njit(cache=True)
def bucket(p, pet, smax, beta, kq, ks, perc, frac):
    """Runoff in mm/day over the reach. frac: share of the reach that sheds water to the river."""
    n = len(p); out = np.zeros(n)
    sm = smax * 0.4; q1 = 0.0; q2 = 5.0
    for t in range(n):
        r = p[t] * (sm / smax) ** beta
        sm += p[t] - r
        if sm > smax:
            r += sm - smax; sm = smax
        sm -= min(sm, pet[t] * min(1.0, sm / (0.6 * smax)))
        g = min(r, perc)
        q1 += r - g; q2 += g
        a = q1 * kq; b = q2 * ks
        q1 -= a; q2 -= b
        out[t] = (a + b) * frac
    return out


@njit(cache=True)
def slow(x, k):
    y = np.zeros(len(x)); s = 0.0
    for t in range(len(x)):
        s += x[t]; y[t] = s * k; s -= y[t]
    return y


def blend(f, names, zone):
    """Gauge rain and satellite rain for the reach, as two daily series."""
    g, n = rain(f, names)
    z = pd.read_parquet(f"{DATA}/imerg_zones.parquet")[zone].reindex(f.index)
    return g.to_numpy(), z.fillna(g).to_numpy(), n


def rain(f, names):
    r = pd.read_parquet(f"{DATA}/cwc/rain.parquet")[names].reindex(f.index)
    r = r.where((r >= 0) & (r < 300))
    n = r.notna().sum(axis=1)
    m = r.mean(axis=1).where(n >= 2)
    clim = m.groupby(m.index.dayofyear).mean().rolling(15, center=True, min_periods=1).mean()
    return m.fillna(pd.Series(f.index.dayofyear, index=f.index).map(clim)).fillna(0), n


def main():
    f = pd.read_parquet(f"{DATA}/filled.parquet")
    wy = f.index.year - (f.index.month < 6)
    month = f.index.month.to_numpy()
    pet = np.array([PET[m] for m in month])
    blr = np.where(f.index < "2024-11-01", 1450.0, 1935.0) / 86.4  # MLD to m3/s
    fitdays = np.array([y in FIT for y in wy])
    result, series = {}, {"date": f.index}
    setups = {
        "mid": dict(gauges=MID, zone="bili", area=23922, net=f.bili - (f.krs_rv + f.kabini_rv).rolling(2).mean().shift(1),
                    ok=f.krs_rvobs & f.kabini_rvobs & f.bili.notna(), ret=(f.krs_can + f.kabini_can).to_numpy(), take=blr, floor=-65),
        "low": dict(gauges=LOW, zone="ua", area=20300, net=f.ua - (f.mettur_rv.shift(3) + f.bhavani_rv.shift(2)),
                    ok=f.mettur_rvobs & f.bhavani_rvobs & f.ua.notna(), ret=(f.bhavani_can + f.mettur_can).to_numpy(), take=0 * blr, floor=-110),
    }
    for name, s in setups.items():
        pg, pz, n = blend(f, s["gauges"], s["zone"]); area = s["area"]
        # a reach cannot lose more than its pumps and channels can lift: such days are bad readings
        net = s["net"].where(s["ok"])
        net = net.where(net.rolling(15, center=True, min_periods=5).mean() > s["floor"]).to_numpy()
        dry = np.isin(month, [1, 2, 3, 4, 5]).astype(float)

        def sim(q):
            smax, beta, kq, ks, perc, frac, ret, w_wet, w_dry, mix, crop = q
            run = bucket(mix * pg + (1 - mix) * pz, pet * crop, smax, beta, kq, ks, perc, frac) * area / 86.4
            back = slow(s["ret"], 0.04) * ret
            return run, back, run + back - s["take"] - np.where(dry > 0, w_dry, w_wet)

        def week(x):
            return pd.Series(x, index=f.index).rolling(10, min_periods=7).mean().to_numpy()[::5]
        target = week(net); use = week(fitdays.astype(float))[:] > 0.95
        good = use & np.isfinite(target)

        def loss(q):
            e = week(np.where(np.isfinite(net), sim(q)[2], np.nan))[good] - target[good]
            d = 60.0
            return np.mean(np.where(np.abs(e) < d, 0.5 * e**2, d * (np.abs(e) - 0.5 * d))) + 0.3 * np.mean(e) ** 2

        b = [(80, 700), (1, 9), (0.05, 0.7), (0.004, 0.08), (0.1, 6), (0.15, 1.0), (0.0, 0.35), (0, 60), (0, 90), (0, 1), (0.6, 1.4)]
        r = differential_evolution(loss, b, seed=3, maxiter=90, popsize=9, tol=1e-6, polish=True)
        run, back, tot = sim(r.x)
        keys = ["smax", "beta", "kq", "ks", "perc", "frac", "ret", "w_wet", "w_dry", "mix", "crop"]
        result[name] = {k: round(float(v), 4) for k, v in zip(keys, r.x)}
        series[name] = np.round(run, 2)
        T = pd.DataFrame({"obs": net, "sim": np.where(np.isfinite(net), tot, np.nan)}, index=f.index)
        m = (T * SEC / TMC).groupby([wy, month]).sum(min_count=20)
        for lab, sel in (("fit", True), ("test", False)):
            k = m.dropna()[[(y in FIT) == sel for y in m.dropna().index.get_level_values(0)]]
            nse = 1 - ((k.obs - k.sim) ** 2).sum() / ((k.obs - k.obs.mean()) ** 2).sum()
            print(name, lab, "months", len(k), "monthly NSE", round(nse, 2), "r", round(k.corr().iloc[0, 1], 2))
        print(result[name]); y = m.groupby(level=0).sum().round(1); y["gauges"] = n.groupby(wy).mean().round(1); print(y.T.to_string())
    pd.DataFrame(series).to_parquet(f"{DATA}/runoff.parquet")
    json.dump(result, open(f"{DATA}/runoff.json", "w"), indent=1)


if __name__ == "__main__":
    main()
