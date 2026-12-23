// Small drawing helpers: icons and the pictures inside the panels.
const P = {
  dam: '<path d="M8 4h5l3 16H8z"/><path d="M2 9h4M2 13h4M2 17h4"/>', divert: '<path d="M6 2v6c0 4 3 5 7 5h7"/><path d="M6 13v9"/><path d="M17 10l3 3-3 3"/>', rule: '<path d="M12 3v18M5 7h14"/><path d="M5 7l-3 7h6zM19 7l-3 7h6z"/>',
  watch: '<path d="M7 4l12 8-12 8z"/>', learn: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5.9 1.1.9 2.1h5.2c0-1 .3-1.6.9-2.1A6 6 0 0 0 12 3z"/>', check: '<path d="M3 17l5-6 4 3 8-9"/><path d="M3 21h18"/>', about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>', share: '<path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 12v8h14v-8"/>',
  farm: '<path d="M12 21V10"/><path d="M12 14c-4 0-6-2-6-6 4 0 6 2 6 6zM12 11c0-4 2-6 6-6 0 4-2 6-6 6z"/>', city: '<path d="M4 21V9h6v12M10 21V4h7v17M17 21v-9h4v9"/><path d="M2 21h20"/>', away: '<path d="M4 12h14M13 6l6 6-6 6"/><path d="M22 4v16"/>', sea: '<path d="M2 9c3-3 5 3 8 0s5 3 8 0 3 0 4 0M2 16c3-3 5 3 8 0s5 3 8 0 3 0 4 0"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', tap: '<path d="M4 9h9a5 5 0 0 1 5 5v1h-4v-1a1 1 0 0 0-1-1H4z"/><path d="M9 9V5M6 5h6M16 19v2"/>', rain: '<path d="M7 14a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.500 1.500A3.500 3.500 0 0 1 17 14z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>', back: '<path d="M20 5v6a4 4 0 0 1-4 4H4"/><path d="M8 11l-4 4 4 4"/>', close: '<path d="M5 5l14 14M19 5L5 19"/>', play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', pause: '<path d="M7 5v14M17 5v14" stroke-width="5"/>', warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>', bin: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
};
export const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
export const iconAt = (n, x, y, s = 22, c = '#17222B') => `<g transform="translate(${x} ${y}) scale(${s / 24})" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n]}</g>`;
const W = '#1D2FA8', INK = '#17222B', L = '#D11F2F', G = '#E8A200';
// three rules of a dam, as pictures
export const ruleArt = {
  keep: `<svg viewBox="0 0 46 36" aria-hidden="true"><path d="M2 8h22v24H2z" fill="${W}"/><path d="M24 4h6l3 28h-9z" fill="${INK}"/><path d="M33 30h11" stroke="${W}" stroke-width="2"/></svg>`,
  share: `<svg viewBox="0 0 46 36" aria-hidden="true"><path d="M2 18h22v14H2z" fill="${W}"/><path d="M24 4h6l3 28h-9z" fill="${INK}"/><path d="M33 25h11v7H33z" fill="${W}"/></svg>`,
  floods: `<svg viewBox="0 0 46 36" aria-hidden="true"><path d="M2 24h22v8H2z" fill="${W}"/><path d="M2 14c4-5 7 4 11 0s7 3 11 0" stroke="${W}" stroke-width="3" fill="none"/><path d="M24 4h6l3 28h-9z" fill="${INK}"/><path d="M33 22h11v10H33z" fill="${W}"/></svg>`,
};
export function wallArt(h, max, fill, km2) { // cross-section with a person-sized scale: the 238 ft (73 m) Qutub Minar
  const s = 78 / 150, H = h * s, y = 96 - H, lake = Math.min(150, 24 + Math.sqrt(km2) * 13);
  return `<svg class="wall" viewBox="0 0 286 112" role="img" aria-label="A wall ${Math.round(h)} metres high"><path d="M0 96h286v16H0z" fill="#C9D0D1"/><path d="M${170 - lake} ${y + 5}H172V96H${170 - lake * 0.25}z" fill="${W}"/><path d="M170 ${y}h9l${6 + H * 0.35} ${H}h-${15 + H * 0.35}z" fill="${INK}"/><g fill="#8C979E"><path d="M244 96l3-38h6l3 38z"/><path d="M248 58l1-6h2l1 6z"/></g><text x="250" y="108" text-anchor="middle" font-size="10" fill="#17222B" font-weight="600">Qutub Minar</text><text x="${182 + H * 0.3}" y="${Math.max(20, y + 12)}" font-size="21" font-weight="750" fill="#17222B" style="font-stretch:84%">${Math.round(h)} m</text></svg>`;
}
export const fmt = (v, d = 0) => v.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
export const land = (ha) => (ha >= 1e5 ? `${(ha / 1e5).toFixed(1)} lakh` : fmt(Math.round(ha / 1000) * 1000));
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The ledger as a river: rain joins on the left, people take on the right, the sea gets the rest.
export function ledgerArt(steps, h) {
  const w = 304, r = 9, n1 = (v) => v.toFixed(1), total = Math.max(steps.reduce((a, s) => a + (s.dir > 0 ? s.b : 0), 0), 1), k = 88 / total;
  const thick = (s) => (s.last ? 0 : Math.max(Math.max(s.a, s.b) * k, 3)), ins = steps.filter((s) => s.dir > 0).length, outs = steps.length - ins - 1;
  const need = steps.reduce((a, s) => a + thick(s), 0), gap = Math.max(12, (h - 128 - need - ins * 16 - 10 * steps.filter((s) => s.dir < 0 && Math.abs(s.b - s.a) >= 0.5).length) / (steps.length - 1));
  let y = 34, L0 = 168, R0 = 168, from = y, o = '', lab = '';
  const trunk = (to) => { if (R0 - L0 > 0.15 && to > from) o += `<path d="M${n1(L0)} ${n1(from - 0.6)}H${n1(R0)}V${n1(to + 0.6)}H${n1(L0)}z"/>`; from = to; };
  const E = 190, delta = (s, x, yy) => { const d = s.b - s.a; return `<text x="${x}" y="${n1(yy)}" text-anchor="end" class="lg-d" style="fill:${d < 0 ? L : '#8A5F00'}">${d < 0 ? '−' : '+'}${fmt(Math.abs(d), Math.abs(d) < 10 ? 1 : 0)}</text>`; };
  for (const s of steps) {
    const tb = s.b * k, ta = s.a * k, t = thick(s), hot = Math.abs(s.b - s.a) >= 0.5;
    if (s.dir > 0) {
      const nl = L0 - tb; trunk(y + tb + r);
      o += `<path d="M0 ${n1(y)}H${n1(nl - r)}C${n1(L0 - r * 0.2)} ${n1(y)} ${n1(L0)} ${n1(y + r * 0.2)} ${n1(L0)} ${n1(y + tb + r)}H${n1(nl)}C${n1(nl)} ${n1(y + tb)} ${n1(nl)} ${n1(y + tb)} ${n1(nl - r)} ${n1(y + tb)}H0z"/>`; L0 = nl;
      lab += iconAt(s.icon, 8, y + tb + 4, 17) + `<text x="30" y="${n1(y + tb + 17.5)}" class="lg-n">${esc(s.name)}</text>`; if (hot) { const dx = 66 + s.name.length * 7.2; lab += dx < L0 - 4 ? delta(s, dx, y + tb + 17.5) : delta(s, 58, y + tb + 33); }
      y += Math.max(tb, 3) + gap + 16; continue;
    }
    if (s.last) { trunk(h); lab += iconAt('sea', 206, h - 34, 20, W) + `<text x="232" y="${h - 18}" class="lg-n">Sea</text><text x="${w - 14}" y="${h - 17}" text-anchor="end" class="lg-v">${fmt(s.b)}</text>`; if (hot) lab += delta(s, w - 14, h - 35); break; }
    if (hot) y += 10; trunk(y - r); const nr = Math.max(L0, R0 - tb), base = Math.min(ta, tb), yb = y + tb;
    if (tb > 0.05) o += `<path d="M${n1(R0)} ${n1(y - r)}C${n1(R0)} ${n1(y)} ${n1(R0)} ${n1(y)} ${n1(R0 + r)} ${n1(y)}H${E}V${n1(yb)}H${n1(R0 + r)}C${n1(nr + tb * 0.3)} ${n1(yb)} ${n1(nr)} ${n1(yb - tb * 0.3)} ${n1(nr)} ${n1(y - r)}z"/>`;
    if (ta > tb + 0.25) o += `<path d="M${n1(R0 + r - 4)} ${n1(yb)}H${E}V${n1(y + ta)}H${n1(R0 + r + 3)}z" style="fill:${L}"/>`;
    if (tb > ta + 0.25) o += `<path d="M${n1(R0 + r)} ${n1(y + base)}H${E}V${n1(yb)}H${n1(R0 + r)}z" style="fill:${G}"/>`;
    R0 = nr; const mid = y + t / 2;
    lab += iconAt(s.icon, 194, mid - 9, 18, s.icon === 'farm' ? '#2C7A36' : INK) + `<text x="216" y="${n1(mid + 5)}" class="lg-n">${esc(s.name)}</text><text x="${w - 9}" y="${n1(mid + 6)}" text-anchor="end" class="lg-v">${fmt(s.b)}</text>`; if (hot) lab += delta(s, w - 9, mid - 9.5);
    y += t + gap;
    if (s.border) { y += 9; const by = y - gap / 2 - 1; lab += `<path d="M0 ${by}H${w}" stroke="#5B6972" stroke-width="1.5" stroke-dasharray="6 4"/>`; }
  }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMin meet" role="img" aria-label="Ledger of the year in TMC"><g fill="${W}">${o}</g>${lab}<text x="${w - 14}" y="22" text-anchor="end" font-size="12.500" font-weight="550" fill="#4A5863">TMC</text></svg>`;
}
