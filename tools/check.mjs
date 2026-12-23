// Compare the engine with the gauges it never sees. Usage: node tools/check.mjs [rules.json]
import { readFileSync } from 'node:fs';
import { build, run, ledger, RULES, TMC, CUMEC, ACCOUNTS } from '../docs/js/engine.js';
const j = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
export const M = build(j('../docs/data/network.json'), j('../docs/data/flows.json'));
export const FIT = new Set([2017, 2019, 2021, 2023, 2025]);
export function months(sim, obs, scale) { // monthly pairs in TMC where at least 20 days were measured
  const out = new Map();
  for (let t = 0; t < sim.length; t++) {
    if (!(obs[t] >= 0)) continue; const k = M.year[t] * 12 + (M.month[t] + 7) % 12; const o = out.get(k) || { y: M.year[t], s: 0, o: 0, n: 0 };
    o.s += sim[t] * scale; o.o += obs[t] * CUMEC / TMC; o.n++; out.set(k, o);
  }
  return [...out.values()].filter((o) => o.n >= 20);
}
export function nse(p) { const m = p.reduce((a, b) => a + b.o, 0) / p.length; return 1 - p.reduce((a, b) => a + (b.s - b.o) ** 2, 0) / p.reduce((a, b) => a + (b.o - m) ** 2, 0); }
export const reach = (r, i) => r.flow.subarray(i * r.days, (i + 1) * r.days);
if (process.argv[1]?.endsWith('check.mjs')) {
  const P = process.argv[2] ? { ...RULES, ...JSON.parse(readFileSync(process.argv[2])) } : RULES;
  let t0 = performance.now(); const r = run(M, {}, null, P); console.log('run', Math.round(performance.now() - t0), 'ms');
  for (const [k, i] of [['bili', M.key.bili], ['ua', M.key.ua]]) {
    const p = months(reach(r, i), M.measured[k], 1 / TMC);
    console.log(k, 'monthly NSE fit', nse(p.filter((q) => FIT.has(q.y))).toFixed(3), 'test', nse(p.filter((q) => !FIT.has(q.y))).toFixed(3));
    const y = {}; for (const q of p) { (y[q.y] ||= [0, 0]); y[q.y][0] += q.o; y[q.y][1] += q.s; } console.log(Object.entries(y).map(([a, b]) => `${a}: ${b[0].toFixed(0)}/${b[1].toFixed(0)}`).join('  '));
  }
  for (const d in r.stor) {
    const o = M.measured[d]; let a = 0, b = 0, m = 0, n = 0; for (let t = 0; t < r.days; t++) if (o[t] >= 0) { m += o[t]; n++; } m /= n;
    for (let t = 0; t < r.days; t++) if (o[t] >= 0) { a += (r.stor[d][t] - o[t]) ** 2; b += (o[t] - m) ** 2; }
    console.log(d.padEnd(10), 'storage NSE', (1 - a / b).toFixed(2), 'mean err TMC', (Math.sqrt(a / n) / TMC).toFixed(1));
  }
  console.log('year  rain start end evap sea back err |', ACCOUNTS.map((a) => a.id).join(' '));
  for (let y = 2016; y <= 2025; y++) { const L = ledger(M, r, y); console.log(y, [L.rain, L.start, L.end, L.evap, L.sea, L.back].map((v) => v.toFixed(0)).join(' '), L.error.toFixed(6), '|', ACCOUNTS.map((a) => `${L.got[a.id].toFixed(0)}/${L.want[a.id].toFixed(0)}`).join(' ')); }
}
