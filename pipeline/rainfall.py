"""Daily rain over each reach from NASA IMERG satellite rainfall (0.1 degree, via NASA POWER on AWS).

Each 0.1 degree cell goes to the reach whose nearest stream drains it (TDX-Hydro stream lines).
"""
import sys
import numpy as np
import pandas as pd
import geopandas as gpd
import s3fs
import xarray as xr

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
KEY = dict(hemavathi=440190957, krs=440182719, kabini=440184113, bili=440193741, mettur=440177244,
           bhavani=440178632, ua=440167648)


def main():
    g = gpd.read_file(f"{DATA}/geoglows/streams_410.gpkg")
    down = dict(zip(g.LINKNO, g.DSLINKNO))
    stops = {v: k for k, v in KEY.items()}

    def zone(link):
        for _ in range(4000):
            if link in stops:
                return stops[link]
            nxt = down.get(link)
            if nxt is None or nxt <= 0:
                return "out"
            link = nxt
        return "out"
    g["zone"] = [zone(l) for l in g.LINKNO]
    g = g.to_crs(32643)
    fs = s3fs.S3FileSystem(anon=True, client_kwargs={"region_name": "us-west-2"})
    ds = xr.open_zarr(s3fs.S3Map("nasa-power/imerg/temporal/power_imerg_daily_temporal_utc.zarr", s3=fs), consolidated=True)
    p = ds.IMERG_PRECTOT.sel(lat=slice(9.8, 13.8), lon=slice(75.1, 80.2), time=slice("2016-01-01", "2026-12-15")).load()
    lon, lat = np.meshgrid(p.lon, p.lat)
    pts = gpd.GeoDataFrame({"i": np.arange(lon.size)}, geometry=gpd.points_from_xy(lon.ravel(), lat.ravel()), crs=4326).to_crs(32643)
    near = gpd.sjoin_nearest(pts, g[["zone", "TerminalLink", "geometry"]], how="left").drop_duplicates("i").set_index("i")
    z = near.zone.to_numpy()
    v = p.values.reshape(len(p.time), -1)
    out = pd.DataFrame({k: np.nanmean(v[:, z == k], axis=1) for k in KEY}, index=pd.to_datetime(p.time.values))
    delta = ((lon > 78.95) & (lon < 79.85) & (lat > 10.35) & (lat < 11.35)).ravel()
    out["delta"] = np.nanmean(v[:, delta], axis=1)
    out.to_parquet(f"{DATA}/imerg_zones.parquet")
    np.savez_compressed(f"{DATA}/imerg_grid.npz", p=v.astype("float32"), zone=z.astype(str), lat=p.lat.values, lon=p.lon.values)
    print({k: int((z == k).sum() * 121) for k in KEY}, "km2 by cells;", "missing days", int(out.isna().any(axis=1).sum()))
    wy = out.index.year - (out.index.month < 6)
    print(out.groupby(wy).sum().round(0).astype(int).to_string())


if __name__ == "__main__":
    main()
