// Eight small games. Each one asks for a result on the map, never for an answer in words.
import { TMC, LAND } from './engine.js';
import { fmt, land } from './ui.js';
const meter = (f, good) => `<div class="meter ${good ? 'good' : ''}"><i style="width:${Math.min(100, Math.max(2, f * 100))}%"></i></div>`;
const lost = (c, y = c.S.year) => c.change(y).lost;
const fed = (o) => ({ ka: (o.hassan + o.mandya + o.kabini) / (LAND.hassan + LAND.mandya + LAND.kabini), tn: (o.salem + o.erode + o.delta) / (LAND.salem + LAND.erode + LAND.kuruvai + LAND.samba) });
const two = (a, b, goal) => `<svg style="margin-top:12px" viewBox="0 0 280 92" role="img" aria-label="Karnataka ${Math.round(a * 100)} percent fed, Tamil Nadu ${Math.round(b * 100)} percent fed">${[[a, 'Karnataka', 0], [b, 'Tamil Nadu', 46]].map(([v, n, y]) => `<text x="0" y="${y + 14}" font-size="14" font-weight="600">${n}</text><text x="280" y="${y + 14}" text-anchor="end" font-size="15" font-weight="750">${Math.round(v * 100)}% of fields fed</text><path d="M0 ${y + 20}h280v16H0z" fill="#D3D9D9"/><path d="M0 ${y + 20}h${280 * v}v16H0z" fill="${v >= goal ? '#3C8D45' : '#D11F2F'}"/>`).join('')}<path d="M${280 * goal} 18v20M${280 * goal} 64v20" stroke="#17222B" stroke-width="3"/></svg>`;
const mek = (M, x = {}) => ({ dams: [{ reach: M.key.mekedatu, height: 98, rule: 'keep', city: 0, farm: 0, ...x }] });
const below = (M, n) => { let k = M.key.kollegal; while (n--) k = M.down[k]; return k; };

export const LESSONS = [
  { name: 'One TMC', year: 2025, guess: true, ask: 'River water is counted in TMC. Here is one. How many days would it last Bengaluru?',
    view: (m) => ({ px: m.places.bengaluru[0], py: m.places.bengaluru[1] + 120, d: 24, el: 0.75 }),
    test: (c) => { const real = TMC * 1000 / 1935, g = c.S.guess, on = c.S.revealed; const bar = (v, y, col, t) => `<path d="M0 ${y}h${(v / 120) * 210}v15H0z" fill="${col}"/><text x="${(v / 120) * 210 + 8}" y="${y + 13}" font-size="15" font-weight="700">${t}</text>`;
      return { ok: on, art: `<svg viewBox="0 0 280 ${on ? 142 : 100}" role="img" aria-label="A block of water one kilometre square and 28 metres deep"><g><path d="M40 52l90-30 110 24-90 34z" fill="#3A4DC4"/><path d="M40 52l110 28v14L40 66z" fill="#1D2FA8"/><path d="M150 80l90-34v14l-90 34z" fill="#152382"/></g><text x="72" y="28" font-size="13" font-weight="600">1 km</text><text x="196" y="30" font-size="13" font-weight="600">1 km</text><text x="244" y="60" font-size="13" font-weight="600">28 m</text>${on ? bar(g, 104, '#9AA6AD', `${g}, your guess`) + bar(real, 123, '#1D2FA8', '15 days') : ''}</svg>` }; },
    why: 'Two weeks. In a normal year the delta’s rice drinks about 170 of these.' },
  { name: 'Where it is born', year: 2022, tap: true, ask: 'Tap the place that gives this river the most water.',
    test: (c) => { const g = c.S.tap; if (!g) return { ok: false }; let best = null, d0 = 1e9; c.net.reaches.forEach((r) => { for (const p of r.xy) { const d = (p[0] - g.px) ** 2 + (p[1] - g.py) ** 2; if (d < d0) { d0 = d; best = r; } } }); const mm = Math.min(2300, (best.w * 1000) / Math.max(best.loc, 0.5)), ok = mm > 850; return { ok, art: `<p style="margin-top:12px;font-weight:650;font-size:19px">${fmt(Math.round(mm / 10) * 10)} mm of rain runs off here each year</p>${meter(mm / 1600, ok)}` }; },
    why: 'A thin strip of western hills makes most of the river. Everyone else lives downstream of it.' },
  { name: 'One wall', year: 2016, open: 'dam', start: (M) => mek(M, { height: 25 }), ask: '2016, the driest year here. Raise the wall until 1 lakh hectares go dry.',
    test: (c) => { const v = lost(c); return { ok: v >= 1e5, art: `<p style="margin-top:12px;font-weight:650;font-size:19px">${land(v)} hectares dry</p>${meter(v / 1e5)}` }; },
    why: 'A dam makes no water. Filling it in a dry year takes the water from someone.' },
  { name: 'Same wall, new rule', year: 2016, open: 'dam', start: (M) => mek(M), ask: 'Do not touch the wall. Bring the farms back.',
    test: (c) => { const v = lost(c), h = c.S.change.dams[0]?.height; return { ok: v < 2000 && h >= 97 && c.S.change.dams.length === 1, art: `<p style="margin-top:12px;font-weight:650;font-size:19px">${land(v)} hectares dry</p>${meter(v / 170000)}` }; },
    why: 'Same concrete, other outcome. Most dam fights are about the rule book.' },
  { name: 'Wet year, dry year', year: 2023, start: (M) => ({ diversions: [{ reach: below(M, 2), cumecs: 60, months: 'monsoon', to: 'city', back: below(M, 5) }] }), ask: 'This canal runs every year. Find the year when it hurts nobody.',
    test: (c) => { const v = lost(c); return { ok: v < 1000 && c.S.change.diversions[0]?.cumecs >= 60, art: `<p style="margin-top:12px;font-weight:650;font-size:19px">${land(v)} hectares dry in ${c.S.year}</p>${meter(v / 80000)}` }; },
    why: 'In 2022 the river was so full that no one missed it. The same canal is harmless one year and cruel the next.' },
  { name: 'Water comes back', year: 2019, open: 'divert', start: (M) => ({ diversions: [{ reach: below(M, 1), cumecs: 60, months: 'all', to: 'away', back: below(M, 4) }] }), ask: 'Keep taking 60 m³/s all year. Cut the damage in half.',
    test: (c) => { const v = lost(c), d = c.S.change.diversions[0]; return { ok: !!d && v < 19000 && d.cumecs >= 60 && d.months === 'all', art: `<p style="margin-top:12px;font-weight:650;font-size:19px">${land(v)} hectares dry</p>${meter(v / 38000)}` }; },
    why: 'Fields and cities leak about a third back into the river. Water sent to another river is gone for good.' },
  { name: 'You are the judge', year: 2023, open: 'rule', ask: 'The rains failed. Get both states to 70% of their fields.',
    test: (c) => { const f = fed(c.OB[2023]); return { ok: f.ka >= 0.7 && f.tn >= 0.7, art: two(f.ka, f.tn, 0.7) }; },
    why: 'No ruling could do it alone. The river stretched only when both sides swapped some paddy for crops that drink half as much.' },
  { name: 'Nobody loses', year: 2016, open: 'dam', start: (M) => mek(M, { city: 400 }), ask: 'Find Bengaluru 280 million litres a day more. No farm may go dry in any year.',
    test: (c) => { const l = c.YEARS.map((y) => lost(c, y) < 2500), city = c.S.change.dams.reduce((a, d) => a + (d.city || 0), 0); let g = 0; for (const y of c.YEARS) g += c.LB[y].got.new / 10; const mld = Math.min(city, (g * TMC * 1000) / 365.25), saved = 0.3 * 1450 * c.S.change.leaks, sum = mld + saved, ok = l.every(Boolean) && sum >= 280; return { ok: ok, art: `<div class="ticks">${l.map((v, i) => `<i class="${v ? 'ok' : ''}">${String(c.YEARS[i]).slice(2)}</i>`).join('')}</div><p style="margin-top:10px;font-weight:650">${fmt(sum)} of 280 needed, ten-year average</p>${meter(sum / 280, sum >= 280)}` }; },
    why: (c) => (c.S.change.leaks > 0.6 ? 'You did it with a spanner. Bengaluru loses more in leaking pipes than this dam would send it.' : 'You did it by catching only floods. Now undo the wall, open Rules and fix the pipes: that finds more.') },
];
