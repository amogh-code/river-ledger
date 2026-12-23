import test from 'node:test';
import assert from 'node:assert/strict';
import { M, FIT, months, nse, reach } from '../tools/check.mjs';
import { run, ledger, outcome, siteVolume, ACCOUNTS, TMC, LAND } from '../docs/js/engine.js';
const A = run(M), mk = M.key.mekedatu;
const sum = (r, y) => { const L = ledger(M, r, y); return L; };

test('every year balances to zero, with and without changes', () => {
  const wild = { dams: [{ reach: mk, height: 98, rule: 'keep', city: 400, farm: 20000 }, { reach: 40, height: 40, rule: 'share' }], diversions: [{ reach: M.key.kollegal, cumecs: 60, months: 'monsoon', to: 'farm', back: M.key.bili }, { reach: 10, cumecs: 5, months: 'all', to: 'city' }], sharing: 'court', paddyTN: 0.4, leaks: 1 };
  for (const r of [A, run(M, wild, A)]) for (let y = 2016; y <= 2025; y++) assert.ok(Math.abs(sum(r, y).error) < 1e-3, `${y} ${sum(r, y).error}`);
});
test('same choices, same river', () => { const B = run(M); assert.deepEqual(B.flow.subarray(5e5, 5e5 + 999), A.flow.subarray(5e5, 5e5 + 999)); });
test('nothing goes negative', () => { for (const s of [A.flow, A.got, A.sea, A.evap, ...Object.values(A.stor)]) for (let i = 0; i < s.length; i += 7) assert.ok(s[i] >= 0); });
test('dams never hold more than they can', () => { const B = run(M, { dams: [{ reach: mk, height: 98, rule: 'keep' }] }, A); assert.ok(Math.max(...B.dams[0].series) <= B.dams[0].cap + 0.001); });
test('border flow matches the gauge on the five years kept out of tuning', () => {
  const p = months(reach(A, M.key.bili), M.measured.bili, 1 / TMC).filter((q) => !FIT.has(q.y)); assert.ok(nse(p) > 0.88, String(nse(p)));
});
test('a kept-full dam in a dry year takes from the delta; catching only floods does not', () => {
  const d = (rule) => { const B = run(M, { dams: [{ reach: mk, height: 98, rule }] }, A); return ledger(M, B, 2016).got.delta - ledger(M, A, 2016).got.delta; };
  assert.ok(d('keep') < -20); assert.ok(d('floods') > -1);
});
test('taking water out hurts someone and helps nobody downstream', () => {
  const B = run(M, { diversions: [{ reach: M.key.krs, cumecs: 50, months: 'all', to: 'away' }] }, A);
  const a = ledger(M, A, 2023), b = ledger(M, B, 2023); let lost = 0; for (const c of ACCOUNTS) if (c.id !== 'new') lost += b.got[c.id] - a.got[c.id]; assert.ok(lost < -20);
});
test('Mekedatu lake from the terrain is close to the official 67.16 TMC and 4,996 ha', () => {
  const s = M.R[mk].site, v = siteVolume(s, M.net.heights, 440 - s.base); assert.ok(Math.abs(v.vol / TMC / 67.16 - 1) < 0.1); assert.ok(Math.abs(v.area * 100 / 4996 - 1) < 0.05);
});
test('outcomes stay within the land there is', () => { for (let y = 2016; y <= 2025; y++) { const o = outcome(M, A, y); for (const k in LAND) assert.ok(o[k] >= 0 && o[k] <= LAND[k] + 1); } });
