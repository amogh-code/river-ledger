import { build, run } from './engine.js';
let M, A;
onmessage = async (e) => {
  const q = e.data;
  if (q.net) { M = build(q.net, q.flows); A = run(M); postMessage({ base: A }); return; }
  const r = run(M, q.change, A); const t = [r.flow.buffer, r.got.buffer, r.want.buffer, r.evap.buffer, r.sea.buffer, r.back.buffer, r.rain.buffer, r.channel.buffer, r.spillMettur.buffer, ...Object.values(r.stor).map((s) => s.buffer), ...r.dams.flatMap((d) => [d.series.buffer, d.out.buffer, d.mw.buffer]), ...r.divs.map((d) => d.series.buffer)];
  postMessage({ id: q.id, r }, t);
};
