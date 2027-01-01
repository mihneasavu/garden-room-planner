/* Approximate material planning for a rectangular room. All lengths are mm. */
(function (root) {
  'use strict';
  function sheetCount(w,h,l,s) {
    return Math.min(Math.ceil(w/l)*Math.ceil(h/s),Math.ceil(w/s)*Math.ceil(h/l));
  }
  function estimate(w,d,h,l,s,stock) {
    // One floor/roof-sized surface and one layer of rectangular external walls.
    const sheets = sheetCount(w,d,l,s) + 2*sheetCount(w,h,l,s) + 2*sheetCount(d,h,l,s);
    const area = (w*d + 2*(w+d)*h)/1e6;
    const waste = sheets*l*s/1e6 - area;
    // Two perimeter plates. Long runs may require joints. No offcut sharing assumed.
    let lengths = 0, timberWaste = 0;
    for (const run of [w,w,d,d,w,w,d,d]) {
      const count = Math.ceil(run/stock);
      lengths += count;
      timberWaste += count*stock-run;
    }
    return { sheets, area, waste, lengths, timberWaste };
  }
  function candidates(value,tolerance,step,min,max) {
    const out = new Set([value]);
    for (let n = Math.ceil((value-tolerance)/step); n <= Math.floor((value+tolerance)/step); n++) {
      const v = Math.round(n*step);
      if (v >= min && v <= max) out.add(v);
    }
    return Array.from(out).filter(v => v >= min && v <= max);
  }
  function optimize(room, options) {
    const { length:l, width:s, stock, tolerance:t, adjustHeight } = options;
    if (![l,s,stock,t].every(Number.isFinite) || l < 100 || s < 100 || stock < 100 || t < 0 || t > 500) {
      throw new Error('Enter valid sheet and timber sizes and a tolerance up to 500 mm.');
    }
    const w0 = room.extWidth, d0 = room.extDepth, h0 = room.ceilingHeight;
    function planCandidates(v) {
      return Array.from(new Set([
        ...candidates(v,t,s/2,1200,20000),
        ...candidates(v,t,stock/2,1200,20000)
      ]));
    }
    const widths = planCandidates(w0);
    const depths = planCandidates(d0);
    const heights = adjustHeight ? candidates(h0,t,s/2,1800,5000) : [h0];
    const before = estimate(w0,d0,h0,l,s,stock);
    let best = null;
    for (const w of widths) for (const d of depths) for (const h of heights) {
      if (Math.min(w,d) < 2*room.wallThickness+400) continue;
      const e = estimate(w,d,h,l,s,stock);
      const movement = (Math.abs(w-w0)+Math.abs(d-d0)+Math.abs(h-h0))/Math.max(1,t);
      const score = e.waste/(e.area || 1) + 0.35*e.timberWaste/(e.lengths*stock)
        + 0.18*movement;
      if (!best || score < best.score) best = { width:w, depth:d, height:h, estimate:e, score };
    }
    return best ? { before, best } : null;
  }
  const api = { optimize, estimate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GR_Optimizer = api;
})(typeof window !== 'undefined' ? window : globalThis);
