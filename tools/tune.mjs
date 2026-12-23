// Tune the operating rules on water years 2017, 2019, 2021, 2023 and 2025. The other five are kept back.
// Differential evolution on a shortened network (same dams and lags, 14 reaches), then written to tools/rules.json.
import { writeFileSync } from 'node:fs';
import { run, RULES, TMC, CUMEC } from '../docs/js/engine.js';
import { M, FIT } from './check.mjs';
const seed = +(process.argv[2] || 1), gens = +(process.argv[3] || 60);
function mini() {
  const k = M.key, path = (a, b) => { let d = 0; while (a !== b && a >= 0) { a = M.down[a]; if (a >= 0) d += M.R[a].km; } return d; };
  const nodes = [], add = (name, zone, w, km, to) => nodes.push({ name, zone, w, km, to });
  add('harangi', 'harangi', 1, 0, 'a'); add('hemavathi', 'hemavathi', 1, 0, 'a'); add('a', 'krs', 0, Math.min(70, path(k.hemavathi, k.krs)), 'krs'); add('krs', 'krs', 1, 0, 'kollegal'); add('kabini', 'kabini', 1, 0, 'kollegal');
  add('kollegal', 'bili', 0.35, Math.min(77, path(k.krs, k.kollegal)), 'b'); add('b', 'bili', 0.4, 60, 'bili'); add('bili', 'bili', 0.25, Math.max(5, path(k.kollegal, k.bili) - 60), 'c');
  add('c', 'mettur', 1, Math.min(77, path(k.bili, k.mettur)), 'mettur'); add('mettur', 'mettur', 0, 0, 'd'); add('bhavani', 'bhavani', 1, 0, 'd'); add('d', 'ua', 0.5, 76, 'e'); add('e', 'ua', 0.4, Math.max(5, path(k.mettur, k.ua) - 90), 'ua'); add('ua', 'ua', 0.1, 14, 'sea'); add('sea', 'delta', 1, 60, null);
  const ix = Object.fromEntries(nodes.map((n, i) => [n.name, i])), n = nodes.length;
  return { ...M, R: nodes, n, down: Int16Array.from(nodes, (q) => (q.to ? ix[q.to] : -1)), zone: Uint8Array.from(nodes, (q) => M.zones.indexOf(q.zone)), wt: Float64Array.from(nodes, (q) => q.w), keep: Float64Array.from(nodes, (q) => Math.min(0.9, q.km / 86.4)), key: ix };
}
const m = mini(), days = M.days, fit = new Uint8Array(days); for (let t = 0; t < days; t++) fit[t] = FIT.has(M.year[t]) ? 1 : 0;
const mon = new Int32Array(days); for (let t = 0; t < days; t++) mon[t] = (M.year[t] - 2016) * 12 + (M.month[t] + 7) % 12;
function monthly(sim, obs, scale) { const a = new Float64Array(132), b = new Float64Array(132), n = new Uint8Array(132); for (let t = 0; t < days; t++) if (fit[t] && obs[t] >= 0) { a[mon[t]] += sim[t] / TMC; b[mon[t]] += obs[t] * CUMEC / TMC; n[mon[t]]++; } const o = []; for (let i = 0; i < 132; i++) if (n[i] >= 20) o.push([a[i], b[i]]); return o; }
const nse = (p, f = (x) => x) => { let mu = 0; for (const q of p) mu += f(q[1]) / p.length; let u = 0, v = 0; for (const q of p) { u += (f(q[0]) - f(q[1])) ** 2; v += (f(q[1]) - mu) ** 2; } return 1 - u / v; };
function level(sim, obs) { let mu = 0, n = 0; for (let t = 0; t < days; t += 5) if (fit[t] && obs[t] >= 0) { mu += obs[t]; n++; } mu /= n; let u = 0, v = 0; for (let t = 0; t < days; t += 5) if (fit[t] && obs[t] >= 0) { u += (sim[t] - obs[t]) ** 2; v += (obs[t] - mu) ** 2; } return 1 - u / v; }
const B = { borderShare: [0.5, 1.6], distressPower: [0.5, 3], canalStop: [0.02, 0.3], canalFull: [0.2, 0.8], summerStop: [0.05, 0.5], summerFull: [0.3, 1], canalStart: [15, 70], hemKeep: [0.1, 0.98], hemRate: [0.01, 0.2], kabKeep: [0.3, 1], kabRate: [0.02, 0.4], kabShare: [0.1, 0.8], metOpen: [0.3, 0.9], metStop: [0.02, 0.2], metFull: [0.1, 0.9], deltaKuruvai: [0.8, 1.1], deltaSamba: [0.85, 1.05], rainUse: [0.5, 0.85], bhaStop: [0.02, 0.4], bhaFull: [0.15, 1], bhaRiver: [0.5, 4], harKeep: [0.1, 0.95], hemBase: [0.3, 4] };
const K = Object.keys(B), W = { krs: 1.5, hemavathi: 1, kabini: 0.7, harangi: 0.2, mettur: 2, bhavani: 0.8 };
export function score(P, show) {
  const r = run(m, {}, null, P), at = (i) => r.flow.subarray(i * days, (i + 1) * days);
  const b = monthly(at(m.key.bili), M.measured.bili), u = monthly(at(m.key.ua), M.measured.ua);
  let s = 3 * (1 - nse(b)) + 2 * (1 - nse(b, Math.sqrt)) + 1.0 * (1 - nse(u, Math.sqrt)); const lv = {};
  for (const d in W) { lv[d] = level(r.stor[d], M.measured[d]); s += W[d] * (1 - lv[d]); }
  if (show) console.log('bili', nse(b).toFixed(3), 'sqrt', nse(b, Math.sqrt).toFixed(3), 'ua sqrt', nse(u, Math.sqrt).toFixed(3), Object.entries(lv).map(([a, c]) => a + ' ' + c.toFixed(2)).join(' '));
  return s;
}
let x = seed * 7919; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
// taps close gradually, never with a snap: each 'full' level sits clearly above its 'stop' level
const toP = (v) => { const p = { ...RULES, ...Object.fromEntries(K.map((k, i) => [k, B[k][0] + v[i] * (B[k][1] - B[k][0])])) };
  p.canalFull = Math.max(p.canalFull, p.canalStop + 0.15); p.metFull = Math.max(p.metFull, p.metStop + 0.12); p.summerFull = Math.max(p.summerFull, p.summerStop + 0.15); return p; };
const N = 64, pop = Array.from({ length: N }, (_, j) => K.map((k) => (j === 0 ? Math.min(1, Math.max(0, (RULES[k] - B[k][0]) / (B[k][1] - B[k][0]))) : rnd()))), fs = pop.map((v) => score(toP(v)));
console.log('start', fs[0].toFixed(3)); score(toP(pop[0]), true);
const t0 = performance.now();
for (let g = 0; g < gens && performance.now() - t0 < 50000; g++) for (let j = 0; j < N; j++) {
  let bi = 0; for (let q = 1; q < N; q++) if (fs[q] < fs[bi]) bi = q;
  const a = pop[(rnd() * N) | 0], b = pop[(rnd() * N) | 0], F = 0.4 + 0.5 * rnd(), CR = 0.7, jr = (rnd() * K.length) | 0;
  const v = pop[j].map((c, i) => (rnd() < CR || i === jr ? Math.min(1, Math.max(0, c + F * (pop[bi][i] - c) + F * (a[i] - b[i]))) : c)); const f = score(toP(v)); if (f < fs[j]) { fs[j] = f; pop[j] = v; }
}
let bi = 0; for (let q = 1; q < N; q++) if (fs[q] < fs[bi]) bi = q;
const best = toP(pop[bi]); for (const k of K) best[k] = +best[k].toFixed(3); console.log('best', fs[bi].toFixed(3), Math.round(performance.now() - t0), 'ms'); score(best, true);
writeFileSync(new URL(`./rules-${seed}.json`, import.meta.url), JSON.stringify(Object.fromEntries(K.map((k) => [k, best[k]]))));
console.log(JSON.stringify(Object.fromEntries(K.map((k) => [k, best[k]]))));
