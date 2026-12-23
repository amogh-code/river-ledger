// River Ledger engine: a daily water balance of the Cauvery.
// Every drop that enters is followed until it is used, stored, evaporated or reaches the sea.
// No learning, no randomness: the same choices always give the same river.
// Units inside: million m3 per day for flows, million m3 for stores. 1 TMC = 28.3168 million m3.

export const TMC = 28.316846592;
export const CUMEC = 0.0864; // 1 m3/s for a day, in million m3
const MDAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Rules tuned on water years 2017, 2019, 2021, 2023 and 2025 only (see tools/tune.mjs)
export const RULES = {
  borderShare: 0.809,   // part of the court's monthly schedule that is aimed for in a normal year
  distressPower: 0.858, // how fast the target falls when inflow is below normal
  canalStop: 0.276, canalFull: 0.426, // storage at which Karnataka canals close, and run in full (June to December)
  summerStop: 0.052, summerFull: 0.304, // the same, January to May
  canalStart: 15,     // days after 1 June before canals open
  hemKeep: 0.972,      // Hemavathi sends water down to KRS above this storage
  hemRate: 0.028,      // share of the excess sent each day
  kabKeep: 0.884, kabRate: 0.349,
  kabShare: 0.402,     // Kabini's part of the release for the border
  metOpen: 0.314,      // Mettur opens for the delta from 12 June once this full
  metStop: 0.2, metFull: 0.32,
  deltaKuruvai: 1.014, deltaSamba: 0.987, rainUse: 0.734,
  bhaStop: 0.04, bhaFull: 0.964, bhaRiver: 1.318, harKeep: 0.95, hemBase: 0.355,
  midTake: 4.4, midTakeDry: 8.9, lowTake: 47.6, lowTakeDry: 45.6, // riverside channels and towns, m3/s
  returnKA: 0.35, returnTN: 0.07,
};

// Court schedule at Biligundulu since February 2018, TMC a month (January to December)
export const SCHEDULE = [2.76, 2.5, 2.5, 2.5, 2.5, 9.19, 31.24, 45.95, 36.76, 20.22, 13.78, 7.35];
// Delta need at Grand Anicut, TMC a month, before rain: kuruvai 125.7 to mid September, samba and thaladi 268 less rain
export const KURUVAI = [0, 0, 0, 0, 0, 20, 42, 42, 21, 0, 0, 0];
export const SAMBA = [22, 2.5, 2.5, 2.5, 2.5, 0, 0, 0, 14, 42, 38, 40];
const EVAP = [3.6, 4.6, 5.6, 5.8, 5.4, 4.5, 3.6, 3.6, 3.9, 3.6, 3.3, 3.2]; // mm a day, open water

export const DAMS = {
  harangi: { name: 'Harangi', cap: 220, area: 19, state: 'KA' },
  hemavathi: { name: 'Hemavathi', cap: 927, area: 85, state: 'KA' },
  krs: { name: 'KRS', cap: 1163, area: 130, state: 'KA' },
  kabini: { name: 'Kabini', cap: 444, area: 60, state: 'KA' },
  bhavani: { name: 'Bhavanisagar', cap: 792, area: 78, state: 'TN' },
  mettur: { name: 'Mettur', cap: 2647, area: 150, state: 'TN' },
};
const DAM_ORDER = ['harangi', 'hemavathi', 'krs', 'kabini', 'bhavani', 'mettur'];

// Who gets water. Order is the order down the river.
export const ACCOUNTS = [
  { id: 'hassan', name: 'Hemavathi and Harangi farms', state: 'KA', kind: 'farm' },
  { id: 'mandya', name: 'KRS farms, Mandya', state: 'KA', kind: 'farm' },
  { id: 'kabini', name: 'Kabini farms, Mysuru', state: 'KA', kind: 'farm' },
  { id: 'blr', name: 'Bengaluru and Mysuru taps', state: 'KA', kind: 'city' },
  { id: 'midka', name: 'Riverside channels, Karnataka', state: 'KA', kind: 'farm' },
  { id: 'salem', name: 'Mettur canal farms', state: 'TN', kind: 'farm' },
  { id: 'erode', name: 'Bhavani farms, Erode', state: 'TN', kind: 'farm' },
  { id: 'trichy', name: 'Riverside farms and towns to Tiruchi', state: 'TN', kind: 'farm' },
  { id: 'delta', name: 'Delta farms, Thanjavur', state: 'TN', kind: 'farm' },
  { id: 'new', name: 'Your new users', state: '', kind: 'new' },
];
export const ACC = Object.fromEntries(ACCOUNTS.map((a, i) => [a.id, i]));

export function unpack(b64) {
  const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const n = bin.length >> 1, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const q = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
    out[i] = q === 65535 ? NaN : (q / 600) ** 2;
  }
  return out;
}

// Turn the network and flow files into arrays the daily loop can run through quickly.
export function build(net, flows) {
  const R = net.reaches, n = R.length, days = flows.days;
  const zones = ['harangi', 'hemavathi', 'krs', 'kabini', 'bili', 'mettur', 'bhavani', 'ua', 'delta'];
  const down = new Int16Array(n), zone = new Uint8Array(n), wt = new Float64Array(n), keep = new Float64Array(n);
  const sum = new Float64Array(zones.length);
  R.forEach((r, i) => { down[i] = r.down; zone[i] = zones.indexOf(r.zone); wt[i] = r.w; sum[zone[i]] += r.w; });
  for (let i = 0; i < n; i++) { wt[i] /= sum[zone[i]] || 1; keep[i] = Math.min(0.9, R[i].km / 86.4); } // water moves 1 m/s
  const force = zones.map((z) => (flows.forcing[z] ? unpack(flows.forcing[z]) : new Float32Array(days)));
  for (const f of force) for (let t = 0; t < days; t++) f[t] = (f[t] || 0) * CUMEC;
  const rain = unpack(flows.forcing.rain);
  const start = Date.UTC(+flows.start.slice(0, 4), +flows.start.slice(5, 7) - 1, +flows.start.slice(8, 10));
  const month = new Uint8Array(days), dow = new Int16Array(days), year = new Int16Array(days);
  for (let t = 0; t < days; t++) {
    const d = new Date(start + t * 864e5); month[t] = d.getUTCMonth();
    year[t] = d.getUTCFullYear() - (month[t] < 5 ? 1 : 0);
    dow[t] = Math.round((d.getTime() - Date.UTC(year[t], 5, 1)) / 864e5);
  }
  const measured = {};
  for (const k in flows.measured) measured[k] = unpack(flows.measured[k]);
  // share of a reach's own zone that has joined by its end, for catchment weights at new dams
  return { net, R, n, days, down, zone, wt, keep, force, rain, month, dow, year, start, measured, canal: flows.canal, normal: flows.normal, s0: flows.start_storage, key: net.key, zones };
}

const smooth = (x, a, b) => (x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a));
const perDay = (tmc, m) => (tmc * TMC) / MDAYS[m];

export function siteVolume(site, heights, h) {
  if (!site || h <= 0) return { vol: 0, area: 0, crest: 0 };
  const V = [0, ...site.vol], A = [0, ...site.area], C = [site.crest[0], ...site.crest], H = [0, ...heights.slice(0, site.vol.length)];
  let k = 1; while (k < H.length - 1 && H[k] < h) k++;
  const f = Math.min(1, Math.max(0, (h - H[k - 1]) / (H[k] - H[k - 1])));
  // volume grows roughly with the cube of height, so blend on a power scale
  const g = V[k - 1] > 0 ? f : f ** 2.5;
  return { vol: V[k - 1] + g * (V[k] - V[k - 1]), area: A[k - 1] + (V[k - 1] > 0 ? f : f ** 1.5) * (A[k] - A[k - 1]), crest: C[k - 1] + f * (C[k] - C[k - 1]) };
}

/**
 * Run the river.
 * change = { dams: [{reach, height, rule: 'keep'|'share'|'floods', city: MLD, farm: hectares}],
 *            diversions: [{reach, cumecs, months: 'all'|'monsoon', to: 'city'|'farm'|'away', back: reach}],
 *            sharing: 'asis'|'court'|'upstream', paddyKA: 0..1, paddyTN: 0..1, leaks: 0..1 }
 * base: result of a run with no change, needed by the rules that look at the river as it was.
 */
export function run(M, change = {}, base = null, P = RULES, days = M.days) {
  const { n, down, zone, wt, keep, force, month, dow, year, key, canal } = M;
  const flow = new Float32Array(n * days), nA = ACCOUNTS.length;
  const got = new Float32Array(nA * days), want = new Float32Array(nA * days);
  const stor = Object.fromEntries(DAM_ORDER.map((d) => [d, new Float32Array(days)]));
  const evapD = new Float32Array(days), seaD = new Float32Array(days), backD = new Float32Array(days), inD = new Float32Array(days), chan = new Float32Array(days);
  const spillMettur = new Float32Array(days);
  const up = new Float64Array(n), hold = new Float64Array(n);
  const S = {}; for (const d of DAM_ORDER) S[d] = M.s0[d];
  const damAt = new Int16Array(n).fill(-1); DAM_ORDER.forEach((d, i) => { damAt[key[d]] = i; });
  const rel = new Float64Array(6), can = new Float64Array(6), canGot = new Float64Array(6);
  let backKA = 0, backMid = 0, backTN = 0, backCity = 0, cumIn = 0, started = false, metOpen = false, fieldRain = 100;
  const dams = (change.dams || []).map((d) => {
    const g = siteVolume(M.R[d.reach].site, M.net.heights, d.height);
    return { ...d, cap: g.vol, areaFull: g.area, S: 0, series: new Float32Array(days), out: new Float32Array(days), mw: new Float32Array(days), evap: 0 };
  });
  const divs = (change.diversions || []).map((d) => ({ ...d, series: new Float32Array(days) }));
  const newBack = new Float64Array(n);
  const userDam = new Int16Array(n).fill(-1); dams.forEach((d, i) => { userDam[d.reach] = i; });
  const userDiv = Array.from({ length: n }, () => null); divs.forEach((d, i) => { (userDiv[d.reach] ||= []).push(i); });
  const cropKA = 1 - 0.5 * (change.paddyKA || 0), cropTN = 1 - 0.5 * (change.paddyTN || 0);
  const court = change.sharing === 'court', upstream = change.sharing === 'upstream';
  const kBili = key.bili, kUA = key.ua, kMid = key.kollegal, kSea = n - 1;
  const beyondBili = new Uint8Array(n); // 1 where water passes the border gauge on its way down
  for (let i = n - 1; i >= 0; i--) beyondBili[i] = i === kBili ? 1 : down[i] >= 0 ? beyondBili[down[i]] : 0;
  let divAbove = 0; // yesterday's new takings between KRS or Kabini and the border

  for (let t = 0; t < days; t++) {
    const m = month[t], dy = dow[t], kharif = m >= 5; // June to December
    if (dy === 0) { cumIn = 0; started = false; metOpen = false; }
    const fr = (d) => S[d] / DAMS[d].cap;
    // ---- Karnataka's plan for the day, from yesterday's storage
    const normal = Math.max(4, M.normal[Math.min(dy, 365)]) * TMC;
    const ratio = dy < 12 ? 1 : Math.min(1, cumIn / normal);
    let target = perDay(SCHEDULE[m], m) * (court ? Math.min(1, ratio) : P.borderShare * ratio ** P.distressPower);
    if (upstream) target = perDay(SCHEDULE[m], m) * 0.12;
    const blrMLD = t < 3075 ? 1450 : 1935; // stage V began in October 2024
    const leak = 1 - 0.3 * (change.leaks || 0);
    const cityWant = (blrMLD * leak + 260) / 1000; // plus Mysuru and towns
    const midGain = force[4][Math.max(0, t - 1)] + backMid * 0.04 - (kharif ? P.midTake : P.midTakeDry) * CUMEC;
    const cityFromRiver = blrMLD * leak / 1000;
    const need = Math.max(0, target - midGain + cityFromRiver + divAbove);
    const live = S.krs + S.kabini + 0.8 * S.hemavathi;
    let fromKab = need * P.kabShare * Math.min(1, 1.6 * fr('kabini') + 0.1), fromKRS = need - fromKab;
    const scarce = smooth(fr('krs') + 0.5 * fr('hemavathi'), 0.02, 0.22); fromKRS = Math.max(cityFromRiver * 0.9 + 0.3, fromKRS * scarce);
    fromKab = Math.max(0.6, fromKab * smooth(fr('kabini'), 0.02, 0.15));
    const flood = kharif && m <= 9;
    const over = (d, keepAt, rate) => Math.max(0, (S[d] - keepAt * DAMS[d].cap) * rate);
    rel[2] = fromKRS; rel[3] = Math.max(fromKab, over('kabini', flood ? P.kabKeep : 0.98, P.kabRate));
    rel[1] = Math.max(P.hemBase * smooth(fr('hemavathi'), 0.01, 0.1), Math.min(12, over('hemavathi', P.hemKeep, P.hemRate) * (1 - smooth(fr('krs'), 0.9, 1)))) + (fr('krs') < 0.25 ? 0.03 * S.hemavathi * smooth(fr('hemavathi'), 0.05, 0.3) : 0);
    rel[0] = Math.max(0.35, over('harangi', P.harKeep, 0.1)) + (fr('krs') < 0.25 ? 0.03 * S.harangi : 0);
    // canals: closed until the monsoon has put water in the dams, then as much as storage allows
    const kaFrac = live / (DAMS.krs.cap + DAMS.kabini.cap + 0.8 * DAMS.hemavathi.cap);
    if (dy >= P.canalStart && kaFrac > P.canalFull * 0.7) started = true;
    const [lo, hi] = kharif ? [P.canalStop, P.canalFull] : [P.summerStop, P.summerFull];
    const open = (d) => (started ? smooth(0.5 * kaFrac + 0.5 * fr(d), lo, hi) : 0.15 * smooth(kaFrac, 0.3, 0.6));
    const mo = (m + 7) % 12; // June = 0
    can[0] = perDay(canal.harangi[mo], m) * cropKA; can[1] = perDay(canal.hemavathi[mo], m) * cropKA;
    can[2] = perDay(canal.krs[mo], m) * cropKA; can[3] = perDay(canal.kabini[mo], m) * cropKA;
    can[4] = perDay(canal.bhavani[mo], m) * cropTN; can[5] = perDay(canal.mettur[mo], m) * cropTN;
    const share = [open('harangi'), open('hemavathi'), open('krs'), open('kabini'), smooth(fr('bhavani'), P.bhaStop, P.bhaFull), 0];
    // ---- Tamil Nadu's plan
    const deltaCrop = perDay(KURUVAI[m] * P.deltaKuruvai + (m === 0 && dy > 241 ? 2.5 : SAMBA[m] * P.deltaSamba), m) * cropTN;
    fieldRain = Math.min(590, fieldRain * 0.985 + (M.rain[t] || 0) * 4.9 * P.rainUse); // rain standing on 4,900 km2 of delta fields
    const fromRain = Math.min(fieldRain * 0.2, deltaCrop * 0.85); fieldRain -= fromRain;
    const deltaWant = deltaCrop - fromRain;
    if (!metOpen && dy >= 11 && fr('mettur') > P.metOpen) metOpen = true;
    if (!metOpen && dy >= 75 && fr('mettur') > P.metOpen * 0.75) metOpen = true;
    const lowTake = (kharif ? P.lowTake : P.lowTakeDry) * CUMEC;
    const metShare = metOpen || m < 5 ? smooth(fr('mettur'), P.metStop, P.metFull) : 0;
    const lowGain = force[7][Math.max(0, t - 1)] + force[8][Math.max(0, t - 1)] + backTN * 0.04;
    rel[5] = Math.max(1.4, (deltaWant + lowTake - lowGain) * metShare, 0.6 * lowTake * smooth(fr('mettur'), 0.01, 0.06));
    share[5] = metShare; rel[4] = perDay(P.bhaRiver, m) * smooth(fr('bhavani'), 0.02, 0.2);
    want[ACC.hassan * days + t] = can[0] + can[1]; want[ACC.mandya * days + t] = can[2]; want[ACC.kabini * days + t] = can[3];
    want[ACC.blr * days + t] = cityWant; want[ACC.midka * days + t] = (kharif ? P.midTake : P.midTakeDry) * CUMEC;
    want[ACC.salem * days + t] = can[5]; want[ACC.erode * days + t] = can[4]; want[ACC.trichy * days + t] = lowTake; want[ACC.delta * days + t] = deltaWant;

    // ---- the river, reach by reach, upstream to downstream
    let evap = 0, sea = 0, rainIn = 0, back = 0, newTake = 0; // back: water that will drain back to the river
    const evmm = EVAP[m] / 1000;
    const rBackMid = backMid * 0.04, rBackTN = backTN * 0.04, rBackCity = backCity * 0.1;
    backMid -= rBackMid; backTN -= rBackTN; backCity -= rBackCity;
    for (let i = 0; i < n; i++) {
      const lat = wt[i] * force[zone[i]][t]; rainIn += lat;
      let q = lat + up[i] + newBack[i] * 0.04; newBack[i] *= 0.96; up[i] = 0;
      if (i === kMid) q += rBackMid;
      if (i === kBili) q += rBackCity;
      if (i === kUA) q += rBackTN;
      const dl = userDiv[i];
      if (dl) for (const k of dl) {
        const d = divs[k], on = d.months !== 'monsoon' || (m >= 5 && m <= 9);
        const ask = on ? d.cumecs * CUMEC : 0, x = Math.min(ask, q * 0.9); q -= x; d.series[t] = x;
        got[ACC.new * days + t] += x; want[ACC.new * days + t] += ask;
        if (d.to === 'farm' && d.back >= 0) { newBack[d.back] += x * 0.3; back += x * 0.3; }
        if (d.to === 'city') { backCity += x * 0.3; back += x * 0.3; }
        if (beyondBili[i] && zone[i] === 4) newTake += x;
      }
      const u = userDam[i];
      if (u >= 0) {
        const d = dams[u];
        d.S += q; const stored = d.S - q, a = d.areaFull * Math.min(1, stored / (d.cap || 1)) ** 0.65, e = Math.min(d.S, a * evmm); d.S -= e; evap += e;
        // its own users first draw on what is stored
        const farmAsk = d.farm ? d.farm * 1e4 * 1e-6 * (m >= 6 && m <= 10 ? 1.1 / 153 : 0) : 0, ask = (d.city || 0) / 1000 + farmAsk;
        // a wall that must let the river through may only spend what it has stored
        const x = Math.min(ask, (d.rule === 'keep' ? d.S : Math.max(0, stored - e)) * 0.9); d.S -= x; got[ACC.new * days + t] += x; want[ACC.new * days + t] += ask;
        if (ask > 0) { newBack[down[i] >= 0 ? down[i] : i] += x * (farmAsk / ask) * 0.3; backCity += x * (1 - farmAsk / ask) * 0.3; back += x * 0.3; }
        let out;
        if (d.rule === 'keep' || !base) out = Math.min(q, q * 0.1);
        else {
          const inA = beyondBili[i], atGate = base.flow[(inA ? kBili : kUA) * days + t];
          if (d.rule === 'share') {
            const aim = inA ? perDay(SCHEDULE[m], m) : base.want[ACC.delta * days + t];
            const spare = Math.max(0, atGate - aim), short = Math.max(0, aim * (inA ? Math.min(1, 0.4 + 0.6 * ratio) : 1) - atGate);
            out = q - Math.min(q * 0.95, spare) + Math.min(short, Math.max(0, d.S - 0.25 * d.cap) * 0.2);
          } else out = q - Math.min(q * 0.95, base.spillMettur[Math.min(days - 1, t + (inA ? 1 : 0))]) + (base.sea[t] < 0.5 && d.S > 0.6 * d.cap && !d.city && !d.farm ? 0.004 * d.S : 0);
          if (d.rule === 'floods' && m >= 11 || d.rule === 'floods' && m <= 4) out += Math.max(0, d.S - 0.45 * d.cap) * 0.006; // empties slowly after the monsoon, ready for the next flood
        }
        out = Math.min(Math.max(out, 0), d.S); d.S -= out;
        if (d.S > d.cap) { out += d.S - d.cap; d.S = d.cap; }
        d.series[t] = d.S; d.out[t] = out; q = out;
      }
      const k = damAt[i];
      if (k >= 0) {
        const id = DAM_ORDER[k], D = DAMS[id]; let s = S[id] + q;
        const e = Math.min(s, D.area * (0.25 + 0.75 * Math.min(1, s / D.cap) ** 0.7) * evmm); s -= e; evap += e;
        const c = Math.min(can[k] * share[k], s * 0.5); s -= c; canGot[k] = c;
        let out = Math.min(rel[k], Math.max(0, s - 0.004 * D.cap)); s -= out;
        const top = D.cap; if (s > top) { if (k === 5) spillMettur[t] = s - top; out += s - top; s = top; }
        if (k < 4) cumIn += k === 2 ? Math.max(0, q - rel[0] - rel[1]) : q;
        S[id] = s; stor[id][t] = s; q = out;
      }
      if (i === kMid) { // Bengaluru's pumps and the riverside channels below KRS
        const x = Math.min(cityWant, q * 0.95); q -= x; got[ACC.blr * days + t] = x; backCity += x * 0.12; back += x * 0.12;
        const y = Math.min((kharif ? P.midTake : P.midTakeDry) * CUMEC, q * 0.6); q -= y; got[ACC.midka * days + t] = y;
      }
      if (i === kUA) { // above Tiruchi: riverside takings, then the delta's head works
        const y = Math.min(lowTake, q * 0.7); q -= y; got[ACC.trichy * days + t] = y; flow[i * days + t] = q;
        const x = Math.min(deltaWant, q); q -= x; got[ACC.delta * days + t] = x;
      } else flow[i * days + t] = q;
      const pass = hold[i] + q * (1 - keep[i]); hold[i] = q * keep[i];
      if (down[i] >= 0) up[down[i]] += pass; else sea += pass;
    }
    divAbove = upstream ? 0 : newTake;
    got[ACC.hassan * days + t] = canGot[0] + canGot[1]; got[ACC.mandya * days + t] = canGot[2]; got[ACC.kabini * days + t] = canGot[3];
    got[ACC.erode * days + t] = canGot[4]; got[ACC.salem * days + t] = canGot[5];
    backMid += (canGot[2] + canGot[3]) * P.returnKA; backTN += (canGot[4] + canGot[5]) * P.returnTN;
    back += (canGot[2] + canGot[3]) * P.returnKA + (canGot[4] + canGot[5]) * P.returnTN;
    let c = backMid + backTN + backCity; for (let i = 0; i < n; i++) c += hold[i] + up[i] + newBack[i];
    evapD[t] = evap; seaD[t] = sea; backD[t] = back; inD[t] = rainIn; chan[t] = c;
  }
  return { days, flow, got, want, stor, evap: evapD, sea: seaD, back: backD, rain: inD, channel: chan, spillMettur, dams, divs, change };
}

// The year's ledger in TMC. Everything that came in equals everything that went out, or the engine is wrong.
export function ledger(M, r, y) {
  const a = M.dow.indexOf(0, M.year.indexOf(y)); let b = a; while (b < r.days && M.year[b] === y) b++;
  const sum = (s, o = 0) => { let v = 0; for (let t = a; t < b; t++) v += s[o + t]; return v / TMC; };
  const at = (t) => { let v = t < 0 ? 0 : r.channel[t]; for (const d in r.stor) v += t < 0 ? M.s0[d] : r.stor[d][t]; for (const d of r.dams) v += t < 0 ? 0 : d.series[t]; return v / TMC; };
  const L = { year: y, from: a, to: b, rain: sum(r.rain), evap: sum(r.evap), sea: sum(r.sea), start: at(a - 1), end: at(b - 1), back: sum(r.back), got: {}, want: {} };
  let used = 0; // withdrawals; what drains back to the river re-enters through the channel store
  ACCOUNTS.forEach((c, i) => { L.got[c.id] = sum(r.got, i * r.days); L.want[c.id] = sum(r.want, i * r.days); used += L.got[c.id]; });
  L.used = used;
  L.error = L.start + L.rain + L.back - L.evap - L.sea - L.used - L.end; // must be zero
  return L;
}

// What the water means on the ground. Hectares of farmland, see SOURCES in the notes.
export const LAND = { hassan: 209392, mandya: 108082, kabini: 45730, salem: 18211, erode: 83770, kuruvai: 211246, samba: 489670 };
export const LITRES = 135; // water supply norm for a city, litres per person per day

/** Land watered and people served in a year. A field counts as fed in proportion to the share of its need that arrived. */
export function outcome(M, r, y) {
  const a = M.dow.indexOf(0, M.year.indexOf(y)); let b = a; while (b < r.days && M.year[b] === y) b++;
  const part = (id, from = a, to = b) => { const o = ACC[id] * r.days; let g = 0, w = 0; for (let t = from; t < to; t++) { g += r.got[o + t]; w += r.want[o + t]; } return w > 0 ? Math.min(1, g / w) : 0; };
  const end = (d) => Math.min(b, a + d), o = {};
  for (const id of ['hassan', 'mandya', 'kabini', 'salem', 'erode']) o[id] = part(id) * LAND[id];
  o.kuruvai = part('delta', a, end(107)) * LAND.kuruvai; o.samba = part('delta', end(107), end(242)) * LAND.samba;
  o.delta = o.kuruvai + o.samba;
  let people = 0; const c = ACC.blr * r.days; // served in proportion; mended pipes mean less water for the same taps
  for (let t = a; t < b; t++) people += (r.got[c + t] / r.want[c + t]) * ((t < 3075 ? 1450 : 1935) + 260) * 1e6 / LITRES;
  o.blr = people / (b - a);
  return o;
}
