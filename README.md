# River ledger

**Dam the river. See who goes dry.** A playable model of the Cauvery, with real terrain and ten real monsoons.

**Play: https://amogh-code.github.io/river-ledger/**

![A dam at Mekedatu in 2016 turns the delta red](docs/cover.jpg)

Built by Amogh Sai Krishnan. More at [All my cool projects](https://amogh-code.github.io/).

## What you can do

- **Dam** any of 429 places on the river. Pick its height and its rule: keep it all, court share first, or catch only floods.
- **Divert** water to Bengaluru, to new farms, or out of the basin.
- **Change the rules**: who drinks first, how much paddy becomes millet, how many leaking pipes get mended.
- **Learn** through eight small challenges, or press **Watch** for 60 seconds.

Red is water that no longer comes. Yellow is water that was not there before.

## Is it true?

The model gets the rain and the flow into the big dams, then works out the rest day by day, June 2016 to May 2026. Its rules were tuned on five of those years and scored on the other five.

| Check, on years it was not tuned on | Score (1 is perfect, 0 is guessing the average) |
|---|---|
| Water crossing the state border, monthly | 0.91 |
| Bhavanisagar, water stored | 0.92 |
| Hemavathi | 0.89 |
| Harangi | 0.87 |
| KRS | 0.84 |
| Mettur | 0.76 |
| Kabini | 0.40 |

Pouring water into the terrain at Mekedatu up to the official level gives 62 TMC over 50 km². The official plan says 67 TMC over 50 km².

## What it cannot tell you

- It is a teaching model. Do not plan a real dam, or argue a court case, with it.
- Rain below the big dams comes from satellites. In the 2022 floods the model sends 23% too little over the border.
- Fields are fed in proportion to the water they get. Groundwater is not in it.
- Forest and villages under a new lake are not counted. Neither is money.
- Dam operators follow fixed rules. Real ones answer phones, courts and elections.
- Kabini is the weakest dam in the check.

## How it works

- `docs/` is the site. No build step, no server, no accounts, nothing sent anywhere.
- `docs/js/engine.js` is the water balance: 478 river reaches, six big dams, the farms, the cities, and a ledger that balances to under 0.001 TMC every year.
- `docs/js/scene.js` draws the plaster relief and the river with three.js.
- `pipeline/` turns raw data into the files in `docs/data/`. It expects the downloads listed below in one folder.

```
python3 -m http.server -d docs     # open http://localhost:8000
node --test tests/engine.test.mjs  # the physics
node tests/browser.mjs desktop     # plays the page in Chrome (needs playwright), or: phone
node tools/check.mjs               # the scores above
```

## Data and credits

- River and dam readings: Central Water Commission, through [cwc-flood-forecasts](https://github.com/diagram-chasing/cwc-flood-forecasts) (ODbL), [tn-water-panels](https://huggingface.co/datasets/nameissakthi/tn-water-panels) and [wrislib](https://github.com/iamsaswata/wrislib) (MIT)
- Rain: NASA IMERG through [NASA POWER](https://power.larc.nasa.gov/)
- Terrain: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
- River network: TDX-Hydro through [GEOGLOWS](https://geoglows.org/) (CC BY-SA 4.0)
- Canals, lakes, state lines: © OpenStreetMap contributors (ODbL), through [Overture Maps](https://overturemaps.org/)
- Farm areas: [Ekka and others, 2024](https://hess.copernicus.org/articles/28/3219/2024/)
- Shares: Supreme Court of India, 2018
- Type: Anek (SIL Open Font License). 3D: [three.js](https://threejs.org/) (MIT)

The code is MIT. The files in `docs/data/` are derived from the sources above and keep their licences.

## The start page

`index.html` is the start page: what this is, how to use it, then Start. The project itself is `play.html` beside it. The start page is written by [`start/make.mjs`](https://github.com/amogh-code/amogh-code.github.io/tree/main/start) in the home page repo, so change it there. Links with a `?` or `#` skip straight to `play.html`.
