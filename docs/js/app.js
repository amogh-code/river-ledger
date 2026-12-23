import { build, ledger, outcome, siteVolume, ACC, ACCOUNTS, TMC, CUMEC, LAND, SCHEDULE } from './engine.js';
import { createScene, INK } from './scene.js';
import { icon, ruleArt, wallArt, ledgerArt, fmt, land, esc } from './ui.js';
import { LESSONS } from './learn.js';

const $ = (s) => document.querySelector(s), body = document.body, YEARS = [...Array(10)].map((_, i) => 2016 + i);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, phone = () => innerWidth <= 900;
const loadBar = (f) => $('#load path').setAttribute('stroke-dasharray', `${f * 100} 100`);
const clone = (o) => JSON.parse(JSON.stringify(o)), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const NONE = { dams: [], diversions: [], sharing: 'asis', paddyKA: 0, paddyTN: 0, leaks: 0 };

const S = { year: 2023, t: 105, playing: false, change: clone(NONE), tool: null, sel: null, hover: -1, lesson: -1, demo: false };
let M, A, B, sc, map, net, first = {}, last = {}, LA = {}, LB = {}, OA = {}, OB = {};

boot().catch((e) => { console.error(e); $('#load').innerHTML = `<p style="max-width:34ch;text-align:center">${/WebGL/i.test(String(e)) ? 'This browser has 3D graphics switched off, and the model needs it. Try Chrome, Edge, Firefox or Safari with hardware acceleration on.' : 'The river did not load. Check your connection, then reload the page.'}</p>`; });

async function boot() {
  loadBar(0.1);
  const j = (f) => fetch('data/' + f).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
  const flows = await j('flows.json'); [net, map] = await Promise.all([j('network.json'), j('map.json')]); loadBar(0.35);
  M = build(net, flows); for (const y of YEARS) { first[y] = M.year.indexOf(y); last[y] = M.year.lastIndexOf(y); }
  const ready = new Promise((ok, no) => { worker.onmessage = (e) => { if (e.data.base) { A = B = e.data.base; worker.onmessage = onRun; ok(); } }; worker.onerror = no; }); worker.postMessage({ net, flows });
  sc = await createScene($('#gl'), { map, net, small: phone() }); loadBar(0.75); await ready; loadBar(1);
  for (const y of YEARS) { LA[y] = LB[y] = ledger(M, A, y); OA[y] = OB[y] = outcome(M, A, y); }
  body.classList.add('intro'); ui(); size(); sc.flyTo(sc.home(), 0); fromHash(); refresh(); addEventListener('resize', size); requestAnimationFrame(loop);
  setTimeout(() => $('#load').classList.add('off'), 150); if (location.hash.length > 3) endIntro();
  window.__ledger = { S, M, get A() { return A; }, get B() { return B; }, sc, setChange, setYear, select, startLesson, startDemo, settle: () => new Promise((r) => { const f = () => (busy || queued ? setTimeout(f, 30) : r()); f(); }) };
}

// ---- running the river
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); let busy = false, queued = null, runs = 0;
function rerun() { if (isNone(S.change)) { queued = null; if (!busy) { B = A; settle(); return; } } queued = clone(S.change); pump(); }
function pump() { if (busy || !queued) return; busy = true; const c = queued; queued = null; worker.postMessage({ id: ++runs, change: c }); }
function onRun(e) { busy = false; if (queued) return pump(); B = isNone(S.change) ? A : e.data.r; settle(); }
const isNone = (c) => !c.dams.length && !c.diversions.length && c.sharing === 'asis' && !c.paddyKA && !c.paddyTN && !c.leaks;
function settle() { for (const y of YEARS) { LB[y] = B === A ? LA[y] : ledger(M, B, y); OB[y] = B === A ? OA[y] : outcome(M, B, y); } refresh(); if (S.lesson >= 0) judge(); hash(); }
function setChange(f) { f(S.change); syncModel(); rerun(); }
function syncModel() {
  sc.setDams(S.change.dams.map((d) => { const s = net.reaches[d.reach].site, v = siteVolume(s, net.heights, d.height), k = Math.max(0, net.heights.findIndex((h) => h >= d.height)); return { reach: d.reach, height: d.height, crest: v.crest, angle: s.ang[Math.min(k, s.ang.length - 1)] }; }));
  sc.setArcs(S.change.diversions.map((d) => ({ from: mid(d.reach), to: d.to === 'city' ? map.places.bengaluru : d.to === 'farm' ? near(d.reach) : away(d.reach), q: d.cumecs }))); $$tools();
}
const mid = (i) => { const p = net.reaches[i].xy; return p[p.length >> 1]; };
const near = (i) => { const p = mid(i); return [p[0] + 150, p[1] - 130]; };
const away = (i) => { const p = mid(i); return p[1] < map.H * 0.5 ? [Math.min(map.W - 40, p[0] + 700), p[1] - 750] : [p[0] + 200, p[1] + 1100 > map.H ? map.H - 30 : p[1] + 1100]; };

// ---- everything that depends on the day or the result
const cum = {}; // running totals for the farm squares
function totals(r, y) { const k = r === A ? 'A' + y : 'B' + y; if (cum[k]?.r === r) return cum[k]; const o = { r }; for (const a of ACCOUNTS) { const g = new Float32Array(367), off = ACC[a.id] * r.days; let s = 0, w = 0; for (let t = first[y], i = 0; t <= last[y]; t++, i++) { s += r.got[off + t]; w += r.want[off + t]; g[i + 1] = s; } o[a.id] = { g, w }; } return (cum[k] = o); }
const colA = new Float32Array(478), colB = new Float32Array(478);
function paintDay() {
  const y = S.year, t = first[y] + Math.floor(S.t), n = M.n, u = S.t % 1, t2 = Math.min(last[y], t + 1);
  const col = (r, out) => { for (let i = 0; i < n; i++) { const o = i * r.days; out[i] = (r.flow[o + t] * (1 - u) + r.flow[o + t2] * u) / CUMEC; } const x = { sea: r.sea[t] / CUMEC }; for (const a of ACCOUNTS) x[a.id] = r.got[ACC[a.id] * r.days + t] / CUMEC; return x; };
  const xa = col(A, colA), xb = B === A ? xa : col(B, colB); sc.setFlow(colA, B === A ? colA : colB, xa, xb);
  sc.setLakes(['harangi', 'hemavathi', 'krs', 'kabini', 'bhavani', 'mettur'].map((d) => Math.pow(clamp(B.stor[d][t] / capOf[d], 0, 1), 0.62)));
  sc.setLevels(B.dams.map((d, i) => { const h = S.change.dams[i]; if (!h) return 0; return h.height * Math.pow(clamp(d.series[t] / (d.cap || 1), 0, 1), 0.36); }));
  const ta = totals(A, y), tb = totals(B, y), upto = S.playing ? Math.floor(S.t) + 1 : 366, at = (q) => q.g[Math.min(upto, last[y] - first[y] + 1)];
  for (const k in map.plots) { const N = map.plots[k].length, a = at(ta[k]) / (ta[k].w || 1), b = at(tb[k]) / (tb[k].w || 1), m = Math.min(a, b); sc.setFarm(k, m * N, Math.max(0, a - b) * N, Math.max(0, b - a) * N); }
  cursor();
}
const capOf = { harangi: 220, hemavathi: 927, krs: 1163, kabini: 444, bhavani: 792, mettur: 2647 };
export const farmChange = (y) => { let lost = 0, gain = 0, who = '', most = 0; for (const k of ['hassan', 'mandya', 'kabini', 'salem', 'erode', 'delta']) { const d = OB[y][k] - OA[y][k]; if (d < 0) { lost -= d; if (-d > most) { most = -d; who = k; } } else gain += d; } return { lost, gain, who, city: OB[y].blr - OA[y].blr, sea: LB[y].sea - LA[y].sea }; };
const WHO = { hassan: 'mostly around Hassan', mandya: 'mostly around Mandya', kabini: 'mostly south of Mysuru', salem: 'mostly near Salem', erode: 'mostly near Erode', delta: 'mostly in the delta' };
function refresh() { paintDay(); drawLedger(); drawYears(); drawHydro(); drawImpact(); }
function drawImpact() {
  const c = farmChange(S.year), el = $('#impact'); if (isNone(S.change)) { el.innerHTML = ''; return; } let h = '';
  if (c.lost >= 1000) h += `<div class="chip">${icon('farm')}<div><b>${land(c.lost)} hectares dry</b><small>${WHO[c.who]}</small></div></div>`;
  if (c.gain >= 1000) h += `<div class="chip gain">${icon('farm')}<div><b>${land(c.gain)} hectares saved</b><small>that would have gone dry</small></div></div>`;
  if (c.city < -50000) h += `<div class="chip">${icon('tap')}<div><b>${land(-c.city)} people</b><small>lose their tap water</small></div></div>`;
  el.innerHTML = h || `<div class="chip calm">Nobody loses water in ${S.year}–${(S.year + 1) % 100}</div>`;
}
function drawLedger() {
  const y = S.year, a = LA[y], b = LB[y], z = zone(y), g = (l, k) => l.got[k], store = [a.end - a.start, b.end - b.start], steps = [];
  const inn = (icon, name, v, w = v) => { if (Math.max(v, w) > 0.5) steps.push({ dir: 1, icon, name, a: v, b: w }); }, out = (icon, name, v, w, x = {}) => steps.push({ dir: -1, icon, name, a: v, b: w, ...x });
  if (store[1] < -0.5) inn('dam', 'From dams', Math.max(0, -store[0]), -store[1]);
  inn('rain', 'Kodagu', z.harangi + z.hemavathi + z.krs); inn('rain', 'Wayanad', z.kabini);
  for (const [k, n] of [['hassan', 'Hassan'], ['mandya', 'Mandya'], ['kabini', 'Mysuru']]) out('farm', n, g(a, k), g(b, k));
  inn('rain', 'Middle', z.bili); inn('back', 'Drains', a.back, b.back);
  out('tap', 'Bengaluru', g(a, 'blr'), g(b, 'blr')); if (g(b, 'new') > 0.05) out('divert', 'Yours', 0, g(b, 'new')); out('farm', 'Riverside', g(a, 'midka'), g(b, 'midka'), { border: true });
  inn('rain', 'Nilgiris', z.bhavani); inn('rain', 'Plains', z.ua + z.delta + z.mettur);
  for (const [k, n] of [['salem', 'Salem'], ['erode', 'Erode'], ['trichy', 'Tiruchi'], ['delta', 'Delta']]) out('farm', n, g(a, k), g(b, k));
  out('sun', 'Sun', a.evap, b.evap); if (store[1] > 0.5) out('dam', 'Into dams', Math.max(0, store[0]), store[1]); out('sea', 'Sea', a.sea, b.sea, { last: true });
  const h = Math.max(phone() ? 660 : 520, $('#ledgerBody').clientHeight * (304 / Math.max(280, $('#ledgerBody').clientWidth || 304)) || 700); $('#ledgerBody').innerHTML = ledgerArt(steps, h);
  $('#ledger').title = `In and out differ by ${Math.abs(b.error).toFixed(3)} TMC`;
}
const zc = {}; function zone(y) { if (zc[y]) return zc[y]; const o = {}; M.zones.forEach((z, i) => { let s = 0; for (let t = first[y]; t <= last[y]; t++) s += M.force[i][t]; o[z] = s / TMC; }); return (zc[y] = o); }
const border = (r, y) => { const o = M.key.bili * r.days; let s = 0; for (let t = first[y]; t <= last[y]; t++) s += r.flow[o + t]; return s / TMC; };
function drawYears() {
  const H = 100; $('#years').innerHTML = YEARS.map((y) => { const a = border(A, y), c = farmChange(y), h = 54 * Math.sqrt(a / 560), l = Math.min(1, c.lost / 200000) * 20, g = Math.min(1, c.gain / 200000) * 20;
    return `<button role="radio" aria-checked="${y === S.year}" data-y="${y}" aria-label="${y} to ${y + 1}: ${fmt(a)} TMC crossed the border${c.lost >= 1000 ? `, ${fmt(c.lost)} hectares lost` : ''}"><svg viewBox="0 0 38 ${H}" preserveAspectRatio="xMidYMax meet"><path d="M11 ${64 - h}h16V64H11z" fill="${INK.water}"/>${c.lost >= 1000 ? `<path d="M11 66h16v${Math.max(3, l)}H11z" fill="${INK.loss}"/>` : c.gain >= 1000 ? `<path d="M11 66h16v${Math.max(3, g)}H11z" fill="${INK.gain}"/>` : ''}<text x="19" y="97" text-anchor="middle" font-size="12.500" font-weight="${y === S.year ? 750 : 550}" fill="#17222B" font-family="Anek">’${String(y).slice(2)}</text></svg></button>`; }).join('');
}
const MON = ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May'], MST = [0, 30, 61, 92, 122, 153, 183, 214, 245, 273, 304, 334];
function drawHydro() {
  const el = $('#hydro'), w = el.clientWidth || 600, h = el.clientHeight || 100, y = S.year, o = M.key.bili * A.days, n = last[y] - first[y] + 1, top = 18, bot = h - 20; let mx = 60;
  for (let i = 0; i < n; i++) mx = Math.max(mx, A.flow[o + first[y] + i], B.flow[o + first[y] + i]); const X = (i) => (i / (n - 1)) * w, Y = (v) => bot - Math.sqrt(v / mx) * (bot - top);
  const line = (f) => { let s = ''; for (let i = 0; i < n; i++) s += `L${X(i).toFixed(1)} ${Y(f(first[y] + i)).toFixed(1)}`; return s; }, area = (f) => `M0 ${bot}${line(f)}L${w} ${bot}z`, a = (t) => A.flow[o + t], b = (t) => B.flow[o + t];
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Flow at the state border through the year">${B !== A ? `<path d="${area(a)}" fill="${INK.loss}"/><path d="${area((t) => (b(t) > a(t) * 1.01 ? b(t) : 0))}" fill="${INK.gain}"/><path d="${area((t) => Math.min(a(t), b(t)))}" fill="${INK.water}"/>` : `<path d="${area(a)}" fill="${INK.water}"/>`}${MON.map((m, i) => `<text x="${X(MST[i] + 3)}" y="${h - 5}">${w < 330 && i % 3 ? '' : m}</text>`).join('')}<text x="${w}" y="13" text-anchor="end">${w < 330 ? 'At the border' : 'Water crossing the border'}</text><g id="cur"><path d="M0 ${top - 8}V${bot}" stroke="#17222B" stroke-width="2.500"/><circle cy="${top - 8}" r="6" fill="#17222B"/></g></svg>`; cursor();
}
function cursor() { const c = $('#cur'); if (c) c.setAttribute('transform', `translate(${(S.t / (last[S.year] - first[S.year])) * ($('#hydro').clientWidth || 600)} 0)`); }
function setYear(y) { S.year = y; requestAnimationFrame(() => { const b = $('#years [aria-checked=true]'); if (b && phone()) $('#years').scrollLeft = b.offsetLeft - 60; }); if (S.playing) S.t = 0; refresh(); if (S.lesson >= 0) judge(); hash(); }
function play(on) { S.playing = on; if (on && S.t > 355) S.t = 0; if (on && !S.demo) S.t = 0; $('#play').innerHTML = icon(on ? 'pause' : 'play'); $('#play').setAttribute('aria-label', on ? 'Pause' : 'Play the year'); paintDay(); }

// ---- frame loop
let lastT = performance.now(), sigDay = -1;
function loop(now) {
  const dt = Math.min(400, now - lastT); lastT = now;
  if (S.playing) { S.t += (dt / 1000) * (S.speed || 24); if (S.t >= last[S.year] - first[S.year]) { S.playing = false; S.t = 105; play(false); } else paintDay(); }
  if (!document.hidden && sc.render(dt, !calm || S.playing, S.playing || S.tool)) { placeLabels(); overlay(); }
  requestAnimationFrame(loop);
}

// ---- names on the map
const pt = (k) => map.places[k], L = [];
function label(cls, html, p, o = {}) { const e = document.createElement('div'); e.className = 'lb ' + cls; e.innerHTML = html; $('#labels').append(e); L.push({ e, p, ...o }); return e; }
function makeLabels() {
  const res = map.reservoirs, big = { rank: 1, up: 26 }, dam = (k, a, b, o) => label('dam', `${a}<i>${b}</i>`, res[k].wall, { rank: 3, up: 20, ...o });
  label('city', 'Bengaluru<i>ಬೆಂಗಳೂರು</i>', pt('bengaluru'), { rank: 0, up: 44 }); label('city', 'Mysuru<i>ಮೈಸೂರು</i>', pt('mysuru'), { rank: 4, up: 24 }); label('city', 'Tiruchi<i>திருச்சி</i>', pt('tiruchi'), { rank: 4, up: 22 }); label('city', 'Thanjavur<i>தஞ்சாவூர்</i>', pt('thanjavur'), { rank: 5, up: 22 });
  dam('krs', 'KRS', 'ಕೆಆರ್‌ಎಸ್', { rank: 2 }); dam('mettur', 'Mettur', 'மேட்டூர்', { rank: 1 }); dam('hemavathi', 'Hemavathi', 'ಹೇಮಾವತಿ'); dam('kabini', 'Kabini', 'ಕಬಿನಿ'); dam('bhavani', 'Bhavanisagar', 'பவானிசாகர்'); dam('harangi', 'Harangi', 'ಹಾರಂಗಿ', { rank: 6 });
  const on = (i, f = 0.5) => { const p = net.reaches[i].xy; return p[(p.length * f) | 0]; }, find = (name, z, q = 0.5) => { const l = net.reaches.map((r, i) => [r, i]).filter(([r]) => r.name === name && (!z || r.zone === z)); return on(l[(l.length * q) | 0][1]); };
  label('river', 'Kaveri<i>ಕಾವೇರಿ</i>', find('Kaveri', 'bili', 0.62), { rank: 1, up: 24 }); label('river', 'Kaveri<i>காவிரி</i>', find('Kaveri', 'ua', 0.62), { rank: 1, up: -18 }); label('river', 'Shimsha<i>ಶಿಂಷಾ</i>', find('Shimsha'), { rank: 5, up: 0, dx: 34 }); label('river', 'Bhavani<i>பவானி</i>', find('Bhavani', 'ua'), { rank: 5, up: -16 }); label('river', 'Amaravathi<i>அமராவதி</i>', find('Amaravathi', 'ua'), { rank: 5, up: 0, dx: 44 }); label('river', 'Kollidam<i>கொள்ளிடம்</i>', [5760, 3930], { rank: 4, up: 22 });
  label('state', 'Karnataka', [2350, 900], { rank: 0, up: 0 }); label('state', 'Tamil Nadu', [3950, 4350], { rank: 0, up: 0 }); label('state', 'Kerala', [880, 2600], { rank: 5, up: 0 }); label('sea', 'Bay of<br>Bengal', [6420, 2750], { rank: 0, up: 0, sea: 1 });
}
function placeLabels() {
  const f = sc.fit() / sc.view.d, max = phone() ? (f < 1.3 ? 1 : f < 2.4 ? 4 : 9) : f < 1.15 ? 4 : 9, box = []; L.sort((a, b) => a.rank - b.rank);
  for (const l of L) { let v = l.rank <= max && !((S.tool === 'dam' || S.tool === 'divert') && l.e.classList.contains('river')) && !(body.classList.contains('intro') && phone() && l.rank > 0); if (v) { const [x, y, ok] = sc.screen(l.p[0], l.p[1]); l.w ||= l.e.offsetWidth; l.h ||= l.e.offsetHeight; const X = x + (l.dx || 0), Y = y - l.up * (phone() ? 0.75 : 1), b = [X - l.w / 2, Y - l.h / 2, X + l.w / 2, Y + l.h / 2]; v = ok && b[2] > 0 && b[0] < innerWidth && b[3] > 0 && b[1] < innerHeight && !box.some((q) => b[0] < q[2] + 3 && b[2] > q[0] - 3 && b[1] < q[3] && b[3] > q[1]); if (v) { box.push(b); l.e.style.transform = `translate(${b[0].toFixed(1)}px,${b[1].toFixed(1)}px)`; } } if (v !== l.v) { l.e.style.visibility = v ? 'visible' : 'hidden'; l.v = v; } }
}
// ---- places you can build, and pins for what you built
const ov = $('#ov'), cx = ov.getContext('2d');
function overlay() {
  const r = Math.min(2, devicePixelRatio || 1); cx.setTransform(r, 0, 0, r, 0, 0); cx.clearRect(0, 0, innerWidth, innerHeight);
  if (S.tool === 'dam' || S.tool === 'divert') { net.reaches.forEach((q, i) => { const p = spot(i); if (!p) return; const [x, y, ok] = sc.screen(p[0], p[1]); if (!ok) return; cx.beginPath(); cx.arc(x, y, i === S.hover ? 11 : 3.4, 0, 7); cx.fillStyle = i === S.hover ? INK.gain : '#fff'; cx.fill(); cx.lineWidth = i === S.hover ? 3 : 1.6; cx.strokeStyle = '#17222B'; cx.stroke(); });
    if (S.tool === 'dam') { const [x, y] = sc.screen(net.reaches[M.key.mekedatu].site.x, net.reaches[M.key.mekedatu].site.y); tag(x, y - 24, 'Mekedatu, the real proposal', INK.gain, '#17222B'); } }
  S.change.dams.forEach((d, i) => { const s = net.reaches[d.reach].site; pin(sc.screen(s.x, s.y), 'dam', S.sel?.k === 'dams' && S.sel.i === i, fallOf('dams', i)); }); S.change.diversions.forEach((d, i) => pin(sc.screen(...mid(d.reach)), 'divert', S.sel?.k === 'diversions' && S.sel.i === i, fallOf('diversions', i)));
  if (body.classList.contains('intro')) { const s = net.reaches[M.key.mekedatu].site, [x, y] = sc.screen(s.x, s.y), u = calm ? 0.45 : (performance.now() / 1600) % 1; cx.beginPath(); cx.arc(x, y, 13 + 26 * u, 0, 7); cx.lineWidth = 5 * (1 - u); cx.strokeStyle = '#17222B'; cx.stroke(); cx.beginPath(); cx.arc(x, y, 12, 0, 7); cx.fillStyle = INK.gain; cx.fill(); cx.lineWidth = 3; cx.stroke(); tag(x, y - 34, 'Tap here', '#17222B', '#fff'); }
}
function tag(x, y, s, bg, fg) { cx.font = '650 15px Anek'; const w = cx.measureText(s).width + 20; cx.fillStyle = bg; cx.beginPath(); cx.roundRect(x - w / 2, y - 15, w, 27, 8); cx.fill(); cx.fillStyle = fg; cx.textAlign = 'center'; cx.fillText(s, x, y + 4); }
const fallOf = (k, i) => (S.fall?.k === k && S.fall.i === i ? S.fall.v : 0);
function pin([x, y, ok], k, on, off = 0) { if (!ok) return; y += off; cx.fillStyle = on ? INK.gain : '#17222B'; cx.beginPath(); cx.moveTo(x, y - 6); cx.lineTo(x - 7, y - 20); cx.lineTo(x + 7, y - 20); cx.fill(); cx.beginPath(); cx.arc(x, y - 32, 16, 0, 7); cx.fill(); cx.strokeStyle = on ? '#17222B' : '#fff'; cx.lineWidth = 2.4; cx.beginPath(); if (k === 'dam') { cx.moveTo(x - 2, y - 40); cx.lineTo(x + 3, y - 40); cx.lineTo(x + 7, y - 24); cx.lineTo(x - 2, y - 24); cx.closePath(); cx.moveTo(x - 9, y - 34); cx.lineTo(x - 5, y - 34); cx.moveTo(x - 9, y - 29); cx.lineTo(x - 5, y - 29); } else { cx.moveTo(x - 6, y - 41); cx.lineTo(x - 6, y - 37); cx.quadraticCurveTo(x - 6, y - 31, x + 7, y - 31); cx.moveTo(x + 3, y - 35); cx.lineTo(x + 7, y - 31); cx.lineTo(x + 3, y - 27); } cx.stroke(); }
const spot = (i) => { const q = net.reaches[i]; if (S.tool === 'dam') return q.site ? [q.site.x, q.site.y] : null; return q.area > 900 && q.zone !== 'delta' && i % 2 === 0 ? mid(i) : null; };
function pickAt(x, y, rad = 26) { let best = -1, d0 = rad; net.reaches.forEach((q, i) => { const p = spot(i); if (!p) return; const [a, b] = sc.screen(p[0], p[1]), d = Math.hypot(a - x, b - y) - (i === M.key.mekedatu ? 6 : 0); if (d < d0) { d0 = d; best = i; } }); return best; }
function pinAt(x, y) { for (const k of ['dams', 'diversions']) for (let i = 0; i < S.change[k].length; i++) { const d = S.change[k][i], s = net.reaches[d.reach].site, [a, b] = k === 'dams' ? sc.screen(s.x, s.y) : sc.screen(...mid(d.reach)); if (Math.hypot(a - x, b - 32 - y) < 24) return { k, i }; } return null; }

// ---- pointer, touch and keys
function controls() {
  const gl = $('#gl'), P = new Map(); let moved = 0, d0 = 0, a0 = 0;
  gl.addEventListener('pointerdown', (e) => { P.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button || (e.shiftKey ? 2 : 0) }); moved = P.size > 1 ? 99 : 0; try { gl.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ } gl.classList.add('drag'); if (S.demo) stopDemo(); });
  let vx = 0, vy = 0, vt = 0;
  gl.addEventListener('pointermove', (e) => { const p = P.get(e.pointerId); if (!p) { if (S.tool === 'dam' || S.tool === 'divert') { const h = pickAt(e.clientX, e.clientY); if (h !== S.hover) { S.hover = h; sc.touch(); } } return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy); if (moved < 5) return; p.x = e.clientX; p.y = e.clientY; if (P.size === 1) { (p.b ? sc.turn : sc.pan)(dx, dy); const now = performance.now(), dt = Math.max(8, now - vt); vt = now; vx += ((p.b ? 0 : dx / dt) - vx) * 0.4; vy += ((p.b ? 0 : dy / dt) - vy) * 0.4; } else if (P.size === 2) { const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y), an = Math.atan2(b.y - a.y, b.x - a.x); if (d0) { sc.zoom(d0 / d, (a.x + b.x) / 2, (a.y + b.y) / 2); sc.turn((an - a0) * 200, 0); } d0 = d; a0 = an; } });
  const up = (e) => { if (!P.has(e.pointerId)) return; P.delete(e.pointerId); d0 = 0; if (!P.size) { gl.classList.remove('drag'); if (!calm && moved > 12 && performance.now() - vt < 60) sc.glide(vx, vy); vx = vy = 0; } if (e.type === 'pointerup' && moved < 6 && !e.button) click(e.clientX, e.clientY, e.pointerType); }; gl.addEventListener('pointerup', up); gl.addEventListener('pointercancel', up);
  gl.addEventListener('wheel', (e) => { e.preventDefault(); sc.zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016), e.clientX, e.clientY); }, { passive: false }); gl.addEventListener('contextmenu', (e) => e.preventDefault());
  gl.addEventListener('keydown', (e) => { const k = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key]; if (k) { sc.pan(...k); e.preventDefault(); } else if (e.key === '+' || e.key === '=') sc.zoom(0.85, innerWidth / 2, innerHeight / 2); else if (e.key === '-') sc.zoom(1.18, innerWidth / 2, innerHeight / 2); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (S.demo) stopDemo(); else if (S.tool || S.sel) { tool(null); select(null); } } if (e.key === ' ' && e.target === document.body) { e.preventDefault(); play(!S.playing); } });
  const h = $('#hydro'); let on = false; const seek = (e) => { const r = h.getBoundingClientRect(); S.t = clamp((e.clientX - r.left) / r.width, 0, 1) * (last[S.year] - first[S.year]); if (S.playing) play.call(null, false); paintDay(); sc.touch(); }; h.addEventListener('pointerdown', (e) => { on = true; h.setPointerCapture(e.pointerId); S.playing = false; $('#play').innerHTML = icon('play'); seek(e); }); h.addEventListener('pointermove', (e) => on && seek(e)); h.addEventListener('pointerup', () => { on = false; });
}
function click(x, y, type) {
  if (body.classList.contains('intro')) { const s = net.reaches[M.key.mekedatu].site, [a, b] = sc.screen(s.x, s.y); if (Math.hypot(a - x, b - y) < 60 || Math.hypot(a - x, b - 34 - y) < 40) { endIntro(); S.year = 2016; S.tool = 'dam'; place(M.key.mekedatu, false); } return; }
  const p = pinAt(x, y); if (p) return select(p); if (S.lesson >= 0 && LESSONS[S.lesson].tap) { const g = sc.ground(x, y); if (g) { S.tap = g; judge(); } return; }
  if (S.tool === 'dam' || S.tool === 'divert') { const i = pickAt(x, y, type === 'touch' ? 44 : 28); if (i >= 0) place(i); return; } if (S.sel && S.lesson < 0) select(null);
}
function place(i, fly) {
  if (S.tool === 'dam') { if (S.change.dams.length >= 3) return note('Three dams is the limit here. Remove one first.'); if (S.change.dams.some((d) => d.reach === i)) return; const s = net.reaches[i].site, H = net.heights[s.vol.length - 1]; S.change.dams.push({ reach: i, height: i === M.key.mekedatu ? 98 : Math.min(H, Math.max(15, Math.round(H * 0.7))), rule: 'keep', city: 0, farm: 0 }); S.t = 105; tool(null); select({ k: 'dams', i: S.change.dams.length - 1 }, fly); drop('dams', S.change.dams.length - 1); }
  else { if (S.change.diversions.length >= 3) return note('Three canals is the limit here. Remove one first.'); S.change.diversions.push({ reach: i, cumecs: 40, months: 'all', to: 'city', back: down(i) }); tool(null); select({ k: 'diversions', i: S.change.diversions.length - 1 }); drop('diversions', S.change.diversions.length - 1); }
  syncModel(); rerun();
}
const drop = (k, i) => { if (calm || !window.Amogh) return; const f = (S.fall = { k, i, v: -120 }); window.Amogh.spring({ from: -120, to: 0, stiffness: 150, damping: 9, onUpdate: (v) => { f.v = v; sc.touch(); }, onDone: () => { if (S.fall === f) S.fall = null; } }); };
const down = (i) => { let k = i; for (let n = 0; n < 4 && net.reaches[k].down >= 0; n++) k = net.reaches[k].down; return k; };
let noteT; function note(s) { const c = $('#caption'); c.textContent = s; c.hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { c.hidden = true; }, 2600); }

// ---- tools and cards
const TOOLS = [['dam', 'Dam'], ['divert', 'Divert'], ['rule', 'Rules']];
function $$tools() { const c = S.change, n = { dam: c.dams.length, divert: c.diversions.length, rule: (c.sharing !== 'asis') + !!c.paddyKA + !!c.paddyTN + !!c.leaks }; $('#tools').innerHTML = TOOLS.map(([k, t]) => `<button data-tool="${k}" aria-pressed="${S.tool === k}">${icon(k)}${t}${n[k] ? `<span class="n">${n[k]}</span>` : ''}</button>`).join('') + (isNone(c) ? '' : `<button data-tool="reset" aria-label="Undo all">${icon('bin')}<span>Undo all</span></button>`); }
function tool(k) { S.know = false; S.tool = S.tool === k ? null : k; S.hover = -1; $('#gl').classList.toggle('pick', S.tool === 'dam' || S.tool === 'divert'); if (S.tool) S.sel = null; $$tools(); card(); sc.touch(); if (S.tool === 'dam' || S.tool === 'divert') note(S.tool === 'dam' ? 'Tap a white dot to build there' : 'Tap a white dot to take water there'); }
function select(p, fly) { S.sel = p; if (p) S.tool = null; $$tools(); card(); sc.touch(); if (p?.k === 'dams' && fly !== false) { const s = net.reaches[S.change.dams[p.i].reach].site, w = Math.max(s.box[2] - s.box[0], s.box[3] - s.box[1]) / 100; sc.flyTo({ px: (s.box[0] + s.box[2]) / 2, py: (s.box[1] + s.box[3]) / 2, d: clamp(w * (phone() ? 4 : 2.5), 8, 46), el: 0.8, az: 0 }, calm ? 0 : 1500); } if (!p && sc.view.d < sc.fit() * 0.7) sc.flyTo(sc.home(), calm ? 0 : 1300); }
const slider = (id, name, v, min, max, step, txt, c) => `<label class="sl">${name}<span id="${id}v">${txt}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${v}" style="--v:${((v - min) / (max - min)) * 100}%${c ? `;--c:${c}` : ''}"></label>`;
const picks = (name, list, v) => `<div class="pick" role="radiogroup" aria-label="${name}">${list.map(([k, t, art]) => `<button role="radio" aria-checked="${k === v}" data-${name}="${k}">${art}${t}</button>`).join('')}</div>`;
const X = `<button class="x" data-x aria-label="Close">${icon('close')}</button>`;
function card() {
  const el = $('#card'); let h = ''; const c = S.change;
  if (S.sel?.k === 'dams') { const d = c.dams[S.sel.i], s = net.reaches[d.reach].site, H = net.heights[s.vol.length - 1], g = siteVolume(s, net.heights, d.height);
    h = `${X}<h2>${d.reach === M.key.mekedatu ? 'Mekedatu dam' : `Dam on the ${esc(riverName(d.reach))}`}</h2><div id="wall">${wallArt(d.height, H, 1, g.area)}</div>${slider('dh', `<b id="vol">${volText(g)}</b>`, d.height, 5, H, 1, '')}${picks('rule', [['keep', 'Keep it all', ruleArt.keep], ['share', 'Court share first', ruleArt.share], ['floods', 'Catch only floods', ruleArt.floods]], d.rule)}${slider('dc', 'Pipe to Bengaluru', d.city, 0, 1500, 25, `${fmt(d.city)} MLD`, INK.gain)}${slider('df', 'Water new farms', d.farm, 0, 100000, 1000, `${fmt(d.farm)} ha`, INK.gain)}<div class="row"><button class="btn" data-del>Remove</button></div>`;
  } else if (S.sel?.k === 'diversions') { const d = c.diversions[S.sel.i];
    h = `${X}<h2>Canal from the ${esc(riverName(d.reach))}</h2>${slider('vq', 'Take', d.cumecs, 5, 200, 5, `${d.cumecs} m³/s`, INK.gain)}${picks('to', [['city', 'City taps', icon('city')], ['farm', 'New farms here', icon('farm')], ['away', 'Another river', icon('away')]], d.to)}<div class="row"><button class="btn ${d.months === 'monsoon' ? 'pri' : ''}" data-months aria-pressed="${d.months === 'monsoon'}">Only in the monsoon</button><button class="btn" data-del>Remove</button></div>`;
  } else if (S.tool === 'rule') h = `${X}<h2>Who drinks first in a dry year?</h2>${picks('sharing', [['asis', 'As it was', icon('rule')], ['court', 'Court share, in full', icon('sea')], ['upstream', 'Karnataka first', icon('dam')]], c.sharing)}${slider('pk', 'Karnataka: swap paddy for millet', c.paddyKA * 100, 0, 100, 5, `${Math.round(c.paddyKA * 100)}%`, INK.paddy)}${slider('pt', 'Tamil Nadu: swap paddy for millet', c.paddyTN * 100, 0, 100, 5, `${Math.round(c.paddyTN * 100)}%`, INK.paddy)}${slider('lk', 'Fix Bengaluru’s leaking pipes', c.leaks * 100, 0, 100, 5, `${Math.round(c.leaks * 100)}%`)}`;
  else if (S.know && S.lesson < 0) h = `${X}<now-you-know><h2>Now you know:</h2><p>A dam makes no water. In a dry year it takes it from someone.</p><p>The same wall can dry 1.7 lakh hectares, or none. Only its rule changed.</p><p>Bengaluru’s pipes leak more than this dam would bring it.</p></now-you-know><div class="row"><button class="btn pri" data-x>Build your own</button><button class="btn" data-learn>Challenges</button></div>`;
  if (S.lesson >= 0 && !h) h = lessonCard(); else if (S.lesson >= 0) h = lessonCard(true) + h.replace(X, '');
  el.hidden = !h; el.innerHTML = h; body.classList.toggle('hascard', !!h); $('#tools').hidden = !!h && !phone(); if (phone() && S.cardOn !== !!h) { S.cardOn = !!h; const w = innerWidth, q = innerHeight; sc.resize(w, q, { l: 0, r: 0, t: h ? 112 : 84, b: h ? q * 0.4 + 96 : 150 }); if (!(S.lesson >= 0 && LESSONS[S.lesson].view)) sc.flyTo(sc.home(), calm ? 0 : 700); }
}
const volText = (g) => `Lake of ${fmt(g.vol / TMC, g.vol / TMC < 10 ? 1 : 0)} TMC, ${fmt(g.area)} km²`;
const riverName = (i) => { const n = net.reaches[i].name; return !n || /[^\x00-\x7Fā]/.test(n) ? 'side stream' : n; };
function cardEvents() {
  const el = $('#card'), cur = () => S.change[S.sel.k][S.sel.i];
  el.addEventListener('input', (e) => { const i = e.target, v = +i.value; i.style.setProperty('--v', `${((v - i.min) / (i.max - i.min)) * 100}%`); const say = (t) => { $('#' + i.id + 'v').textContent = t; };
    if (i.id === 'dh') { const d = cur(); d.height = v; const s = net.reaches[d.reach].site, g = siteVolume(s, net.heights, v); $('#vol').textContent = volText(g); $('#wall').innerHTML = wallArt(v, 150, 1, g.area); } else if (i.id === 'dc') { cur().city = v; say(`${fmt(v)} MLD`); } else if (i.id === 'df') { cur().farm = v; say(`${fmt(v)} ha`); } else if (i.id === 'vq') { cur().cumecs = v; say(`${v} m³/s`); } else if (i.id === 'pk') { S.change.paddyKA = v / 100; say(v + '%'); } else if (i.id === 'pt') { S.change.paddyTN = v / 100; say(v + '%'); } else if (i.id === 'lk') { S.change.leaks = v / 100; say(v + '%'); } else if (i.id === 'gs') { S.guess = v; say(`${v} days`); return; }
    syncModel(); rerun(); });
  el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('x' in d) { S.know = false; if (S.lesson >= 0) endLesson(); else { S.tool = null; select(null); } } else if (d.rule) { cur().rule = d.rule; rerun(); card(); } else if (d.to) { cur().to = d.to; syncModel(); rerun(); card(); } else if ('months' in d) { cur().months = cur().months === 'monsoon' ? 'all' : 'monsoon'; rerun(); card(); } else if (d.sharing) { S.change.sharing = d.sharing; $$tools(); rerun(); card(); } else if ('del' in d) { S.change[S.sel.k].splice(S.sel.i, 1); syncModel(); rerun(); select(null); } else if ('next' in d) startLesson(S.lesson + 1); else if ('les' in d) startLesson(+d.les); else if ('reveal' in d) { S.revealed = true; judge(); } else if ('learn' in d) startLesson(0); });
}

// ---- learn by playing
function startLesson(i) {
  if (i >= LESSONS.length) { S.know = true; endLesson(); return; } S.know = false; stopDemo(true); endIntro(); S.lesson = i; S.revealed = false; S.done = false; S.tap = null; S.guess = 60; S.tool = null; S.sel = null; const l = LESSONS[i]; S.change = { ...clone(NONE), ...clone(l.start ? l.start(M) : {}) }; S.year = l.year || S.year; S.t = 105; S.playing = false; $('#play').innerHTML = icon('play');
  sc.flyTo(l.view ? { ...sc.home(), ...l.view(map, sc) } : sc.home(), calm ? 0 : 1400); syncModel(); if (l.open === 'dam') S.sel = { k: 'dams', i: 0 }; if (l.open === 'divert') S.sel = { k: 'diversions', i: 0 }; if (l.open === 'rule') S.tool = 'rule'; card(); rerun(); $$modes();
}
function endLesson() { S.lesson = -1; S.sel = null; S.tool = null; card(); $$tools(); $$modes(); sc.flyTo(sc.home(), calm ? 0 : 1000); }
const ctx = () => ({ M, A, B, S, LA, LB, OA, OB, change: farmChange, YEARS, map, net });
let finished = new Set(); try { finished = new Set(JSON.parse(localStorage.getItem('river-ledger-done') || '[]')); } catch { /* private window */ }
function judge() { const l = LESSONS[S.lesson], r = l.test(ctx()); S.result = r; if (r.ok && !S.done) { S.done = true; finished.add(S.lesson); try { localStorage.setItem('river-ledger-done', JSON.stringify([...finished])); } catch { /* fine */ } } const box = $('#lesson'); if (box) { const q = document.createElement('div'); q.innerHTML = lessonCard(true); box.replaceWith(q.firstElementChild); } else card(); }
function lessonCard() { const l = LESSONS[S.lesson], r = S.result && S.result.i === S.lesson ? S.result : {}; const rr = S.result || {}; return `<div id="lesson">${X}<h2>${esc(l.name)}</h2><div class="les">${LESSONS.map((_, i) => `<span class="${i === S.lesson ? 'on' : finished.has(i) ? 'ok' : ''}"></span>`).join('')}</div><p class="ask">${l.ask}</p>${l.guess && !S.revealed ? slider('gs', 'Your guess', S.guess, 1, 120, 1, `${S.guess} days`) + '<div class="row"><button class="btn pri" data-reveal>Pour it in</button></div>' : ''}${rr.art || ''}${S.done ? `<p class="why">${typeof l.why === 'function' ? l.why(ctx()) : l.why}</p><div class="row"><button class="btn pri" data-next>${S.lesson === LESSONS.length - 1 ? 'Finish' : 'Next'}</button></div>` : ''}</div>`; }

// ---- the one-click demo
let demoId = 0; const wait = (ms, id) => new Promise((ok, no) => setTimeout(() => (id === demoId ? ok() : no(new Error('stopped'))), calm ? ms * 0.8 : ms));
const say = (s) => { const c = $('#caption'); clearTimeout(noteT); c.textContent = s; c.hidden = !s; };
async function startDemo() {
  const id = ++demoId; S.know = false; const mk = M.key.mekedatu, s = net.reaches[mk].site; endIntro(); endLessonQuiet(); S.demo = true; body.classList.add('watch', 'hush'); S.change = clone(NONE); S.sel = null; S.tool = null; card(); syncModel(); rerun(); $$modes(); const go = (v, ms) => sc.flyTo({ ...sc.home(), ...v }, calm ? 0 : ms), built = { reach: mk, height: 98, rule: 'keep', city: 0, farm: 0 };
  try {
    S.speed = 30; setYear(2016); S.t = 0; go({ px: 1500, py: 1750, d: sc.fit() * 0.5, el: 0.8, az: 0.25 }, 2600); say('Rain falls on the western hills'); await wait(3400, id); play(true); S.t = 20; await wait(3600, id);
    go({ px: 3300, py: 2300, d: sc.fit() * 0.55, el: 0.85 }, 3000); say('Karnataka’s dams and farms take a share'); await wait(4200, id);
    go({ px: 5300, py: 4100, d: sc.fit() * 0.52, el: 0.85, az: -0.15 }, 3000); say('Tamil Nadu’s delta lives on what is left'); await wait(5200, id);
    play(false); S.t = 105; refresh(); go({ px: (s.box[0] + s.box[2]) / 2, py: (s.box[1] + s.box[3]) / 2, d: 13, el: 0.72 }, 3200); say('Now build one wall, here, at Mekedatu'); await wait(3600, id); setChange((c) => c.dams.push(built)); S.t = 0; await wait(900, id); S.speed = 40; play(true); say('It keeps every drop until it is full'); await wait(6200, id);
    go({ px: 4700, py: 3500, d: sc.fit() * 0.72 }, 2800); say('Red is water that no longer comes'); await wait(3600, id); play(false); S.t = 105; refresh(); await wait(1500, id); body.classList.remove('hush'); say(`${land(farmChange(2016).lost)} hectares of the delta go dry`); await wait(4600, id);
    go({}, 2200); say('Same wall, new rule: catch only floods'); await wait(1900, id); setChange((c) => { c.dams[0].rule = 'floods'; }); await wait(4200, id); say('The red is gone'); await wait(3000, id); setYear(2023); await wait(600, id); say('Seven years on, stored floods save a dry year'); await wait(5200, id);
    say('The rule matters more than the wall'); await wait(4200, id); say(''); stopDemo(true); setYear(2023); S.know = true; $$tools(); card();
  } catch { /* the visitor took over */ }
}
function stopDemo(quiet) { if (!S.demo) return; demoId++; S.demo = false; S.speed = 24; body.classList.remove('watch', 'hush'); say(''); if (S.playing) { S.playing = false; S.t = 105; } $('#play').innerHTML = icon('play'); $$modes(); $$tools(); paintDay(); if (!quiet) note('Your turn'); }
const endLessonQuiet = () => { S.lesson = -1; };
function endIntro() { if (!body.classList.contains('intro')) return; body.classList.remove('intro'); $('#intro').hidden = true; if (phone()) { window.Amogh?.tuck(); size(); } $$tools(); sc.touch(); }

// ---- top buttons, sheets
function $$modes() { $('#modes').innerHTML = [['watch', 'Watch', S.demo], ['learn', 'Learn', S.lesson >= 0], ['check', 'Is it true?', false], ['share', 'Copy link', false]].map(([k, t, on]) => `<button data-m="${k}" aria-pressed="${on}" aria-label="${t}">${icon(k)}<span>${t}</span></button>`).join(''); }
async function openSheet() { stopDemo(true); const { checkSheet } = await import('./check.js'), d = $('#sheet'); d.innerHTML = `<button class="x" aria-label="Close">${icon('close')}</button><div class="in">${checkSheet(ctx(), { first, last, capOf })}</div>`; d.showModal(); d.scrollTop = 0; d.querySelector('.x').onclick = () => d.close(); d.onclick = (e) => { if (e.target === d) d.close(); }; }
function ui() {
  makeLabels(); $$modes(); $$tools(); controls(); cardEvents(); $('#play').innerHTML = icon('play'); $('#ledgerToggle').innerHTML = `${icon('rule')}<span>Ledger</span>`;
  $('#modes').onclick = async (e) => { const m = e.target.closest('button')?.dataset.m; if (m === 'watch') S.demo ? stopDemo() : startDemo(); if (m === 'learn') S.lesson >= 0 ? endLesson() : startLesson(Math.max(0, LESSONS.findIndex((_, i) => !finished.has(i)))); if (m === 'check') { endIntro(); openSheet(); } if (m === 'share') { hash(true); try { await navigator.clipboard.writeText(location.href); note('Link copied. It opens this exact river.'); } catch { note('Copy the address bar. It opens this exact river.'); } } };
  $('#tools').onclick = (e) => { const k = e.target.closest('button')?.dataset.tool; if (!k) return; if (k === 'reset') { S.change = clone(NONE); S.sel = null; S.tool = null; card(); syncModel(); rerun(); sc.flyTo(sc.home(), calm ? 0 : 900); } else tool(k); };
  $('#years').onclick = (e) => { const y = e.target.closest('button')?.dataset.y; if (y) { stopDemo(true); setYear(+y); $(`#years [data-y="${y}"]`)?.focus({ preventScroll: true }); } }; $('#play').onclick = () => { stopDemo(true); endIntro(); play(!S.playing); };
  $('#watch').onclick = startDemo; $('#go').onclick = () => { endIntro(); note('Pick a tool, or pick a year'); }; $('#ledgerToggle').onclick = () => { const o = $('#ledger').classList.toggle('open'); body.classList.toggle('open', o); $('#ledgerToggle').innerHTML = o ? icon('close') : `${icon('rule')}<span>Ledger</span>`; $('#ledgerToggle').setAttribute('aria-expanded', o); drawLedger(); };
}
function size() { const p = phone(), w = innerWidth, h = innerHeight, r = Math.min(2, devicePixelRatio || 1); ov.width = w * r; ov.height = h * r; sc.resize(w, h, p ? { l: 0, r: 0, t: body.classList.contains('intro') ? 128 : body.classList.contains('hascard') ? 112 : 84, b: body.classList.contains('hascard') ? h * 0.4 + 96 : 150 } : { l: 30, r: 318, t: 50, b: 116 }); L.forEach((l) => { l.w = l.h = 0; }); if (!sc.flying && !S.sel) sc.flyTo(sc.home(), 0); if (A) refresh(); }
function hash(force) { if (!force && (S.demo || S.lesson >= 0)) return; const c = S.change, s = isNone(c) && !force ? '' : '#' + btoa(JSON.stringify({ y: S.year, c })).replace(/=+$/, ''); if (s !== location.hash) history.replaceState(null, '', s || location.pathname + location.search); }
function fromHash() { // links are data from strangers: every field is checked
  try { const q = JSON.parse(atob(location.hash.slice(1))), c = clone(NONE), num = (v, a, b) => clamp(Number.isFinite(+v) ? +v : a, a, b), reach = (i) => Number.isInteger(i) && i >= 0 && i < net.reaches.length; if (YEARS.includes(q.y)) S.year = q.y;
    for (const d of (q.c.dams || []).slice(0, 3)) if (reach(d.reach) && net.reaches[d.reach].site) c.dams.push({ reach: d.reach, height: num(d.height, 5, net.heights[net.reaches[d.reach].site.vol.length - 1]), rule: ['keep', 'share', 'floods'].includes(d.rule) ? d.rule : 'keep', city: num(d.city, 0, 1500), farm: num(d.farm, 0, 1e5) });
    for (const d of (q.c.diversions || []).slice(0, 3)) if (reach(d.reach)) c.diversions.push({ reach: d.reach, cumecs: num(d.cumecs, 5, 200), months: d.months === 'monsoon' ? 'monsoon' : 'all', to: ['city', 'farm', 'away'].includes(d.to) ? d.to : 'city', back: down(d.reach) });
    if (['court', 'upstream'].includes(q.c.sharing)) c.sharing = q.c.sharing; for (const k of ['paddyKA', 'paddyTN', 'leaks']) c[k] = num(q.c[k], 0, 1); S.change = c; syncModel(); rerun(); } catch { /* no saved river in the link */ }
}
